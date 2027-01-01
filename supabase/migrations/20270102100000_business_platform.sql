-- Marlontech Quick POS: businesses, branch shops, staff roles and full point of sale.
--
-- Before: one user owned one shop. After: a business has branches (shops) and
-- members. A member is an email address with a role; once that person signs in
-- with the confirmed address, they can open the branches assigned to them.
--
-- The old tables move to the private "legacy" schema and their rows are copied
-- into the new ones at the end of this file, so nothing is lost.
--
-- All writes go through the functions below. Tables are read-only to the app,
-- and row level security decides which rows each person can read.
-- Amounts are in USD unless a row says otherwise.

-- ---------------------------------------------------------------- retire the old model

alter publication supabase_realtime drop table
  public.products, public.batches, public.purchase_orders, public.sales, public.expenses, public.subscriptions;

drop function public.handle_new_user() cascade; -- also removes its trigger on auth.users
drop function public.activate_payment(text);
drop function public.record_sale(uuid, uuid, integer, numeric, text);
drop function public.record_purchase_order(uuid, uuid, uuid, integer, numeric);
drop policy "read own product images" on storage.objects;
drop policy "add own product images" on storage.objects;
drop policy "delete own product images" on storage.objects;
drop function public.has_access() cascade; -- also removes the old write policies

create schema legacy;
revoke all on schema legacy from public;
alter table public.subscriptions   set schema legacy;
alter table public.payments        set schema legacy;
alter table public.products        set schema legacy;
alter table public.batches         set schema legacy;
alter table public.purchase_orders set schema legacy;
alter table public.sales           set schema legacy;
alter table public.expenses        set schema legacy;

-- ---------------------------------------------------------------- business, branches, staff

create table public.businesses (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null unique references auth.users (id) on delete cascade,
  name            text not null check (length(trim(name)) > 0),
  business_type   text not null default '',
  phone           text not null default '',
  address         text not null default '',
  zig_rate        numeric(14, 4) not null default 0 check (zig_rate >= 0), -- ZiG for 1 USD; 0 = ZiG off
  vat_rate        numeric(5, 2) not null default 0 check (vat_rate between 0 and 100),
  vat_inclusive   boolean not null default true,
  loyalty_rate    numeric(8, 2) not null default 1 check (loyalty_rate >= 0), -- points per 1 USD
  receipt_footer  text not null default 'Thank you for your business!',
  session_minutes integer not null default 30 check (session_minutes between 5 and 720),
  created_at      timestamptz not null default now()
);

