-- Licence prices in US dollars, changed by the main administrator on the System administration page.
-- The checkout function charges these. Payments already started keep the amount they were started with.

create table public.licence_prices (
  months integer primary key check (months in (1, 3, 6, 12)),
  price  numeric(12, 2) not null check (price between 0.5 and 10000)
);
insert into public.licence_prices (months, price) values (1, 3), (3, 9), (6, 18), (12, 36);

alter table public.licence_prices enable row level security;
revoke all on public.licence_prices from anon, authenticated;
grant select on public.licence_prices to authenticated;
grant all on public.licence_prices to service_role;
create policy "read" on public.licence_prices for select to authenticated using (true);

-- p_prices: {"1": 3, "3": 9, ...}. Packages that are left out keep their price.
create function public.set_licence_prices(p_prices jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_changes text;
begin
  if not public.is_platform_admin() or not exists (
    select 1 from public.platform_admins a join auth.users u on lower(u.email) = a.email where u.id = auth.uid() and a.is_root) then
    raise exception 'Only the main administrator can change prices.';
  end if;
  if exists (select 1 from jsonb_each_text(p_prices) n
              where n.key not in ('1', '3', '6', '12') or n.value is null or n.value::numeric not between 0.5 and 10000) then
    raise exception 'Each price must be between $0.50 and $10,000.';
  end if;
  select string_agg(format('%s month(s): $%s to $%s', p.months, p.price, round(n.value::numeric, 2)), ', ' order by p.months) into v_changes
    from public.licence_prices p join jsonb_each_text(p_prices) n on n.key = p.months::text
   where p.price <> round(n.value::numeric, 2);
  if v_changes is null then return; end if;
  perform public.platform_action('Licence prices changed', v_changes);
  update public.licence_prices p set price = n.value::numeric from jsonb_each_text(p_prices) n where n.key = p.months::text;
end $$;
revoke execute on function public.set_licence_prices(jsonb) from public, anon, authenticated;
grant execute on function public.set_licence_prices(jsonb) to authenticated;
