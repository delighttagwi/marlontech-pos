# Marlontech Quick POS (web)

Inventory, sales, batches, expenses and reports in the browser. A TypeScript port of the Android app,
with Supabase replacing SQLite and Firebase.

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
3. Copy `.env.example` to `.env.local` and fill in the project URL and anon key.
4. Start the app:
   ```
   npm install
   npm run dev
   ```
5. In Supabase, open Authentication > URL Configuration and set the Site URL to the address of the app.

## Payments

The Pesepay keys stay on the server. Copy `supabase/functions/.env.example` to `supabase/functions/.env`, fill it in, then:

```
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy pesepay-initiate pesepay-status
```

`PESEPAY_MODE=test` uses the sandbox, where no money moves. For real payments set it to `live`, use the
live keys, set `SITE_URL` to the public address, and run both commands again.

## Checks

```
npm test         # database rules, statistics, reports, payments
npm run build    # type check and production build
```

The database tests run the real migration on an in-process Postgres, so Docker is not needed.

## Where things are

| Path | What it holds |
| --- | --- |
| `supabase/migrations` | Tables, security rules, stock and subscription functions |
| `supabase/functions` | Pesepay checkout and payment confirmation |
| `src/pages` | One file per screen |
| `src/lib` | Supabase calls, statistics, reports |
| `src/config.ts` | App name and displayed price |

The amount actually charged is set in `supabase/functions/pesepay-initiate/index.ts`.

## Differences from the Android app

- Sales and stock change together in the database, so two devices cannot oversell or overwrite each other's stock.
- Pro is activated only after Pesepay confirms the payment to the server.
- An internet connection is needed to load and save data.
- There are no adverts (AdMob is for mobile apps).
