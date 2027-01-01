-- Pesepay sends each payment result once and never again, so unfinished payments are
-- also checked on a schedule (see supabase/schedule-payment-checks.sql).

alter table public.payments add column checked_at timestamptz;

-- Hands out payments that are due for a check, and marks them so that nobody else gets
-- them for the next 4 minutes. This is what makes the public callback function safe to
-- call at any time: calling it more often does not cause more requests to Pesepay.
create function public.claim_unfinished_payments() returns setof text
language sql security definer set search_path = '' as $$
  update public.payments set checked_at = now()
   where reference in (
     select reference from public.payments
      where status = 'pending' and created_at > now() - interval '7 days'
        and coalesce(checked_at, created_at) < now() - interval '4 minutes'
      order by coalesce(checked_at, created_at) limit 20
      for update skip locked)
  returning reference;
$$;
revoke execute on function public.claim_unfinished_payments() from public, anon, authenticated;
grant execute on function public.claim_unfinished_payments() to service_role;
