-- PropMan — mileage, "no receipt" marks, and receipts by email. Run once in the SQL editor
-- (after docs.sql). Adds tables, one column and functions; no existing rows are changed. Safe to run again.

-- ── Mileage ─────────────────────────────────────────────────────
create table if not exists public.trips (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  property_id text not null,
  date date not null,
  miles numeric(8, 1) not null check (miles > 0 and miles <= 5000),
  purpose text not null default '',
  created_at timestamptz not null default now(),
  foreign key (property_id, book_id) references public.properties(id, book_id) on delete cascade
);
create index if not exists trips_book_idx on public.trips (book_id);
alter table public.trips enable row level security;
drop policy if exists "landlord trips" on public.trips;
create policy "landlord trips" on public.trips for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
do $$
begin
  if exists (select 1 from pg_proc where proname = 'can_read_book' and pronamespace = 'public'::regnamespace) then
    execute 'drop policy if exists "partner read" on public.trips';
    execute 'create policy "partner read" on public.trips for select to authenticated using (public.can_read_book(book_id))';
  end if;
end $$;
grant select, insert, update, delete on public.trips to authenticated;
revoke all on public.trips from anon;

-- ── Small settings (expenses marked "no receipt") ──────────────
alter table public.books add column if not exists prefs jsonb not null default '{}'::jsonb;

-- ── Receipts by email ───────────────────────────────────────────
-- Each company gets a private address (a long random code). Mail sent to it lands in `inbox`
-- until the app, opened by the owner or an editor, moves it into Files and clears it.

create table if not exists public.book_inbox (
  book_id text primary key references public.books(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);
alter table public.book_inbox enable row level security;
revoke all on public.book_inbox from anon, authenticated;

create table if not exists public.inbox (
  id text primary key default gen_random_uuid()::text,
  book_id text not null references public.books(id) on delete cascade,
  sender text not null default '',
  subject text not null default '',
  name text not null,
  mime text not null,
  -- The file, base64. Kept only until the app picks it up.
  data text not null,
  received_at timestamptz not null default now()
);
create index if not exists inbox_book_idx on public.inbox (book_id);
alter table public.inbox enable row level security;
drop policy if exists "landlord inbox read" on public.inbox;
create policy "landlord inbox read" on public.inbox for select to authenticated using (public.is_my_book(book_id));
drop policy if exists "landlord inbox clear" on public.inbox;
create policy "landlord inbox clear" on public.inbox for delete to authenticated using (public.is_my_book(book_id));
grant select, delete on public.inbox to authenticated;
revoke all on public.inbox from anon;

-- The company's email code (made the first time it's asked for). Owner and editors only.
create or replace function public.inbox_code(b text) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.is_my_book(b) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.book_inbox (book_id) values (b) on conflict (book_id) do nothing;
  select token into t from public.book_inbox where book_id = b;
  return t;
end $$;

-- A new code (the old address stops working), e.g. if it started getting spam.
create or replace function public.inbox_new_code(b text) returns text
language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_my_book(b) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.book_inbox (book_id, token) values (b, t)
    on conflict (book_id) do update set token = excluded.token, created_at = now();
  return t;
end $$;

-- Called by the site when an email arrives: files is [{name, mime, data}]. Only photos, PDFs and
-- email text, at most 10 per email, about 8 MB each, and 100 waiting per company.
create or replace function public.inbox_drop(code text, sender text, subject text, files jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  b text;
  n int;
begin
  if code !~ '^[0-9a-f]{32}$' or jsonb_typeof(files) <> 'array' then return 0; end if;
  select book_id into b from public.book_inbox where token = code;
  if b is null then return 0; end if;
  if (select count(*) from public.inbox where book_id = b) >= 100 then return 0; end if;
  insert into public.inbox (book_id, sender, subject, name, mime, data)
  select b, left(coalesce(sender, ''), 320), left(coalesce(subject, ''), 300), left(f ->> 'name', 200), f ->> 'mime', f ->> 'data'
  from (select f from jsonb_array_elements(files) as f limit 10) x
  where f ->> 'mime' in ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'application/pdf', 'text/html', 'text/plain')
    and length(coalesce(f ->> 'name', '')) > 0
    and length(coalesce(f ->> 'data', '')) between 1 and 11500000;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.inbox_code(text), public.inbox_new_code(text), public.inbox_drop(text, text, text, jsonb) from public, anon;
grant execute on function public.inbox_code(text), public.inbox_new_code(text) to authenticated;
grant execute on function public.inbox_drop(text, text, text, jsonb) to anon;
