-- Run once in the Supabase SQL editor, after deploying the functions.
-- Replace YOUR-PROJECT-REF first. Running it again replaces the schedule.
-- Look at the results with: select * from cron.job_run_details order by start_time desc limit 10;
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('check-unfinished-payments', '*/5 * * * *', $$
  select net.http_post(url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/pesepay-callback', body := '{}'::jsonb);
$$);