create table public.branches (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  address     text not null default '',
  phone       text not null default '',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index branches_name_idx on public.branches (business_id, lower(name));

-- permissions: extras on top of what the role already allows (see my_businesses).
create table public.members (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id     uuid references auth.users (id) on delete set null,
  email       text not null check (email = lower(trim(email)) and email like '%_@_%'),
  full_name   text not null default '',
  role        text not null check (role in ('owner', 'admin', 'manager', 'cashier')),
  permissions text[] not null default '{}'
    check (permissions <@ array['discount', 'refund', 'inventory', 'purchases', 'finance', 'reports']),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (business_id, email)
);
create unique index members_user_idx on public.members (user_id, business_id);

create table public.member_branches (
  member_id uuid not null references public.members (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  primary key (member_id, branch_id)
);

-- ---------------------------------------------------------------- licensing

create table public.licences (
  business_id    uuid primary key references public.businesses (id) on delete cascade,
  activation_key text not null unique
    default 'MQP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
  trial_end      timestamptz not null default now() + interval '3 days',
  expires_at     timestamptz,
  suspended      boolean not null default false
);

create table public.payments (
  reference   text primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id     uuid references auth.users (id) on delete set null,
  months      integer not null check (months in (1, 3, 6, 12)),
  amount      numeric(12, 2) not null,
  currency    text not null,
  status      text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
create index payments_business_idx on public.payments (business_id, created_at desc);

create table public.devices (
  id          uuid not null,
  business_id uuid not null references public.businesses (id) on delete cascade,
  name        text not null default '',
  last_email  text not null default '',
  last_seen   timestamptz not null default now(),
  blocked     boolean not null default false,
  primary key (id, business_id)
);

-- ---------------------------------------------------------------- products and stock

create table public.products (
  id            uuid primary key,
  business_id   uuid not null references public.businesses (id) on delete cascade,
  name          text not null check (length(trim(name)) > 0),
  code          text not null default '',
  barcode       text not null default '',
  category      text not null default '',
  selling_price numeric(12, 2) not null default 0 check (selling_price >= 0),
  taxable       boolean not null default true,
  low_stock     numeric(12, 3) not null default 5 check (low_stock >= 0),
  image_path    text,
  archived      boolean not null default false, -- "deleted": hidden, but history keeps working
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index products_business_idx on public.products (business_id, name);
create unique index products_barcode_idx on public.products (business_id, barcode) where barcode <> '' and not archived;
create unique index products_code_idx on public.products (business_id, lower(code)) where code <> '' and not archived;

-- Kept apart from products so that cashiers cannot read buying prices.
create table public.product_costs (
  product_id  uuid primary key references public.products (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  cost_price  numeric(12, 2) not null default 0 check (cost_price >= 0)
);
create index product_costs_business_idx on public.product_costs (business_id);

-- Can go below zero only through a sale made offline: the goods have already left.
create table public.branch_stock (
  branch_id  uuid not null references public.branches (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity   numeric(12, 3) not null default 0,
  primary key (branch_id, product_id)
);

create table public.stock_movements (
  id           uuid primary key default gen_random_uuid(),
  branch_id    uuid not null references public.branches (id) on delete cascade,
  product_id   uuid not null references public.products (id) on delete cascade,
  product_name text not null,
  change       numeric(12, 3) not null,
  kind         text not null check (kind in ('opening', 'sale', 'refund', 'purchase', 'adjustment', 'transfer_in', 'transfer_out')),
  ref          uuid,
  note         text not null default '',
  created_by   uuid,
  created_at   timestamptz not null default now()
);
create index stock_movements_branch_idx on public.stock_movements (branch_id, created_at desc);
create index stock_movements_ref_idx on public.stock_movements (ref);

-- ---------------------------------------------------------------- customers and suppliers

create table public.customers (
  id           uuid primary key,
  business_id  uuid not null references public.businesses (id) on delete cascade,
  name         text not null check (length(trim(name)) > 0),
  phone        text not null default '',
  email        text not null default '',
  address      text not null default '',
  credit_limit numeric(12, 2) not null default 0 check (credit_limit >= 0),
  balance      numeric(14, 2) not null default 0, -- what the customer owes
  points       numeric(14, 2) not null default 0,
  created_at   timestamptz not null default now()
);
create index customers_business_idx on public.customers (business_id, name);

create table public.suppliers (
  id          uuid primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  phone       text not null default '',
  email       text not null default '',
  address     text not null default '',
  balance     numeric(14, 2) not null default 0, -- what the business owes
  created_at  timestamptz not null default now()
);
create index suppliers_business_idx on public.suppliers (business_id, name);

-- ---------------------------------------------------------------- shifts and money

create table public.shifts (
  id           uuid primary key,
  branch_id    uuid not null references public.branches (id) on delete cascade,
  user_id      uuid references auth.users (id) on delete set null,
  cashier_name text not null,
  opening_usd  numeric(14, 2) not null default 0 check (opening_usd >= 0),
  opening_zig  numeric(14, 2) not null default 0 check (opening_zig >= 0),
  expected_usd numeric(14, 2),
  expected_zig numeric(14, 2),
  counted_usd  numeric(14, 2),
  counted_zig  numeric(14, 2),
  note         text not null default '',
  opened_at    timestamptz not null default now(),
  closed_at    timestamptz
);
create index shifts_branch_idx on public.shifts (branch_id, opened_at desc);
create unique index shifts_open_idx on public.shifts (user_id, branch_id) where closed_at is null;

create table public.sales (
  id            uuid primary key,
  branch_id     uuid not null references public.branches (id) on delete cascade,
  shift_id      uuid references public.shifts (id),
  customer_id   uuid references public.customers (id),
  customer_name text not null default 'Walk-in',
  subtotal      numeric(14, 2) not null default 0,
  discount      numeric(14, 2) not null default 0 check (discount >= 0),
  vat           numeric(14, 2) not null default 0,
  vat_rate      numeric(5, 2) not null default 0,
  total         numeric(14, 2) not null default 0, -- VAT included
  credit        numeric(14, 2) not null default 0, -- part put on the customer's account
  points        numeric(14, 2) not null default 0,
  status        text not null default 'completed' check (status in ('completed', 'refund_requested', 'refunded')),
  refund_reason text not null default '',
  refunded_at   timestamptz,
  review_note   text not null default '', -- why a manager should look at an offline sale
  created_by    uuid,
  cashier_name  text not null default '',
  created_at    timestamptz not null default now()
);
create index sales_branch_idx on public.sales (branch_id, created_at desc);
create index sales_customer_idx on public.sales (customer_id, created_at desc);

-- branch_id and created_by are repeated here so access rules need no joins.
create table public.sale_items (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references public.sales (id) on delete cascade,
  branch_id    uuid not null references public.branches (id) on delete cascade,
  created_by   uuid,
  product_id   uuid not null references public.products (id),
  product_name text not null,
  quantity     numeric(12, 3) not null check (quantity > 0),
  unit_price   numeric(12, 2) not null check (unit_price >= 0),
  total        numeric(14, 2) not null
);
create index sale_items_sale_idx on public.sale_items (sale_id);

create table public.sale_costs (
  sale_id   uuid primary key references public.sales (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  cost      numeric(14, 2) not null default 0
);

create domain public.pay_method as text check (value in ('cash', 'ecocash', 'innbucks', 'omari', 'bank'));
create domain public.currency_code as text check (value in ('USD', 'ZiG'));

create table public.sale_payments (
  id         uuid primary key default gen_random_uuid(),
  sale_id    uuid not null references public.sales (id) on delete cascade,
  branch_id  uuid not null references public.branches (id) on delete cascade,
  shift_id   uuid references public.shifts (id),
  created_by uuid,
  method     public.pay_method not null,
  currency   public.currency_code not null,
  amount     numeric(14, 2) not null check (amount > 0),
  amount_usd numeric(14, 2) not null
);
create index sale_payments_sale_idx on public.sale_payments (sale_id);
create index sale_payments_shift_idx on public.sale_payments (shift_id);

create table public.purchases (
  id            uuid primary key,
  branch_id     uuid not null references public.branches (id) on delete cascade,
  supplier_id   uuid references public.suppliers (id),
  supplier_name text not null default '',
  reference     text not null default '',
  notes         text not null default '',
  total         numeric(14, 2) not null default 0,
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index purchases_branch_idx on public.purchases (branch_id, created_at desc);

create table public.purchase_items (
  id           uuid primary key default gen_random_uuid(),
  purchase_id  uuid not null references public.purchases (id) on delete cascade,
  branch_id    uuid not null references public.branches (id) on delete cascade,
  product_id   uuid not null references public.products (id),
  product_name text not null,
  quantity     numeric(12, 3) not null check (quantity > 0),
  unit_cost    numeric(12, 2) not null check (unit_cost >= 0)
);
create index purchase_items_purchase_idx on public.purchase_items (purchase_id);

-- Every other movement of money: expenses, drawer cash, and account payments.
-- direction: 1 = money in, -1 = money out.
create table public.money_entries (
  id          uuid primary key,
  branch_id   uuid not null references public.branches (id) on delete cascade,
  shift_id    uuid references public.shifts (id),
  kind        text not null check (kind in ('expense', 'cash_in', 'cash_out', 'refund', 'customer_payment', 'supplier_payment')),
  direction   smallint not null generated always as
    (case when kind in ('cash_in', 'customer_payment') then 1 else -1 end) stored,
  category    text not null default '',
  description text not null default '',
  method      public.pay_method not null default 'cash',
  currency    public.currency_code not null default 'USD',
  amount      numeric(14, 2) not null check (amount > 0),
  amount_usd  numeric(14, 2) not null,
  customer_id uuid references public.customers (id),
  supplier_id uuid references public.suppliers (id),
  ref         uuid,
  created_by  uuid,
  user_name   text not null default '',
  created_at  timestamptz not null default now()
);
create index money_entries_branch_idx on public.money_entries (branch_id, created_at desc);
create index money_entries_shift_idx on public.money_entries (shift_id);
create index money_entries_customer_idx on public.money_entries (customer_id);
create index money_entries_supplier_idx on public.money_entries (supplier_id);

create table public.activity_log (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id   uuid references public.branches (id) on delete set null,
  user_id     uuid,
  user_name   text not null default '',
  action      text not null,
  details     text not null default '',
  created_at  timestamptz not null default now()
);
create index activity_log_idx on public.activity_log (business_id, created_at desc);

-- ---------------------------------------------------------------- who can do what

-- Businesses where the signed-in person holds a permission (any role if null).
-- owner, admin: everything. manager: everything except 'admin'.
-- cashier: selling only, plus any extras given to that person.
create function public.my_businesses(p_permission text default null) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.business_id from public.members m
   where m.user_id = auth.uid() and m.active
     and (p_permission is null
          or m.role in ('owner', 'admin')
          or (p_permission <> 'admin' and (m.role = 'manager' or p_permission = any (m.permissions))));
$$;

-- Open branches the person can enter, where they also hold the permission.
create function public.my_branches(p_permission text default null) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select b.id from public.branches b
    join public.members m on m.business_id = b.business_id and m.user_id = auth.uid() and m.active
   where (m.role in ('owner', 'admin')
          or (b.active and exists (select 1 from public.member_branches mb where mb.member_id = m.id and mb.branch_id = b.id)))
     and b.business_id in (select public.my_businesses(p_permission));
$$;

-- A paid licence keeps working for 3 days after it expires. A trial does not.
create function public.is_licensed(p_business uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.licences l
     where l.business_id = p_business and not l.suspended
       and (l.trial_end > now() or l.expires_at + interval '3 days' > now()));
$$;

-- Each write function starts with one of these two checks.
create function public.check_business(p_business uuid, p_permission text) returns public.businesses
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.businesses;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  if p_business is null or not exists (select 1 from public.my_businesses(p_permission) x where x = p_business) then
    raise exception 'You do not have permission to do this.';
  end if;
  if not public.is_licensed(p_business) then raise exception 'Your licence has expired. Please renew to continue.'; end if;
  select * into b from public.businesses where id = p_business;
  return b;
end $$;

create function public.check_branch(p_branch uuid, p_permission text) returns public.businesses
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.branches;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  if p_branch is null or not exists (select 1 from public.my_branches(p_permission) x where x = p_branch) then
    raise exception 'You do not have permission to do this in this shop.';
  end if;
  select * into r from public.branches where id = p_branch;
  if not r.active then raise exception 'This shop is closed.'; end if;
  return public.check_business(r.business_id, p_permission);
end $$;

create function public.my_name(p_business uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(m.full_name, ''), m.email) from public.members m
   where m.business_id = p_business and m.user_id = auth.uid();
$$;

create function public.log_activity(p_business uuid, p_branch uuid, p_action text, p_details text) returns void
language sql security definer set search_path = '' as $$
  insert into public.activity_log (business_id, branch_id, user_id, user_name, action, details)
  values (p_business, p_branch, auth.uid(), coalesce(public.my_name(p_business), ''), p_action, coalesce(p_details, ''));
$$;

-- ---------------------------------------------------------------- business setup

create function public.create_business(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_email text;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  if exists (select 1 from public.businesses where owner_id = auth.uid()) then
    raise exception 'You already have a business. Add more shops to it instead.';
  end if;
  if coalesce(jsonb_array_length(p->'branches'), 0) = 0 then raise exception 'Add at least one shop.'; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();

  insert into public.businesses (owner_id, name, business_type, phone, address)
  values (auth.uid(), trim(p->>'name'), coalesce(p->>'business_type', ''), coalesce(p->>'phone', ''), coalesce(p->>'address', ''))
  returning id into v_id;
  insert into public.licences (business_id) values (v_id);
  insert into public.members (business_id, user_id, email, full_name, role)
  values (v_id, auth.uid(), v_email, coalesce(trim(p->>'owner_name'), ''), 'owner');
  insert into public.branches (business_id, name, address)
  select v_id, trim(x.name), coalesce(x.address, '') from jsonb_to_recordset(p->'branches') as x(name text, address text);
  perform public.log_activity(v_id, null, 'Business created', p->>'name');
  return v_id;
end $$;

create function public.save_business(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_business((p->>'id')::uuid, 'admin');
begin
  update public.businesses set
    name = trim(p->>'name'), business_type = p->>'business_type', phone = p->>'phone', address = p->>'address',
    zig_rate = (p->>'zig_rate')::numeric, vat_rate = (p->>'vat_rate')::numeric,
    vat_inclusive = (p->>'vat_inclusive')::boolean, loyalty_rate = (p->>'loyalty_rate')::numeric,
    receipt_footer = p->>'receipt_footer', session_minutes = (p->>'session_minutes')::integer
  where id = b.id;
  perform public.log_activity(b.id, null, 'Settings changed',
    format('ZiG rate %s, VAT %s%%', p->>'zig_rate', p->>'vat_rate'));
end $$;

create function public.save_branch(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_business((p->>'business_id')::uuid, 'admin');
begin
  insert into public.branches as t (id, business_id, name, address, phone, active)
  values ((p->>'id')::uuid, b.id, trim(p->>'name'), coalesce(p->>'address', ''), coalesce(p->>'phone', ''),
          coalesce((p->>'active')::boolean, true))
  on conflict (id) do update
    set name = excluded.name, address = excluded.address, phone = excluded.phone, active = excluded.active
    where t.business_id = b.id;
  if not found then raise exception 'Shop not found.'; end if;
  perform public.log_activity(b.id, (p->>'id')::uuid, 'Shop saved', p->>'name');
exception when unique_violation then
  raise exception 'You already have a shop with that name.';
end $$;

-- Gives an email address a role. The person gets in by registering or signing in
-- with that address; see claim_memberships.
create function public.save_member(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_business((p->>'business_id')::uuid, 'admin');
  v_id uuid := (p->>'id')::uuid;
  v_role text := p->>'role';
  v_email text := lower(trim(p->>'email'));
  v_branches uuid[] := array(select jsonb_array_elements_text(coalesce(p->'branches', '[]'))::uuid);
  v_mine text;
  old public.members;
begin
  select role into v_mine from public.members where business_id = b.id and user_id = auth.uid();
  select * into old from public.members where id = v_id;
  if old.id is not null and old.business_id <> b.id then raise exception 'Employee not found.'; end if;
  if v_role is null or v_role not in ('admin', 'manager', 'cashier') then raise exception 'Choose a role.'; end if;
  if old.role = 'owner' then raise exception 'The owner''s role cannot be changed.'; end if;
  if old.user_id = auth.uid() then raise exception 'You cannot change your own role.'; end if;
  if v_mine <> 'owner' and (v_role = 'admin' or old.role = 'admin') then
    raise exception 'Only the owner can manage administrators.';
  end if;
  if v_role <> 'admin' and cardinality(v_branches) = 0 then raise exception 'Assign at least one shop.'; end if;
  if exists (select 1 from unnest(v_branches) x where x not in (select id from public.branches where business_id = b.id)) then
    raise exception 'Shop not found.';
  end if;

  insert into public.members as m (id, business_id, email, full_name, role, permissions, active)
  values (v_id, b.id, v_email, coalesce(trim(p->>'full_name'), ''), v_role,
          array(select jsonb_array_elements_text(coalesce(p->'permissions', '[]'))), coalesce((p->>'active')::boolean, true))
  on conflict (id) do update
    set email = excluded.email, full_name = excluded.full_name, role = excluded.role,
        permissions = excluded.permissions, active = excluded.active,
        -- A new address is a new person: they must sign in to claim it.
        user_id = case when m.email = excluded.email then m.user_id end;
  delete from public.member_branches where member_id = v_id;
  insert into public.member_branches select distinct v_id, x from unnest(v_branches) x;
  perform public.log_activity(b.id, null, 'Employee saved',
    format('%s: %s%s', v_email, v_role, case when (p->>'active')::boolean is false then ' (disabled)' else '' end));
exception when unique_violation then
  raise exception 'That email address is already an employee.';
end $$;

-- Connects the signed-in account to the roles given to its email address. The
-- address must be confirmed, or anyone could register as somebody else's staff.
create function public.claim_memberships() returns void
language sql security definer set search_path = '' as $$
  update public.members m set user_id = u.id
    from auth.users u
   where u.id = auth.uid() and u.email_confirmed_at is not null
     and m.email = lower(u.email) and m.user_id is null;
$$;

-- Returns true when an administrator has blocked this device.
create function public.register_device(p_id uuid, p_business uuid, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_blocked boolean;
begin
  if not exists (select 1 from public.my_businesses() x where x = p_business) then
    raise exception 'You do not have permission to do this.';
  end if;
  insert into public.devices as d (id, business_id, name, last_email)
  values (p_id, p_business, left(p_name, 80), coalesce(public.my_name(p_business), ''))
  on conflict (id, business_id) do update set last_seen = now(), last_email = excluded.last_email, name = excluded.name
  returning blocked into v_blocked;
  return v_blocked;
end $$;

create function public.set_device_blocked(p_id uuid, p_business uuid, p_blocked boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.check_business(p_business, 'admin');
  update public.devices set blocked = p_blocked where id = p_id and business_id = p_business;
  perform public.log_activity(p_business, null, case when p_blocked then 'Device blocked' else 'Device allowed' end, p_id::text);
end $$;

-- ---------------------------------------------------------------- products and stock

-- Internal. Returns the new quantity; callers decide whether it may be negative.
create function public.move_stock(
  p_branch uuid, p_product uuid, p_change numeric, p_kind text, p_ref uuid, p_note text default ''
) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_quantity numeric;
begin
  insert into public.branch_stock as s (branch_id, product_id, quantity) values (p_branch, p_product, p_change)
  on conflict (branch_id, product_id) do update set quantity = s.quantity + excluded.quantity
  returning quantity into v_quantity;
  insert into public.stock_movements (branch_id, product_id, product_name, change, kind, ref, note, created_by)
  select p_branch, p_product, name, p_change, p_kind, p_ref, coalesce(p_note, ''), auth.uid()
    from public.products where id = p_product;
  return v_quantity;
end $$;

create function public.save_product(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_business((p->>'business_id')::uuid, 'inventory');
  v_id uuid := (p->>'id')::uuid;
  v_new boolean := not exists (select 1 from public.products where id = v_id);
  v_stock numeric := coalesce((p->>'opening_stock')::numeric, 0);
begin
  insert into public.products as t
    (id, business_id, name, code, barcode, category, selling_price, taxable, low_stock, image_path)
  values (v_id, b.id, trim(p->>'name'), trim(coalesce(p->>'code', '')), trim(coalesce(p->>'barcode', '')),
          trim(coalesce(p->>'category', '')), (p->>'selling_price')::numeric, coalesce((p->>'taxable')::boolean, true),
          coalesce((p->>'low_stock')::numeric, 5), p->>'image_path')
  on conflict (id) do update
    set name = excluded.name, code = excluded.code, barcode = excluded.barcode, category = excluded.category,
        selling_price = excluded.selling_price, taxable = excluded.taxable, low_stock = excluded.low_stock,
        image_path = excluded.image_path, updated_at = now()
    where t.business_id = b.id;
  if not found then raise exception 'Product not found.'; end if;

  insert into public.product_costs (product_id, business_id, cost_price)
  values (v_id, b.id, coalesce((p->>'cost_price')::numeric, 0))
  on conflict (product_id) do update set cost_price = excluded.cost_price;

  if v_new and v_stock > 0 then
    perform public.check_branch((p->>'branch_id')::uuid, 'inventory');
    perform public.move_stock((p->>'branch_id')::uuid, v_id, v_stock, 'opening', null);
  end if;
  perform public.log_activity(b.id, null, case when v_new then 'Product added' else 'Product edited' end,
    format('%s at %s', p->>'name', p->>'selling_price'));
exception when unique_violation then
  raise exception 'Another product already uses that code or barcode (%).', p->>'name';
end $$;

-- All rows are imported, or none.
create function public.import_products(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  n integer := 0;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    perform public.save_product(r);
    n := n + 1;
  end loop;
  return n;
end $$;

create function public.archive_product(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.products;
begin
  select * into v from public.products where id = p_id;
  perform public.check_business(v.business_id, 'inventory');
  update public.products set archived = true, updated_at = now() where id = p_id;
  perform public.log_activity(v.business_id, null, 'Product deleted', v.name);
end $$;

create function public.adjust_stock(p_id uuid, p_branch uuid, p_product uuid, p_change numeric, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_branch(p_branch, 'inventory');
  v_name text;
begin
  if exists (select 1 from public.stock_movements where ref = p_id) then return; end if;
  select name into v_name from public.products where id = p_product and business_id = b.id;
  if not found then raise exception 'Product not found.'; end if;
  if coalesce(p_change, 0) = 0 then raise exception 'Enter a change that is not zero.'; end if;
  if public.move_stock(p_branch, p_product, p_change, 'adjustment', p_id, p_note) < 0 and p_change < 0 then
    raise exception 'Stock cannot go below zero.';
  end if;
  perform public.log_activity(b.id, p_branch, 'Stock adjusted', format('%s: %s (%s)', v_name, p_change, p_note));
end $$;

create function public.transfer_stock(p_id uuid, p_from uuid, p_to uuid, p_product uuid, p_quantity numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_branch(p_from, 'inventory');
  v_name text;
  v_to text;
  v_from text;
begin
  if exists (select 1 from public.stock_movements where ref = p_id) then return; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantity must be greater than 0.'; end if;
  select name into v_to from public.branches where id = p_to and business_id = b.id and active;
  if not found or p_to = p_from then raise exception 'Choose another shop to send the stock to.'; end if;
  select name into v_from from public.branches where id = p_from;
  select name into v_name from public.products where id = p_product and business_id = b.id;
  if not found then raise exception 'Product not found.'; end if;
  if public.move_stock(p_from, p_product, -p_quantity, 'transfer_out', p_id, 'To ' || v_to) < 0 then
    raise exception 'Not enough stock of % to transfer.', v_name;
  end if;
  perform public.move_stock(p_to, p_product, p_quantity, 'transfer_in', p_id, 'From ' || v_from);
  perform public.log_activity(b.id, p_from, 'Stock transferred', format('%s × %s to %s', p_quantity, v_name, v_to));
end $$;

-- ---------------------------------------------------------------- customers and suppliers

create function public.save_customer(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_business((p->>'business_id')::uuid, null);
  -- Only people who handle finances decide how much credit a customer gets.
  v_finance boolean := exists (select 1 from public.my_businesses('finance') x where x = b.id);
begin
  insert into public.customers as c (id, business_id, name, phone, email, address, credit_limit)
  values ((p->>'id')::uuid, b.id, trim(p->>'name'), coalesce(p->>'phone', ''), coalesce(p->>'email', ''),
          coalesce(p->>'address', ''), case when v_finance then coalesce((p->>'credit_limit')::numeric, 0) else 0 end)
  on conflict (id) do update
    set name = excluded.name, phone = excluded.phone, email = excluded.email, address = excluded.address,
        credit_limit = case when v_finance then excluded.credit_limit else c.credit_limit end
    where c.business_id = b.id;
  if not found then raise exception 'Customer not found.'; end if;
end $$;

create function public.save_supplier(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_business((p->>'business_id')::uuid, 'purchases');
begin
  insert into public.suppliers as s (id, business_id, name, phone, email, address)
  values ((p->>'id')::uuid, b.id, trim(p->>'name'), coalesce(p->>'phone', ''), coalesce(p->>'email', ''), coalesce(p->>'address', ''))
  on conflict (id) do update
    set name = excluded.name, phone = excluded.phone, email = excluded.email, address = excluded.address
    where s.business_id = b.id;
  if not found then raise exception 'Supplier not found.'; end if;
end $$;

-- ---------------------------------------------------------------- sales

create function public.to_usd(p_currency text, p_amount numeric, p_rate numeric) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if p_currency = 'USD' then return round(p_amount, 2); end if;
  if coalesce(p_rate, 0) <= 0 then raise exception 'Set the ZiG exchange rate in Settings first.'; end if;
  return round(p_amount / p_rate, 2);
end $$;

-- The signed-in cashier's shift at a moment in time, if there was one.
create function public.shift_at(p_branch uuid, p_time timestamptz) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.shifts
   where branch_id = p_branch and user_id = auth.uid()
     and opened_at <= p_time and (closed_at is null or closed_at >= p_time)
   order by opened_at desc limit 1;
$$;

-- Records a whole basket, its payments and the stock change together.
--
-- The id comes from the till, so sending the same sale again changes nothing.
-- "offline" sales were finished before the server heard of them. Refusing them
-- would only lose the record, so rule breaches are written to review_note for a
-- manager instead. Online sales that break a rule are refused.
create function public.record_sale(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_branch uuid := (p->>'branch_id')::uuid;
  b public.businesses := public.check_branch(v_branch, null);
  v_offline boolean := coalesce((p->>'offline')::boolean, false);
  v_time timestamptz := now();
  v_rate numeric := b.zig_rate;
  v_vat_rate numeric := b.vat_rate;
  v_inclusive boolean := b.vat_inclusive;
  v_discount numeric := round(coalesce((p->>'discount')::numeric, 0), 2);
  v_may_discount boolean := exists (select 1 from public.my_branches('discount') x where x = v_branch);
  v_shift uuid;
  v_customer public.customers;
  v_review text[] := '{}';
  v_price_changes text[] := '{}';
  v_subtotal numeric := 0;
  v_taxable numeric := 0;
  v_cost numeric := 0;
  v_vat numeric;
  v_total numeric;
  v_paid numeric := 0;
  v_credit numeric;
  v_points numeric := 0;
  v_line numeric;
  v_zig boolean := false;
  r record;
  pr public.products;
begin
  if exists (select 1 from public.sales where id = v_id and created_by = auth.uid()) then return; end if;

  if v_offline then
    v_time := least(now(), greatest((p->>'sold_at')::timestamptz, now() - interval '30 days'));
    v_rate := coalesce((p->>'zig_rate')::numeric, v_rate);
    v_vat_rate := coalesce((p->>'vat_rate')::numeric, v_vat_rate);
    v_inclusive := coalesce((p->>'vat_inclusive')::boolean, v_inclusive);
    if (v_rate, v_vat_rate, v_inclusive) is distinct from (b.zig_rate, b.vat_rate, b.vat_inclusive) then
      v_review := v_review || 'Used an older exchange or VAT rate'::text;
    end if;
  end if;
  v_shift := public.shift_at(v_branch, v_time);

  if p->>'customer_id' is not null then
    select * into v_customer from public.customers
     where id = (p->>'customer_id')::uuid and business_id = b.id for update;
    if not found then raise exception 'Customer not found.'; end if;
  end if;

  insert into public.sales (id, branch_id, shift_id, customer_id, customer_name, vat_rate, created_by, cashier_name, created_at)
  values (v_id, v_branch, v_shift, v_customer.id, coalesce(v_customer.name, 'Walk-in'), v_vat_rate, auth.uid(),
          public.my_name(b.id), v_time);

  -- Fixed order, so two tills selling the same products cannot deadlock.
  for r in
    select * from jsonb_to_recordset(p->'items') as x(product_id uuid, quantity numeric, unit_price numeric) order by product_id
  loop
    select * into pr from public.products where id = r.product_id and business_id = b.id;
    if not found or (pr.archived and not v_offline) then raise exception 'Product not found.'; end if;
    if r.quantity is null or r.quantity <= 0 then raise exception 'Quantity must be greater than 0.'; end if;
    if r.unit_price is null or r.unit_price < 0 then raise exception 'Enter a price for %.', pr.name; end if;
    if r.unit_price <> pr.selling_price then
      v_price_changes := v_price_changes || format('%s %s instead of %s', pr.name, r.unit_price, pr.selling_price);
      if not v_may_discount then
        if not v_offline then raise exception 'The price of % is %. You cannot change it.', pr.name, pr.selling_price; end if;
        v_review := v_review || format('Price of %s was %s, now %s', pr.name, r.unit_price, pr.selling_price);
      end if;
    end if;
    if public.move_stock(v_branch, pr.id, -r.quantity, 'sale', v_id) < 0 then
      if not v_offline then raise exception 'Not enough stock of %.', pr.name; end if;
      v_review := v_review || format('Sold more %s than was in stock', pr.name);
    end if;
    v_line := round(r.quantity * r.unit_price, 2);
    insert into public.sale_items (sale_id, branch_id, created_by, product_id, product_name, quantity, unit_price, total)
    values (v_id, v_branch, auth.uid(), pr.id, pr.name, r.quantity, r.unit_price, v_line);
    v_subtotal := v_subtotal + v_line;
    if pr.taxable then v_taxable := v_taxable + v_line; end if;
    v_cost := v_cost + r.quantity * coalesce((select cost_price from public.product_costs where product_id = pr.id), 0);
  end loop;
  if not exists (select 1 from public.sale_items where sale_id = v_id) then raise exception 'The basket is empty.'; end if;

  if v_discount < 0 or v_discount > v_subtotal then raise exception 'The discount is not valid.'; end if;
  if v_discount > 0 and not v_may_discount then
    if not v_offline then raise exception 'You do not have permission to give discounts.'; end if;
    v_review := v_review || 'Discount given without permission'::text;
  end if;

  -- Keep in step with totals() in src/lib/cart.ts. A discount is spread evenly, and
  -- there is a single division so both sides round the same way.
  v_total := v_subtotal - v_discount;
  v_vat := case when v_subtotal = 0 then 0
    when v_inclusive then round(v_taxable * v_total * v_vat_rate / (v_subtotal * (100 + v_vat_rate)), 2)
    else round(v_taxable * v_total * v_vat_rate / (v_subtotal * 100), 2) end;
  if not v_inclusive then v_total := v_total + v_vat; end if;

  for r in select * from jsonb_to_recordset(coalesce(p->'payments', '[]')) as x(method text, currency text, amount numeric) loop
    insert into public.sale_payments (sale_id, branch_id, shift_id, created_by, method, currency, amount, amount_usd)
    values (v_id, v_branch, v_shift, auth.uid(), r.method, r.currency, r.amount, public.to_usd(r.currency, r.amount, v_rate));
    v_paid := v_paid + public.to_usd(r.currency, r.amount, v_rate);
    v_zig := v_zig or r.currency = 'ZiG';
  end loop;

  v_credit := v_total - v_paid;
  if v_zig and abs(v_credit) <= 0.02 then v_credit := 0; end if; -- rounding between currencies
  if v_credit < 0 then raise exception 'The payments add up to more than the total.'; end if;
  if v_credit > 0 then
    if v_customer.id is null then raise exception 'Payment is short by %. Choose a customer to sell on credit.', v_credit; end if;
    if v_customer.balance + v_credit > v_customer.credit_limit
       and not exists (select 1 from public.my_branches('finance') x where x = v_branch) then
      if not v_offline then raise exception 'This is over the credit limit for %.', v_customer.name; end if;
      v_review := v_review || 'Over the customer''s credit limit'::text;
    end if;
  end if;
  if v_customer.id is not null then
    v_points := floor(v_total * b.loyalty_rate);
    update public.customers set balance = balance + v_credit, points = points + v_points where id = v_customer.id;
  end if;

  update public.sales
     set subtotal = v_subtotal, discount = v_discount, vat = v_vat, total = v_total, credit = v_credit, points = v_points,
         review_note = array_to_string(v_review, '. ')
   where id = v_id;
  insert into public.sale_costs values (v_id, v_branch, round(v_cost, 2));

  if v_discount > 0 or cardinality(v_price_changes) > 0 then
    perform public.log_activity(b.id, v_branch, 'Discount or price change',
      concat_ws(', ', case when v_discount > 0 then format('Discount %s on %s', v_discount, v_subtotal) end,
                nullif(array_to_string(v_price_changes, ', '), '')));
  end if;
end $$;

-- People with the refund permission refund at once. Anyone else can only ask, and
-- a manager then approves (by calling this) or declines. Returns the new status.
create function public.refund_sale(p_sale uuid, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s public.sales;
  b public.businesses;
  r record;
begin
  select * into s from public.sales where id = p_sale for update;
  b := public.check_branch(s.branch_id, null);
  if s.status = 'refunded' then raise exception 'This sale has already been refunded.'; end if;

  if not exists (select 1 from public.my_branches('refund') x where x = s.branch_id) then
    if s.created_by is distinct from auth.uid() then raise exception 'You do not have permission to do this.'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the refund.'; end if;
    update public.sales set status = 'refund_requested', refund_reason = trim(p_reason) where id = p_sale;
    perform public.log_activity(b.id, s.branch_id, 'Refund requested', format('%s: %s', s.total, p_reason));
    return 'refund_requested';
  end if;

  update public.sales
     set status = 'refunded', refunded_at = now(), refund_reason = coalesce(nullif(trim(p_reason), ''), refund_reason)
   where id = p_sale;
  for r in select product_id, quantity from public.sale_items where sale_id = p_sale order by product_id loop
    perform public.move_stock(s.branch_id, r.product_id, r.quantity, 'refund', p_sale);
  end loop;
  if s.customer_id is not null then
    update public.customers set balance = balance - s.credit, points = points - s.points where id = s.customer_id;
  end if;
  insert into public.money_entries
    (id, branch_id, shift_id, kind, description, method, currency, amount, amount_usd, customer_id, ref, created_by, user_name)
  select gen_random_uuid(), s.branch_id, public.shift_at(s.branch_id, now()), 'refund', 'Sale refunded',
         method, currency, amount, amount_usd, s.customer_id, p_sale, auth.uid(), public.my_name(b.id)
    from public.sale_payments where sale_id = p_sale;
  perform public.log_activity(b.id, s.branch_id, 'Sale refunded', format('%s by %s: %s', s.total, s.cashier_name, p_reason));
  return 'refunded';
end $$;

create function public.decline_refund(p_sale uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.sales;
  b public.businesses;
begin
  select * into s from public.sales where id = p_sale for update;
  b := public.check_branch(s.branch_id, 'refund');
  if s.status <> 'refund_requested' then raise exception 'There is no refund request on this sale.'; end if;
  update public.sales set status = 'completed' where id = p_sale;
  perform public.log_activity(b.id, s.branch_id, 'Refund declined', format('%s by %s', s.total, s.cashier_name));
end $$;

-- ---------------------------------------------------------------- purchases and money

create function public.record_purchase(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_branch uuid := (p->>'branch_id')::uuid;
  b public.businesses := public.check_branch(v_branch, 'purchases');
  v_supplier public.suppliers;
  v_total numeric := 0;
  v_paid numeric := round(coalesce((p->>'paid')::numeric, 0), 2);
  v_name text;
  r record;
begin
  if exists (select 1 from public.purchases where id = v_id and branch_id = v_branch) then return; end if;
  if p->>'supplier_id' is not null then
    select * into v_supplier from public.suppliers where id = (p->>'supplier_id')::uuid and business_id = b.id for update;
    if not found then raise exception 'Supplier not found.'; end if;
  end if;
  insert into public.purchases (id, branch_id, supplier_id, supplier_name, reference, notes, created_by)
  values (v_id, v_branch, v_supplier.id, coalesce(v_supplier.name, ''), coalesce(p->>'reference', ''), coalesce(p->>'notes', ''), auth.uid());

  for r in
    select * from jsonb_to_recordset(p->'items') as x(product_id uuid, quantity numeric, unit_cost numeric) order by product_id
  loop
    select name into v_name from public.products where id = r.product_id and business_id = b.id;
    if not found then raise exception 'Product not found.'; end if;
    if r.quantity is null or r.quantity <= 0 then raise exception 'Quantity must be greater than 0.'; end if;
    insert into public.purchase_items (purchase_id, branch_id, product_id, product_name, quantity, unit_cost)
    values (v_id, v_branch, r.product_id, v_name, r.quantity, r.unit_cost);
    perform public.move_stock(v_branch, r.product_id, r.quantity, 'purchase', v_id);
    insert into public.product_costs values (r.product_id, b.id, r.unit_cost)
    on conflict (product_id) do update set cost_price = excluded.cost_price;
    v_total := v_total + round(r.quantity * r.unit_cost, 2);
  end loop;
  if not exists (select 1 from public.purchase_items where purchase_id = v_id) then raise exception 'Add at least one product.'; end if;

  update public.purchases set total = v_total where id = v_id;
  if v_paid < 0 or v_paid > v_total then raise exception 'The amount paid is more than the total.'; end if;
  if v_paid < v_total and v_supplier.id is null then raise exception 'Choose a supplier, or pay the full amount.'; end if;
  update public.suppliers set balance = balance + v_total - v_paid where id = v_supplier.id;
  if v_paid > 0 then
    insert into public.money_entries
      (id, branch_id, shift_id, kind, description, method, currency, amount, amount_usd, supplier_id, ref, created_by, user_name)
    values (gen_random_uuid(), v_branch, public.shift_at(v_branch, now()), 'supplier_payment', 'Paid on purchase ' || coalesce(p->>'reference', ''),
            coalesce(p->>'method', 'cash'), 'USD', v_paid, v_paid, v_supplier.id, v_id, auth.uid(), public.my_name(b.id));
  end if;
  perform public.log_activity(b.id, v_branch, 'Purchase recorded', format('%s from %s', v_total, coalesce(v_supplier.name, 'no supplier')));
end $$;

-- Expenses, drawer cash in and out, and payments on customer and supplier accounts.
create function public.record_money(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_branch uuid := (p->>'branch_id')::uuid;
  v_kind text := p->>'kind';
  v_time timestamptz := least(now(), greatest(coalesce((p->>'at')::timestamptz, now()), now() - interval '30 days'));
  v_permission text;
  b public.businesses;
  v_currency text := coalesce(p->>'currency', 'USD');
  v_usd numeric;
begin
  v_permission := case v_kind
    when 'expense' then 'finance' when 'supplier_payment' then 'purchases'
    when 'cash_in' then null when 'cash_out' then null when 'customer_payment' then null
    else 'unknown' end;
  if v_permission = 'unknown' or v_kind is null then raise exception 'Unknown entry.'; end if;
  b := public.check_branch(v_branch, v_permission);
  if exists (select 1 from public.money_entries where id = v_id and branch_id = v_branch) then return; end if;
  v_usd := public.to_usd(v_currency, (p->>'amount')::numeric, b.zig_rate);

  if v_kind = 'customer_payment' then
    update public.customers set balance = balance - v_usd where id = (p->>'customer_id')::uuid and business_id = b.id;
    if not found then raise exception 'Customer not found.'; end if;
  elsif v_kind = 'supplier_payment' then
    update public.suppliers set balance = balance - v_usd where id = (p->>'supplier_id')::uuid and business_id = b.id;
    if not found then raise exception 'Supplier not found.'; end if;
  end if;

  insert into public.money_entries
    (id, branch_id, shift_id, kind, category, description, method, currency, amount, amount_usd,
     customer_id, supplier_id, created_by, user_name, created_at)
  values (v_id, v_branch, public.shift_at(v_branch, v_time), v_kind, coalesce(p->>'category', ''), coalesce(p->>'description', ''),
          case when v_kind in ('cash_in', 'cash_out') then 'cash' else coalesce(p->>'method', 'cash') end,
          v_currency, (p->>'amount')::numeric, v_usd,
          case when v_kind = 'customer_payment' then (p->>'customer_id')::uuid end,
          case when v_kind = 'supplier_payment' then (p->>'supplier_id')::uuid end,
          auth.uid(), public.my_name(b.id), v_time);
  perform public.log_activity(b.id, v_branch, initcap(replace(v_kind, '_', ' ')),
    format('%s %s %s', v_currency, p->>'amount', p->>'description'));
end $$;

create function public.open_shift(p_id uuid, p_branch uuid, p_usd numeric, p_zig numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses := public.check_branch(p_branch, null);
begin
  insert into public.shifts (id, branch_id, user_id, cashier_name, opening_usd, opening_zig)
  values (p_id, p_branch, auth.uid(), public.my_name(b.id), coalesce(p_usd, 0), coalesce(p_zig, 0));
  perform public.log_activity(b.id, p_branch, 'Shift opened', format('USD %s, ZiG %s', p_usd, p_zig));
exception when unique_violation then
  raise exception 'You already have an open shift in this shop.';
end $$;

-- Compares the counted cash with opening cash + cash taken - cash paid out.
create function public.close_shift(p_id uuid, p_usd numeric, p_zig numeric, p_note text) returns public.shifts
language plpgsql security definer set search_path = '' as $$
declare
  s public.shifts;
  b public.businesses;
  v_usd numeric;
  v_zig numeric;
begin
  select * into s from public.shifts where id = p_id for update;
  if s.user_id is not distinct from auth.uid() then
    b := public.check_branch(s.branch_id, null);
  else
    b := public.check_branch(s.branch_id, 'finance');
  end if;
  if s.closed_at is not null then raise exception 'This shift is already closed.'; end if;

  select coalesce(sum(x.amount) filter (where x.currency = 'USD'), 0), coalesce(sum(x.amount) filter (where x.currency = 'ZiG'), 0)
    into v_usd, v_zig
    from (select currency::text, amount from public.sale_payments where shift_id = p_id and method = 'cash'
          union all
          select currency::text, amount * direction from public.money_entries where shift_id = p_id and method = 'cash') x;
  update public.shifts
     set expected_usd = opening_usd + v_usd, expected_zig = opening_zig + v_zig,
         counted_usd = coalesce(p_usd, 0), counted_zig = coalesce(p_zig, 0), note = coalesce(p_note, ''), closed_at = now()
   where id = p_id returning * into s;
  perform public.log_activity(b.id, s.branch_id, 'Shift closed',
    format('%s: USD difference %s, ZiG difference %s', s.cashier_name, s.counted_usd - s.expected_usd, s.counted_zig - s.expected_zig));
  return s;
end $$;

-- ---------------------------------------------------------------- licence payments

-- Called only by the pesepay-status edge function, after Pesepay confirms payment.
-- Safe to call twice: one payment extends the licence once.
create function public.activate_payment(p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.payments;
begin
  update public.payments set status = 'paid', paid_at = now()
   where reference = p_reference and status <> 'paid' returning * into v;
  if v.reference is null then return; end if;
  perform public.extend_licence_by_id(v.business_id, v.months);
end $$;

create function public.extend_licence_by_id(p_business uuid, p_months integer) returns void
language sql security definer set search_path = '' as $$
  update public.licences
     set expires_at = greatest(now(), coalesce(expires_at, now())) + make_interval(months => p_months)
   where business_id = p_business;
  insert into public.activity_log (business_id, action, details)
  values (p_business, 'Licence extended', format('%s month(s)', p_months));
$$;

-- For Marlontech Solutions, from the Supabase SQL editor:
--   select extend_licence('MQP-...', 1);          -- e.g. after a cash payment
--   select suspend_licence('MQP-...', true);      -- false lifts the suspension
create function public.extend_licence(p_key text, p_months integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.licences where activation_key = upper(trim(p_key));
  if not found then raise exception 'Unknown activation key.'; end if;
  perform public.extend_licence_by_id(v_business, p_months);
end $$;

create function public.suspend_licence(p_key text, p_suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.licences set suspended = p_suspended where activation_key = upper(trim(p_key));
  if not found then raise exception 'Unknown activation key.'; end if;
end $$;

-- ---------------------------------------------------------------- permissions

-- Start from nothing. Signed-in users may read (filtered by the policies below)
-- and call the listed functions. Nobody writes to a table directly.
do $$
declare
  t text;
  f regprocedure;
begin
  foreach t in array array['businesses', 'branches', 'members', 'member_branches', 'licences', 'payments', 'devices',
    'products', 'product_costs', 'branch_stock', 'stock_movements', 'customers', 'suppliers', 'shifts', 'sales',
    'sale_items', 'sale_costs', 'sale_payments', 'purchases', 'purchase_items', 'money_entries', 'activity_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;

  for f in
    select p.oid::regprocedure from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
       'my_businesses', 'my_branches', 'is_licensed', 'check_business', 'check_branch', 'my_name', 'log_activity',
       'create_business', 'save_business', 'save_branch', 'save_member', 'claim_memberships', 'register_device',
       'set_device_blocked', 'move_stock', 'save_product', 'import_products', 'archive_product', 'adjust_stock',
       'transfer_stock', 'save_customer', 'save_supplier', 'to_usd', 'shift_at', 'record_sale', 'refund_sale',
       'decline_refund', 'record_purchase', 'record_money', 'open_shift', 'close_shift', 'activate_payment',
       'extend_licence_by_id', 'extend_licence', 'suspend_licence'])
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;

  for f in
    select p.oid::regprocedure from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = any (array[
       'my_businesses', 'my_branches', 'create_business', 'save_business', 'save_branch', 'save_member',
       'claim_memberships', 'register_device', 'set_device_blocked', 'save_product', 'import_products',
       'archive_product', 'adjust_stock', 'transfer_stock', 'save_customer', 'save_supplier', 'record_sale',
       'refund_sale', 'decline_refund', 'record_purchase', 'record_money', 'open_shift', 'close_shift'])
  loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function public.activate_payment(text) to service_role;

create policy "read" on public.businesses for select to authenticated using (id in (select public.my_businesses()));
create policy "read" on public.licences for select to authenticated using (business_id in (select public.my_businesses()));
create policy "read" on public.payments for select to authenticated using (business_id in (select public.my_businesses('admin')));
create policy "read" on public.devices for select to authenticated using (business_id in (select public.my_businesses('admin')));
create policy "read" on public.activity_log for select to authenticated using (business_id in (select public.my_businesses('admin')));
-- Stock can be sent to any shop, so people who manage stock see all shop names.
create policy "read" on public.branches for select to authenticated
  using (id in (select public.my_branches()) or business_id in (select public.my_businesses('inventory')));
create policy "read" on public.members for select to authenticated
  using (user_id = (select auth.uid()) or business_id in (select public.my_businesses('admin')));
create policy "read" on public.member_branches for select to authenticated
  using (member_id in (select id from public.members)); -- as filtered by the policy above

create policy "read" on public.products for select to authenticated using (business_id in (select public.my_businesses()));
create policy "read" on public.customers for select to authenticated using (business_id in (select public.my_businesses()));
create policy "read" on public.suppliers for select to authenticated using (business_id in (select public.my_businesses('purchases')));
create policy "read" on public.product_costs for select to authenticated
  using (business_id in (select public.my_businesses('inventory')) or business_id in (select public.my_businesses('purchases'))
         or business_id in (select public.my_businesses('reports')));
create policy "read" on public.branch_stock for select to authenticated using (branch_id in (select public.my_branches()));
create policy "read" on public.stock_movements for select to authenticated using (branch_id in (select public.my_branches('inventory')));
create policy "read" on public.purchases for select to authenticated using (branch_id in (select public.my_branches('purchases')));
create policy "read" on public.purchase_items for select to authenticated using (branch_id in (select public.my_branches('purchases')));
create policy "read" on public.sale_costs for select to authenticated using (branch_id in (select public.my_branches('reports')));

-- Cashiers see their own work; reports and refunds need everyone's.
create policy "read" on public.sales for select to authenticated
  using (branch_id in (select public.my_branches('reports')) or branch_id in (select public.my_branches('refund'))
         or (created_by = (select auth.uid()) and branch_id in (select public.my_branches())));
create policy "read" on public.sale_items for select to authenticated
  using (branch_id in (select public.my_branches('reports')) or branch_id in (select public.my_branches('refund'))
         or (created_by = (select auth.uid()) and branch_id in (select public.my_branches())));
create policy "read" on public.sale_payments for select to authenticated
  using (branch_id in (select public.my_branches('reports')) or branch_id in (select public.my_branches('refund'))
         or (created_by = (select auth.uid()) and branch_id in (select public.my_branches())));
create policy "read" on public.money_entries for select to authenticated
  using (branch_id in (select public.my_branches('finance')) or branch_id in (select public.my_branches('reports'))
         or (kind = 'supplier_payment' and branch_id in (select public.my_branches('purchases')))
         or (created_by = (select auth.uid()) and branch_id in (select public.my_branches())));
create policy "read" on public.shifts for select to authenticated
  using (branch_id in (select public.my_branches('finance')) or branch_id in (select public.my_branches('reports'))
         or (user_id = (select auth.uid()) and branch_id in (select public.my_branches())));

-- Product photos live in a folder named after the business id.
create policy "read business images" on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] in (select public.my_businesses()::text));
create policy "add business images" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] in (select public.my_businesses('inventory')::text));
create policy "delete business images" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] in (select public.my_businesses('inventory')::text));

-- ---------------------------------------------------------------- carry over existing accounts

-- Only accounts that recorded something or paid. Everyone else creates their business
-- on the next visit. The business reuses the user's id, so stored photos keep their folder.
insert into public.businesses (id, owner_id, name)
select u.id, u.id, 'My business' from auth.users u
 where exists (select 1 from legacy.products x where x.user_id = u.id)
    or exists (select 1 from legacy.batches x where x.user_id = u.id)
    or exists (select 1 from legacy.expenses x where x.user_id = u.id)
    or exists (select 1 from legacy.payments x where x.user_id = u.id);

insert into public.branches (id, business_id, name) select id, id, 'Main shop' from public.businesses;
insert into public.members (business_id, user_id, email, role)
select b.id, b.id, lower(u.email), 'owner' from public.businesses b join auth.users u on u.id = b.id;
insert into public.licences (business_id, trial_end, expires_at)
select b.id, coalesce(s.trial_end, now()), s.plan_expiry
  from public.businesses b left join legacy.subscriptions s on s.user_id = b.id;
insert into public.payments (reference, business_id, user_id, months, amount, currency, status, created_at, paid_at)
select reference, user_id, user_id, 1, amount, currency, status, created_at, paid_at from legacy.payments;

insert into public.products (id, business_id, name, category, selling_price, image_path, created_at, updated_at)
select id, user_id, name, category, selling_price, image_path, created_at, updated_at from legacy.products;
insert into public.product_costs select id, user_id, cost_price from legacy.products;
insert into public.branch_stock select user_id, id, stock_quantity from legacy.products;
insert into public.stock_movements (branch_id, product_id, product_name, change, kind, note)
select user_id, id, name, stock_quantity, 'opening', 'Carried over' from legacy.products where stock_quantity <> 0;

-- Old sales had one product each and no payment method, so they count as USD cash.
-- Their cost was not recorded either: today's cost price is the best estimate.
insert into public.sales (id, branch_id, customer_name, subtotal, total, created_by, cashier_name, created_at)
select s.id, s.user_id, s.customer_name, s.total_price, s.total_price, s.user_id, u.email, s.created_at
  from legacy.sales s join auth.users u on u.id = s.user_id;
insert into public.sale_items (sale_id, branch_id, created_by, product_id, product_name, quantity, unit_price, total)
select id, user_id, user_id, product_id, product_name, quantity, unit_price, total_price from legacy.sales;
insert into public.sale_payments (sale_id, branch_id, created_by, method, currency, amount, amount_usd)
select id, user_id, user_id, 'cash', 'USD', total_price, total_price from legacy.sales where total_price > 0;
insert into public.sale_costs
select s.id, s.user_id, s.quantity * p.cost_price from legacy.sales s join legacy.products p on p.id = s.product_id;

insert into public.suppliers (id, business_id, name)
select gen_random_uuid(), user_id, name
  from (select distinct user_id, trim(supplier_name) as name from legacy.batches where trim(supplier_name) <> '') x;
insert into public.purchases (id, branch_id, supplier_id, supplier_name, reference, notes, total, created_by, created_at)
select o.id, o.user_id, s.id, b.supplier_name, b.batch_code, b.notes, o.total_cost, o.user_id, o.created_at
  from legacy.purchase_orders o
  join legacy.batches b on b.id = o.batch_id
  left join public.suppliers s on s.business_id = o.user_id and s.name = trim(b.supplier_name);
insert into public.purchase_items (purchase_id, branch_id, product_id, product_name, quantity, unit_cost)
select id, user_id, product_id, product_name, quantity, unit_cost from legacy.purchase_orders;
insert into public.money_entries (id, branch_id, kind, category, description, amount, amount_usd, created_by, created_at)
select id, user_id, 'expense', category, title, amount, amount, user_id, created_at from legacy.expenses;

-- ---------------------------------------------------------------- live updates across devices

alter publication supabase_realtime add table
  public.businesses, public.branches, public.members, public.licences, public.products, public.branch_stock,
  public.customers, public.suppliers, public.sales, public.purchases, public.money_entries, public.shifts;
