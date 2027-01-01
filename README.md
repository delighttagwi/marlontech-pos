# Marlontech Quick POS

Point of sale and business management for shops in Zimbabwe: one business, many shops, and staff with roles.

React + Vite · Supabase (Postgres, Auth, Storage, Realtime, Edge Functions) · Pesepay

## Setup

Needs Node 22 or newer.

1. Create a project at supabase.com.
2. Create the database, photo storage and security rules:
   ```
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push
   ```
3. Copy `.env.example` to `.env.local` and fill in the project URL and anon key. The `NEXT_PUBLIC_` names from the
   Supabase dashboard work too.
4. Start the app:
   ```
   npm install
   npm run dev
   ```
5. In Supabase, open Authentication > URL Configuration and set the Site URL to the address of the app.

   Keep "Confirm email" switched on: a role is given to an email address, so the address must be proven.

## How access works

1. A new person registers and creates their business and its shops.
2. Under Employees & Branches, the owner gives an email address a role and the shops it may open.
3. That person registers with the same address and lands in their shop.

| Role | Can do |
| --- | --- |
| Owner, administrator | Everything in every shop. Only the owner manages administrators. |
| Manager | Runs the assigned shops: stock, suppliers, expenses, refunds, reports |
| Cashier | Sells in the assigned shops and sees only their own sales. Extra permissions can be added per person. |

The rules are enforced in the database, not just hidden on screen. `my_businesses()` and `my_branches()` in the
second migration are the single source; `src/lib/access.ts` mirrors them to decide what to show.

## Working offline

Sales, expenses, cash movements and customers are kept on the device and sent when internet returns. An offline
sale is never refused for low stock or an old price, because the goods have left; it is marked for a manager to check.
Anything else the server refuses is listed under Settings, where it can be retried.

## Licences

The main administrator changes the prices under System administration > Prices. A business starts with a 3-day trial, and a paid licence keeps
working for 3 days after it expires. Marlontech Solutions can manage licences in the Supabase SQL editor:

```
select extend_licence('MQP-...', 1);       -- months
select suspend_licence('MQP-...', true);   -- false lifts it
```

IT administrators can do the same in the app, under System administration (`/system`). They see every business,
its licence, size, sales and activity, and can add other IT administrators by email. The first one is set in
`supabase/migrations/20270102200000_platform_admins.sql`. It cannot be removed from the app.

## Payments

The Pesepay keys stay on the server. Copy `supabase/functions/.env.example` to `supabase/functions/.env`, fill it in, then:

```
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy pesepay-initiate pesepay-status pesepay-callback --use-api
```

Then run `supabase/schedule-payment-checks.sql` once in the SQL editor. Pesepay reports each result to
`pesepay-callback` once and never again, so the schedule catches the ones that get lost. A licence is extended only
after the server has asked Pesepay and the status and amount are right.

`PESEPAY_MODE=test` uses the sandbox, where no money moves. For real payments set it to `live`, use the
live keys, set `SITE_URL` to the public https address (customers return to `SITE_URL/payment/return`; list several
addresses with commas), and run both commands again.

The sandbox takes US dollars by EcoCash, Visa and Mastercard only. Its EcoCash test numbers are `0777777777` (succeeds)
and `0770000000` (fails). More: https://developers.pesepay.com/testing/test-credentials/

## Checks

```
npm test         # access rules, sales, stock, shifts, reports, payments
npm run build    # type check and production build
```

The database tests run the real migration on an in-process Postgres, so Docker is not needed.

## Where things are

| Path | What it holds |
| --- | --- |
| `supabase/migrations` | Tables, security rules, stock and subscription functions |
| `supabase/functions` | Pesepay checkout and payment confirmation |
| `src/pages` | One file per section |
| `src/context` | Sign-in, then business and shop, then the open shop's data |
| `src/lib` | Till arithmetic, offline queue, statistics, reports, Supabase calls |
| `src/config.ts` | App name and contact details |

Sales totals are worked out in `src/lib/cart.ts` and again in `record_sale()`. Change both together; a test compares them.
