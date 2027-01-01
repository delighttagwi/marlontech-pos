import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'

// The parts of a Supabase project that the migration relies on.
const SUPABASE_STUB = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  grant all on storage.objects to authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create publication supabase_realtime;
`

/** `beforeMigration` runs just before the named file, to test how existing data is carried over. */
export async function createDb(beforeMigration?: { file: string; run: (db: PGlite) => Promise<unknown> }) {
  const db = new PGlite()
  await db.exec(SUPABASE_STUB)
  const dir = new URL('../supabase/migrations/', import.meta.url)
  for (const file of readdirSync(dir).sort()) {
    if (beforeMigration && file.includes(beforeMigration.file)) await beforeMigration.run(db)
    await db.exec(readFileSync(new URL(file, dir), 'utf8'))
  }

  const addUser = async (email: string) =>
    (await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [email])).rows[0].id

  /** Runs one statement with the same role and identity a signed-in browser would have. */
  const as = <T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) =>
    db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.sub', $1, true)`, [user ?? ''])
      await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`)
      return (await tx.query<T>(sql, params)).rows
    })

  return { db, addUser, as }
}
