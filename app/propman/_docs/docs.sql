-- PropMan — Files (receipts, bills, leases, tax forms kept by property). Run once in the SQL editor.
-- Adds one table and its rules; no existing rows are changed. Safe to run again.
-- The files themselves already live in the private `propman` storage bucket; this table is the list.

create table if not exists public.docs (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  file_id text not null,
  name text not null default '',
  kind text not null default 'other' check (kind in ('receipt', 'bill', 'statement', 'tax_form', 'lease', 'insurance', 'closing', 'photo', 'other')),
  property_id text,
  unit_id text,
  added_on date not null default current_date,
  read jsonb,
  no_entry boolean not null default false,
  note text not null default '',
  created_at timestamptz not null default now(),
  foreign key (property_id, book_id) references public.properties(id, book_id) on delete set null (property_id, unit_id),
  foreign key (unit_id, book_id) references public.units(id, book_id) on delete set null (unit_id)
);
create index if not exists docs_book_idx on public.docs (book_id);

alter table public.docs enable row level security;

-- The owner, and partners who can make changes.
drop policy if exists "landlord docs" on public.docs;
create policy "landlord docs" on public.docs for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));

-- View-only partners can see the list (only once partner sharing is set up).
do $$
begin
  if exists (select 1 from pg_proc where proname = 'can_read_book' and pronamespace = 'public'::regnamespace) then
    execute 'drop policy if exists "partner read" on public.docs';
    execute 'create policy "partner read" on public.docs for select to authenticated using (public.can_read_book(book_id))';
  end if;
end $$;

grant select, insert, update, delete on public.docs to authenticated;
revoke all on public.docs from anon;
