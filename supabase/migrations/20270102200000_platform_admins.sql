-- IT administrators of Marlontech Solutions. They stand above all businesses: they
-- see how every business is doing, manage licences, and appoint other IT administrators.
-- They do not become members of a business, so they cannot sell or change its records.

-- is_root: cannot be removed from the app, so the system always keeps an administrator.
create table public.platform_admins (
  email      text primary key check (email = lower(trim(email)) and email like '%_@_%'),
  full_name  text not null default '',
  is_root    boolean not null default false,
  added_by   text not null default '',
  created_at timestamptz not null default now()
);
insert into public.platform_admins (email, is_root, added_by) values ('delighttagwi@gmail.com', true, 'Setup');

create table public.platform_log (
  id         uuid primary key default gen_random_uuid(),
  email      text not null,
  action     text not null,
  details    text not null default '',
  created_at timestamptz not null default now()
);
create index platform_log_idx on public.platform_log (created_at desc);

-- The address must be confirmed, or anyone could register it and take over.
create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_admins a join auth.users u on lower(u.email) = a.email
     where u.id = auth.uid() and u.email_confirmed_at is not null);
$$;

-- Refuses everyone else, and writes down what was done.
create function public.platform_action(p_action text, p_details text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'Only IT administrators can do this.'; end if;
  insert into public.platform_log (email, action, details)
  select lower(email), p_action, coalesce(p_details, '') from auth.users where id = auth.uid();
end $$;

-- One row per business, with its owner, licence, size and recent sales.
create function public.platform_businesses() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'Only IT administrators can do this.'; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
      select b.id, b.name, b.business_type, b.phone, b.created_at, u.email as owner_email, to_jsonb(l) as licence,
             (select count(*) from public.branches r where r.business_id = b.id and r.active) as shops,
             (select count(*) from public.members m where m.business_id = b.id and m.active) as staff,
             (select count(*) from public.devices d where d.business_id = b.id) as devices,
             (select max(d.last_seen) from public.devices d where d.business_id = b.id) as last_seen,
             s.sales, s.total, s.to_review
        from public.businesses b
        join auth.users u on u.id = b.owner_id
        left join public.licences l on l.business_id = b.id
        cross join lateral (
          select count(*) as sales, coalesce(sum(t.total), 0) as total, count(*) filter (where t.review_note <> '') as to_review
            from public.sales t join public.branches r on r.id = t.branch_id
           where r.business_id = b.id and t.status <> 'refunded' and t.created_at > now() - interval '30 days') s
    ) x);
end $$;

-- The latest activity of one business, or of all of them.
create function public.platform_activity(p_business uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'Only IT administrators can do this.'; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
      select a.id, b.name as business, a.user_name, a.action, a.details, a.created_at
        from public.activity_log a join public.businesses b on b.id = a.business_id
       where p_business is null or a.business_id = p_business
       order by a.created_at desc limit 200) x);
end $$;

create function public.platform_extend_licence(p_business uuid, p_months integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  select name into v_name from public.businesses where id = p_business;
  perform public.platform_action('Licence extended', format('%s: %s month(s)', v_name, p_months));
  if v_name is null then raise exception 'Business not found.'; end if;
  if p_months is null or p_months not between 1 and 36 then raise exception 'Choose between 1 and 36 months.'; end if;
  perform public.extend_licence_by_id(p_business, p_months);
end $$;

create function public.platform_suspend_licence(p_business uuid, p_suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
  v_action text := case when p_suspended then 'Licence suspended' else 'Licence suspension lifted' end;
begin
  select name into v_name from public.businesses where id = p_business;
  perform public.platform_action(v_action, v_name);
  update public.licences set suspended = p_suspended where business_id = p_business;
  if not found then raise exception 'Business not found.'; end if;
  insert into public.activity_log (business_id, user_name, action) values (p_business, 'Marlontech IT', v_action);
end $$;

create function public.add_platform_admin(p_email text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.platform_action('IT administrator added', lower(trim(p_email)));
  insert into public.platform_admins (email, full_name, added_by)
  select lower(trim(p_email)), coalesce(trim(p_name), ''), lower(email) from auth.users where id = auth.uid();
exception when unique_violation then
  raise exception 'That email address is already an IT administrator.';
end $$;

create function public.remove_platform_admin(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.platform_action('IT administrator removed', p_email);
  if exists (select 1 from auth.users where id = auth.uid() and lower(email) = p_email) then
    raise exception 'You cannot remove yourself.';
  end if;
  delete from public.platform_admins where email = p_email and not is_root;
  if not found then raise exception 'This administrator cannot be removed.'; end if;
end $$;

alter table public.platform_admins enable row level security;
alter table public.platform_log enable row level security;
revoke all on public.platform_admins, public.platform_log from anon, authenticated;
grant select on public.platform_admins, public.platform_log to authenticated;
grant all on public.platform_admins, public.platform_log to service_role;
create policy "read" on public.platform_admins for select to authenticated using ((select public.is_platform_admin()));
create policy "read" on public.platform_log for select to authenticated using ((select public.is_platform_admin()));

revoke execute on function public.is_platform_admin(), public.platform_action(text, text), public.platform_businesses(),
  public.platform_activity(uuid), public.platform_extend_licence(uuid, integer), public.platform_suspend_licence(uuid, boolean),
  public.add_platform_admin(text, text), public.remove_platform_admin(text) from public, anon, authenticated;
grant execute on function public.is_platform_admin(), public.platform_businesses(), public.platform_activity(uuid),
  public.platform_extend_licence(uuid, integer), public.platform_suspend_licence(uuid, boolean),
  public.add_platform_admin(text, text), public.remove_platform_admin(text) to authenticated;
