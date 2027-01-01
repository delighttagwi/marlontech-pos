-- Marlontech Quick POS: schema, row level security and stock-safe write functions.
-- Ported from the Android app's SQLite database (DatabaseHelper.java).

-- ---------------------------------------------------------------- tables

create table public.subscriptions (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  trial_end   timestamptz not null,
  plan_type   text not null default 'FREE' check (plan_type in ('FREE', 'PRO')),
  plan_expiry timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.payments (
  reference   text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  amount      numeric(12, 2) not null,
  currency    text not null,
  status      text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
create index payments_user_idx on public.payments (user_id, created_at desc);

create table public.products (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  category       text not null default '',
  cost_price     numeric(12, 2) not null default 0 check (cost_price >= 0),
  selling_price  numeric(12, 2) not null default 0 check (selling_price >= 0),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  image_path     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index products_user_idx on public.products (user_id, name);

create table public.batches (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  batch_name    text not null default '',
  batch_code    text not null check (length(trim(batch_code)) > 0),
  supplier_name text not null default '',
  notes         text not null default '',
  created_at    timestamptz not null default now()
);
create index batches_user_idx on public.batches (user_id, created_at desc);

-- product_name is a snapshot, so history keeps the name used at the time.
create table public.purchase_orders (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  batch_id     uuid not null references public.batches (id),
  product_id   uuid not null references public.products (id),
  product_name text not null,
  quantity     integer not null check (quantity > 0),
  unit_cost    numeric(12, 2) not null check (unit_cost >= 0),
  total_cost   numeric(14, 2) generated always as (quantity * unit_cost) stored,
  created_at   timestamptz not null default now()
);
create index purchase_orders_user_idx on public.purchase_orders (user_id, created_at desc);
create index purchase_orders_batch_idx on public.purchase_orders (batch_id);
create index purchase_orders_product_idx on public.purchase_orders (product_id);

create table public.sales (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  product_id    uuid not null references public.products (id),
  product_name  text not null,
  quantity      integer not null check (quantity > 0),
  unit_price    numeric(12, 2) not null check (unit_price >= 0),
  total_price   numeric(14, 2) generated always as (quantity * unit_price) stored,
  customer_name text not null default 'Walk-in',
  created_at    timestamptz not null default now()
);
create index sales_user_idx on public.sales (user_id, created_at desc);
create index sales_product_idx on public.sales (product_id);

create table public.expenses (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category   text not null check (category in ('Daily Expenses', 'Monthly Expenses', 'Miscellaneous')),
  title      text not null default 'General Expense',
  amount     numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index expenses_user_idx on public.expenses (user_id, created_at desc);

-- ---------------------------------------------------------------- subscription

-- Every new account starts a 3-day trial, as in the Android app.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.subscriptions (user_id, trial_end)
  values (new.id, now() + interval '3 days')
  on conflict (user_id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.has_access() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subscriptions s
    where s.user_id = auth.uid()
      and (s.trial_end > now() or s.plan_expiry > now())
  );
$$;

-- Called only by the pesepay-status edge function, after Pesepay confirms payment.
-- Safe to call twice: one payment grants 30 days once.
create function public.activate_payment(p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  update public.payments
     set status = 'paid', paid_at = now()
   where reference = p_reference and status <> 'paid'
  returning user_id into v_user;

  if v_user is null then
    return;
  end if;

  insert into public.subscriptions as s (user_id, trial_end, plan_type, plan_expiry)
  values (v_user, now(), 'PRO', now() + interval '30 days')
  on conflict (user_id) do update
    set plan_type = 'PRO',
        plan_expiry = greatest(now(), coalesce(s.plan_expiry, now())) + interval '30 days',
        updated_at = now();
end $$;

-- ---------------------------------------------------------------- stock movements

-- The history row and the stock change succeed or fail together, and the stock
-- check happens in the same statement as the deduction, so two tills cannot
-- sell the same last item. p_id comes from the client: a retry returns the
-- original sale instead of recording it twice.
create function public.record_sale(
  p_id uuid, p_product_id uuid, p_quantity integer, p_unit_price numeric, p_customer text
) returns public.sales
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_name text;
  v_stock integer;
  v_sale public.sales;
begin
  if v_user is null then raise exception 'Please sign in.'; end if;
  if not public.has_access() then raise exception 'Your subscription has expired.'; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than 0.';
  end if;

  select * into v_sale from public.sales where id = p_id and user_id = v_user;
  if found then return v_sale; end if;

  update public.products
     set stock_quantity = stock_quantity - p_quantity, updated_at = now()
   where id = p_product_id and user_id = v_user and stock_quantity >= p_quantity
  returning name into v_name;

  if not found then
    select stock_quantity into v_stock
      from public.products where id = p_product_id and user_id = v_user;
    if not found then raise exception 'Product not found.'; end if;
    raise exception 'Insufficient stock. Available: %', v_stock;
  end if;

  insert into public.sales (id, user_id, product_id, product_name, quantity, unit_price, customer_name)
  values (p_id, v_user, p_product_id, v_name, p_quantity, p_unit_price,
          coalesce(nullif(trim(p_customer), ''), 'Walk-in'))
  returning * into v_sale;
  return v_sale;
end $$;

create function public.record_purchase_order(
  p_id uuid, p_batch_id uuid, p_product_id uuid, p_quantity integer, p_unit_cost numeric
) returns public.purchase_orders
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_name text;
  v_po public.purchase_orders;
begin
  if v_user is null then raise exception 'Please sign in.'; end if;
  if not public.has_access() then raise exception 'Your subscription has expired.'; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than 0.';
  end if;

  select * into v_po from public.purchase_orders where id = p_id and user_id = v_user;
  if found then return v_po; end if;

  perform 1 from public.batches where id = p_batch_id and user_id = v_user;
  if not found then raise exception 'Batch not found.'; end if;

  update public.products
     set stock_quantity = stock_quantity + p_quantity, updated_at = now()
   where id = p_product_id and user_id = v_user
  returning name into v_name;
  if not found then raise exception 'Product not found.'; end if;

  insert into public.purchase_orders (id, user_id, batch_id, product_id, product_name, quantity, unit_cost)
  values (p_id, v_user, p_batch_id, p_product_id, v_name, p_quantity, p_unit_cost)
  returning * into v_po;
  return v_po;
end $$;

-- ---------------------------------------------------------------- permissions

alter table public.subscriptions   enable row level security;
alter table public.payments        enable row level security;
alter table public.products        enable row level security;
alter table public.batches         enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.sales           enable row level security;
alter table public.expenses        enable row level security;

-- Start from nothing, then grant only what the app uses. Sales and purchase
-- orders are read-only here: they are written through the functions above.
revoke all on public.subscriptions, public.payments, public.products, public.batches,
  public.purchase_orders, public.sales, public.expenses from anon, authenticated;
grant all on public.subscriptions, public.payments, public.products, public.batches,
  public.purchase_orders, public.sales, public.expenses to service_role;

grant select on public.subscriptions, public.payments, public.products, public.batches,
  public.purchase_orders, public.sales, public.expenses to authenticated;
grant insert (id, name, category, cost_price, selling_price, stock_quantity, image_path),
      update (name, category, cost_price, selling_price, stock_quantity, image_path, updated_at)
  on public.products to authenticated;
grant insert (id, batch_name, batch_code, supplier_name, notes) on public.batches to authenticated;
grant insert (id, category, title, amount) on public.expenses to authenticated;

create policy "read own" on public.subscriptions   for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.payments        for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.products        for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.batches         for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.purchase_orders for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.sales           for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.expenses        for select to authenticated using (user_id = (select auth.uid()));

create policy "add own" on public.products for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.has_access()));
create policy "edit own" on public.products for update to authenticated
  using (user_id = (select auth.uid()) and (select public.has_access()))
  with check (user_id = (select auth.uid()));
create policy "add own" on public.batches for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.has_access()));
create policy "add own" on public.expenses for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.has_access()));

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.activate_payment(text) from public, anon, authenticated;
revoke execute on function public.has_access() from public, anon;
revoke execute on function public.record_sale(uuid, uuid, integer, numeric, text) from public, anon;
revoke execute on function public.record_purchase_order(uuid, uuid, uuid, integer, numeric) from public, anon;
grant execute on function public.activate_payment(text) to service_role;
grant execute on function public.has_access() to authenticated;
grant execute on function public.record_sale(uuid, uuid, integer, numeric, text) to authenticated;
grant execute on function public.record_purchase_order(uuid, uuid, uuid, integer, numeric) to authenticated;

-- ---------------------------------------------------------------- product photos

-- Private bucket. Each user can only touch files under a folder named after their id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', false, 2097152, array['image/jpeg']);

create policy "read own product images" on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "add own product images" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.has_access()));
create policy "delete own product images" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------- live updates across devices

alter publication supabase_realtime add table
  public.products, public.batches, public.purchase_orders, public.sales, public.expenses, public.subscriptions;
