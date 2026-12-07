-- PropMan — partners (people the owner shares a company with). Run once in the SQL editor.
-- Adds a table and rules only; no existing rows are changed.
--
-- The owner invites by email and picks:
--   editor  can do everything in that company except invite or remove people
--   viewer  can look at everything in that company and change nothing
-- The partner signs in with that email (verified by the emailed link); member_claim() links them.

create table if not exists public.book_members (
  id text primary key default gen_random_uuid()::text,
  book_id text not null references public.books(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) between 3 and 320),
  role text not null default 'editor' check (role in ('editor', 'viewer')),
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (book_id, email)
);
create index if not exists book_members_user_idx on public.book_members (user_id);
create index if not exists book_members_email_idx on public.book_members (email);

-- "Can change this company": the owner or an editor. Every landlord policy already uses this,
-- so editors get the same access as the owner on properties, tenants, money, files…
create or replace function public.is_my_book(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.books where id = b and owner_id = auth.uid())
      or exists (select 1 from public.book_members where book_id = b and user_id = auth.uid() and role = 'editor')
$$;

-- "Can see this company": the owner or any partner.
create or replace function public.can_read_book(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.books where id = b and owner_id = auth.uid())
      or exists (select 1 from public.book_members where book_id = b and user_id = auth.uid())
$$;

-- "Owns this company": only the owner can invite or remove people.
create or replace function public.owns_book(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.books where id = b and owner_id = auth.uid())
$$;

-- Link the signed-in user to invitations sent to their (verified) email. Called at sign-in.
create or replace function public.member_claim() returns int
language plpgsql security definer set search_path = public, auth as $$
declare
  em text := lower(coalesce(auth.jwt() ->> 'email', ''));
  n int;
begin
  if auth.uid() is null or em = '' then return 0; end if;
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null and lower(email) = em) then
    return 0;
  end if;
  update public.book_members set user_id = auth.uid() where user_id is null and email = em;
  get diagnostics n = row_count;
  return n;
end $$;

-- A company can never change hands by an edit (an editor can rename it, not take it).
create or replace function public.books_keep_owner() returns trigger language plpgsql as $$
begin
  if new.owner_id <> old.owner_id then raise exception 'owner cannot change' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists books_keep_owner on public.books;
create trigger books_keep_owner before update on public.books for each row execute function public.books_keep_owner();

-- Partners: see the company row; editors can change its settings. (Owners keep "landlord books".)
drop policy if exists "partner books read" on public.books;
create policy "partner books read" on public.books for select to authenticated using (public.can_read_book(id));
drop policy if exists "partner books edit" on public.books;
create policy "partner books edit" on public.books for update to authenticated using (public.is_my_book(id)) with check (public.is_my_book(id));

-- View-only partners: read everything in the company.
do $$
declare t text;
begin
  foreach t in array array['properties', 'units', 'loans', 'vendors', 'tenants', 'issues', 'issue_notes', 'transactions', 'reminders', 'letters', 'attachments', 'docs'] loop
    continue when to_regclass('public.' || t) is null;
    execute format('drop policy if exists "partner read" on public.%I', t);
    execute format('create policy "partner read" on public.%I for select to authenticated using (public.can_read_book(book_id))', t);
  end loop;
end $$;

drop policy if exists "partner files read" on storage.objects;
create policy "partner files read" on storage.objects for select to authenticated
  using (bucket_id = 'propman' and public.can_read_book((storage.foldername(name))[1]));

-- The partner list: the owner manages it; partners can see who else is on it and remove themselves.
alter table public.book_members enable row level security;
drop policy if exists "owner members" on public.book_members;
create policy "owner members" on public.book_members for all to authenticated
  using (public.owns_book(book_id)) with check (public.owns_book(book_id));
drop policy if exists "partner members read" on public.book_members;
create policy "partner members read" on public.book_members for select to authenticated using (public.can_read_book(book_id));
drop policy if exists "partner leave" on public.book_members;
create policy "partner leave" on public.book_members for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.book_members to authenticated;
revoke all on public.book_members from anon;
revoke all on function public.can_read_book(text), public.owns_book(text), public.member_claim() from public, anon;
grant execute on function public.can_read_book(text), public.owns_book(text), public.member_claim() to authenticated;
