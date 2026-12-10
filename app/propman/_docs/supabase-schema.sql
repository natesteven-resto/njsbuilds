-- PropMan — Supabase schema (Phase 2). Run once in the SQL editor of the PropMan Supabase project
-- (its own project, not Film Room's). Mirrors app/propman/_lib/types.ts.
--
-- Money is integer cents. Dates are DATE (local calendar day). Ids are text so records created
-- offline in the browser (crypto.randomUUID) keep their ids when they sync.
--
-- Who can see what:
--   Landlord  owns a `books` row. Full read/write on everything under their books.
--   Tenant    is a signed-in user whose verified email matches a `tenants` row. They get NO table
--             access. Everything goes through portal_* functions, which only return their own lease,
--             balance, payments, and issues (with non-internal notes), and only let them open issues
--             and add notes for their own unit.
--
-- Every link between records (unit → property, tenant → unit, transaction → issue …) is a composite
-- foreign key that includes book_id, so a record can never point into someone else's books.


-- ── Tables ────────────────────────────────────────────────────────────────

create table public.books (
  id text primary key default gen_random_uuid()::text,
  -- One account can own several companies (each its own books); the app's switcher picks one.
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null default 'My Rentals',
  accounts text[] not null default array['Checking', 'Credit card', 'Cash'],
  grace_days int not null default 5 check (grace_days between 0 and 28),
  -- Remembered bank-import choices: [{key, skip?, propertyId?, unitId?, categoryId?, payee?}]
  bank_rules jsonb not null default '[]'::jsonb check (jsonb_typeof(bank_rules) = 'array'),
  -- Late fee added to a month's rent once it's past the grace period: flat cents, or percent of rent.
  late_fee_mode text not null default 'none' check (late_fee_mode in ('none', 'flat', 'percent')),
  late_fee_value numeric not null default 0 check (late_fee_value >= 0),
  deposit_return_days int not null default 30 check (deposit_return_days between 0 and 90),
  contact_phone text not null default '',     -- printed on letters to tenants
  pay_instructions text not null default '' check (length(pay_instructions) <= 1000),
  -- Cash flow calendar: {startBalance, startDate, items[], hidden[]}
  forecast jsonb not null default '{}'::jsonb check (jsonb_typeof(forecast) = 'object'),
  created_at timestamptz not null default now()
);

create table public.properties (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  name text not null,
  address text not null default '',
  city text not null default '',
  state text not null default '',
  zip text not null default '',
  type text not null default 'single' check (type in ('single', 'multi', 'condo', 'commercial', 'land', 'other')),
  color text not null default '#f0b429',
  purchase_price bigint,
  purchase_date date,
  land_value bigint check (land_value >= 0),          -- for depreciation: land isn't depreciated
  closing_costs bigint check (closing_costs >= 0),
  in_service_date date,                               -- first rented, if later than purchase
  managed_by text not null default '',                -- management company that runs it ('' = the landlord does)
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, book_id)
);

create table public.units (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  property_id text not null,
  label text not null,
  rent bigint not null default 0 check (rent >= 0),
  sort int not null default 0,
  unique (id, book_id),
  unique (id, property_id),
  foreign key (property_id, book_id) references public.properties(id, book_id) on delete cascade
);

-- Mortgages. Each payment is booked as transactions (interest / principal / escrow) with loan_id set.
create table public.loans (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  property_id text not null,
  lender text not null default '',
  payment bigint not null check (payment > 0),
  rate numeric not null check (rate >= 0 and rate < 100),
  balance bigint not null default 0 check (balance >= 0),
  balance_as_of date not null,
  escrow_taxes bigint not null default 0 check (escrow_taxes >= 0),
  escrow_insurance bigint not null default 0 check (escrow_insurance >= 0),
  due_day int check (due_day between 1 and 28),
  closed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, book_id),
  foreign key (property_id, book_id) references public.properties(id, book_id) on delete cascade
);

-- People you pay for work. Payments match a vendor by payee name (or one of their other names).
create table public.vendors (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  trade text not null default 'other',
  phone text not null default '',
  email text not null default '',
  notes text not null default '' check (length(notes) <= 5000),
  aka text[] not null default '{}',     -- other names they show up as (bank text, old names)
  w9 boolean not null default false,    -- W-9 on file
  no_1099 boolean not null default false, -- a corporation or store: no 1099 needed
  created_at timestamptz not null default now(),
  unique (id, book_id)
);

create table public.tenants (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  property_id text not null,
  unit_id text not null,
  name text not null,
  email text not null default '',
  phone text not null default '',
  lease_start date,
  lease_end date,
  due_day int not null default 1 check (due_day between 1 and 28),
  deposit bigint,
  move_out date,
  notes text not null default '',
  deposit_settled_on date,
  deposit_statement text not null default '',  -- itemized statement as sent at settlement
  fees_waived text[] not null default '{}',   -- months (YYYY-MM) whose late fee was waived
  -- Set when the tenant signs in to the portal with this email (see portal_claim()).
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, book_id),
  foreign key (property_id, book_id) references public.properties(id, book_id) on delete cascade,
  foreign key (unit_id, book_id) references public.units(id, book_id) on delete cascade,
  foreign key (unit_id, property_id) references public.units(id, property_id) on delete cascade
);

create table public.issues (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  property_id text not null,
  unit_id text,
  tenant_id text,
  kind text not null default 'repair' check (kind in ('repair', 'incident', 'complaint', 'inspection', 'turnover', 'other')),
  title text not null check (length(title) between 1 and 200),
  details text not null default '' check (length(details) <= 5000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'urgent')),
  status text not null default 'open' check (status in ('open', 'scheduled', 'waiting', 'done')),
  reported_on date not null default current_date,
  scheduled_for date,
  vendor text not null default '',
  resolved_on date,
  -- 'landlord' or 'tenant': who opened it (tenant requests show up on the landlord's Today).
  opened_by text not null default 'landlord' check (opened_by in ('landlord', 'tenant')),
  -- Photos / documents: ids of files kept on the landlord's device (the files themselves aren't uploaded yet).
  files text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, book_id),
  foreign key (property_id, book_id) references public.properties(id, book_id) on delete cascade,
  foreign key (unit_id, book_id) references public.units(id, book_id) on delete set null (unit_id),
  foreign key (tenant_id, book_id) references public.tenants(id, book_id) on delete set null (tenant_id)
);

create table public.issue_notes (
  id text primary key default gen_random_uuid()::text,
  issue_id text not null,
  book_id text not null references public.books(id) on delete cascade,
  author text not null default 'landlord' check (author in ('landlord', 'tenant')),
  -- Internal notes are never shown to the tenant.
  internal boolean not null default true,
  text text not null check (length(text) between 1 and 5000),
  at timestamptz not null default now(),
  foreign key (issue_id, book_id) references public.issues(id, book_id) on delete cascade
);

-- Chart of accounts is code (categories.ts); category_id is the string id, validated in the app.
create table public.transactions (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  property_id text not null,
  unit_id text,
  issue_id text,
  date date not null,
  kind text not null check (kind in ('income', 'expense')),
  category_id text not null,
  amount bigint not null check (amount > 0),
  payee text not null default '',
  memo text not null default '',
  account text not null default '',
  bank_text text not null default '',  -- the bank's own description, for imported rows
  tenant_id text,                      -- who it's from / for (deposits, rent); older rows leave it empty
  loan_id text,                        -- part of a split mortgage payment
  files text[] not null default '{}',  -- receipts: ids of files kept on the landlord's device
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, book_id),
  foreign key (property_id, book_id) references public.properties(id, book_id) on delete cascade,
  foreign key (unit_id, book_id) references public.units(id, book_id) on delete set null (unit_id),
  foreign key (issue_id, book_id) references public.issues(id, book_id) on delete set null (issue_id),
  foreign key (tenant_id, book_id) references public.tenants(id, book_id) on delete set null (tenant_id),
  foreign key (loan_id, book_id) references public.loans(id, book_id) on delete set null (loan_id)
);

-- Notices and letters sent to tenants, kept exactly as sent.
create table public.letters (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  tenant_id text not null,
  issue_id text,
  kind text not null check (kind in ('late', 'renewal', 'entry', 'moveout', 'welcome', 'note')),
  subject text not null default '' check (length(subject) <= 300),
  body text not null default '' check (length(body) <= 20000),
  sent_on date not null default current_date,
  via text not null default 'copy' check (via in ('email', 'text', 'copy', 'print')),
  month text,                          -- rent reminders: the month (YYYY-MM) it was about
  created_at timestamptz not null default now(),
  foreign key (tenant_id, book_id) references public.tenants(id, book_id) on delete cascade,
  foreign key (issue_id, book_id) references public.issues(id, book_id) on delete set null (issue_id)
);

create table public.reminders (
  id text primary key,
  book_id text not null references public.books(id) on delete cascade,
  property_id text,
  unit_id text,
  title text not null,
  due date not null,
  repeat text not null default 'none' check (repeat in ('none', 'monthly', 'quarterly', 'semiannual', 'yearly')),
  notes text not null default '',
  completed date[] not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (property_id, book_id) references public.properties(id, book_id) on delete cascade,
  foreign key (unit_id, book_id) references public.units(id, book_id) on delete set null (unit_id)
);

-- Receipts and photos. Files live in the private `propman` storage bucket under <book_id>/...
create table public.attachments (
  id text primary key default gen_random_uuid()::text,
  book_id text not null references public.books(id) on delete cascade,
  transaction_id text,
  issue_id text,
  path text not null,
  name text not null default '',
  mime text not null default '',
  size bigint not null default 0,
  uploaded_by text not null default 'landlord' check (uploaded_by in ('landlord', 'tenant')),
  created_at timestamptz not null default now(),
  check (transaction_id is not null or issue_id is not null),
  check (split_part(path, '/', 1) = book_id),
  foreign key (transaction_id, book_id) references public.transactions(id, book_id) on delete cascade,
  foreign key (issue_id, book_id) references public.issues(id, book_id) on delete cascade
);

create index books_owner_idx on public.books (owner_id, created_at);
create index on public.properties (book_id);
create index on public.units (property_id);
create index on public.tenants (book_id);
create index on public.tenants (user_id);
create index on public.tenants (lower(email));
create index on public.issues (book_id, status);
create index on public.issues (tenant_id);
create index on public.issue_notes (issue_id);
create index on public.transactions (book_id, date desc);
create index on public.transactions (property_id, date desc);
create index on public.reminders (book_id, due);
create index on public.attachments (book_id);

-- ── Helpers (security definer so policies don't recurse through RLS) ──────

create or replace function public.my_book_id() returns text
language sql stable security definer set search_path = public as $$
  select id from public.books where owner_id = auth.uid()
$$;

create or replace function public.is_my_book(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.books where id = b and owner_id = auth.uid())
$$;

-- Tenant rows linked to the signed-in user that are still current.
create or replace function public.my_tenant_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select id from public.tenants
  where user_id = auth.uid() and (move_out is null or move_out > current_date)
$$;

-- ── Row level security ────────────────────────────────────────────────────

alter table public.books enable row level security;
alter table public.properties enable row level security;
alter table public.units enable row level security;
alter table public.loans enable row level security;
alter table public.vendors enable row level security;
alter table public.tenants enable row level security;
alter table public.issues enable row level security;
alter table public.issue_notes enable row level security;
alter table public.transactions enable row level security;
alter table public.reminders enable row level security;
alter table public.letters enable row level security;
alter table public.attachments enable row level security;

-- Landlord: everything in their own books.
create policy "landlord books" on public.books for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "landlord properties" on public.properties for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord units" on public.units for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord loans" on public.loans for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord vendors" on public.vendors for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord tenants" on public.tenants for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord issues" on public.issues for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord issue notes" on public.issue_notes for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord transactions" on public.transactions for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord letters" on public.letters for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord reminders" on public.reminders for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));
create policy "landlord attachments" on public.attachments for all to authenticated
  using (public.is_my_book(book_id)) with check (public.is_my_book(book_id));

-- Tenants get no table policies at all: everything they see or do goes through portal_* functions below.

grant select, insert, update, delete on
  public.books, public.properties, public.units, public.loans, public.vendors, public.tenants, public.issues,
  public.issue_notes, public.transactions, public.reminders, public.letters, public.attachments
  to authenticated;
-- Nothing for anon.
revoke all on
  public.books, public.properties, public.units, public.loans, public.vendors, public.tenants, public.issues,
  public.issue_notes, public.transactions, public.reminders, public.letters, public.attachments
  from anon;

-- ── Tenant portal functions ───────────────────────────────────────────────

-- Link the signed-in user to tenant rows with the same (verified) email. Called after portal sign-in.
-- Only links rows nobody has claimed yet, and only for current tenancies.
create or replace function public.portal_claim() returns int
language plpgsql security definer set search_path = public, auth as $$
declare
  em text := lower(coalesce(auth.jwt() ->> 'email', ''));
  n int;
begin
  if auth.uid() is null or em = '' then return 0; end if;
  -- Only a confirmed email can claim a tenancy (magic link sign-in confirms it).
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null and lower(email) = em) then
    return 0;
  end if;
  update public.tenants
     set user_id = auth.uid()
   where user_id is null and lower(email) = em and email <> ''
     and (move_out is null or move_out > current_date);
  get diagnostics n = row_count;
  return n;
end $$;

-- What a tenant sees on their home screen. Only safe fields: no purchase price, no other tenants.
create or replace function public.portal_home()
returns table (
  tenant_id text, tenant_name text, property_name text, address text, city text, state text, zip text,
  unit_label text, single_unit boolean, rent bigint, due_day int, lease_start date, lease_end date, deposit bigint,
  landlord_name text, paid_this_month bigint, late_fee bigint
)
language sql stable security definer set search_path = public as $$
  -- Same rules as the landlord app (_lib/reports.ts rentLines): rent + late-fee payments this month,
  -- and a fee once the grace period has passed without the month's rent paid in full (unless waived).
  select t.id, t.name, p.name, p.address, p.city, p.state, p.zip,
         u.label, m.single, u.rent, t.due_day, t.lease_start, t.lease_end, t.deposit, b.business_name,
         pay.total::bigint,
         case
           when current_date > m.late_on and pay.in_time < u.rent and not (to_char(current_date, 'YYYY-MM') = any(t.fees_waived))
           then case b.late_fee_mode when 'flat' then round(b.late_fee_value) when 'percent' then round(u.rent * b.late_fee_value / 100) else 0 end
           else 0
         end::bigint
  from public.tenants t
  join public.properties p on p.id = t.property_id
  join public.units u on u.id = t.unit_id
  join public.books b on b.id = t.book_id
  cross join lateral (
    select (select count(*) = 1 from public.units x where x.property_id = p.id) as single,
           make_date(extract(year from current_date)::int, extract(month from current_date)::int, least(greatest(t.due_day, 1), 28))
             + b.grace_days as late_on
  ) m
  cross join lateral (
    select coalesce(sum(tx.amount), 0) as total,
           coalesce(sum(tx.amount) filter (where tx.category_id = 'rent' and tx.date <= m.late_on), 0) as in_time
    from public.transactions tx
    where tx.property_id = t.property_id and tx.kind = 'income' and tx.category_id in ('rent', 'late_fees')
      and date_trunc('month', tx.date) = date_trunc('month', current_date)
      and (tx.tenant_id is null or tx.tenant_id = t.id)
      and (tx.unit_id = t.unit_id or (tx.unit_id is null and m.single))
  ) pay
  where t.id in (select public.my_tenant_ids())
$$;

-- A tenant's own payment history (money in for their unit during their tenancy).
create or replace function public.portal_payments(p_tenant_id text)
returns table (id text, date date, category_id text, amount bigint, memo text)
language sql stable security definer set search_path = public as $$
  select tx.id, tx.date, tx.category_id, tx.amount, tx.memo
  from public.tenants t
  join public.transactions tx on tx.property_id = t.property_id
  where t.id = p_tenant_id and t.id in (select public.my_tenant_ids())
    and tx.kind = 'income'
    and tx.category_id in ('rent', 'late_fees', 'pet_fees', 'other_income', 'security_deposit')
    and (tx.tenant_id is null or tx.tenant_id = t.id)
    and (tx.unit_id = t.unit_id or (tx.unit_id is null and (select count(*) = 1 from public.units x where x.property_id = t.property_id)))
    and (t.lease_start is null or tx.date >= t.lease_start)
  order by tx.date desc
  limit 120
$$;

-- A tenant's requests and the conversation on them (internal landlord notes excluded).
create or replace function public.portal_issues(p_tenant_id text)
returns table (id text, title text, details text, kind text, status text, reported_on date, scheduled_for date, resolved_on date, notes jsonb)
language sql stable security definer set search_path = public as $$
  select i.id, i.title, i.details, i.kind, i.status, i.reported_on, i.scheduled_for, i.resolved_on,
         coalesce((
           select jsonb_agg(jsonb_build_object('at', n.at, 'author', n.author, 'text', n.text) order by n.at)
           from public.issue_notes n where n.issue_id = i.id and not n.internal
         ), '[]'::jsonb)
  from public.issues i
  where i.tenant_id = p_tenant_id and p_tenant_id in (select public.my_tenant_ids())
  order by i.reported_on desc, i.created_at desc
  limit 100
$$;

-- Tenant submits a maintenance request for their own unit. Lands as an open issue on the landlord's Today.
create or replace function public.portal_open_issue(p_tenant_id text, p_title text, p_details text, p_kind text default 'repair', p_urgent boolean default false)
returns text
language plpgsql security definer set search_path = public as $$
declare
  t public.tenants%rowtype;
  new_id text := gen_random_uuid()::text;
begin
  select * into t from public.tenants where id = p_tenant_id and id in (select public.my_tenant_ids());
  if not found then raise exception 'not your tenancy' using errcode = '42501'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'title required' using errcode = '22023'; end if;
  if p_kind not in ('repair', 'incident', 'complaint', 'other') then p_kind := 'repair'; end if;
  -- Rate limit: 10 requests per tenant per day.
  if (select count(*) from public.issues where tenant_id = t.id and opened_by = 'tenant' and created_at > now() - interval '1 day') >= 10 then
    raise exception 'too many requests today' using errcode = '54000';
  end if;
  insert into public.issues (id, book_id, property_id, unit_id, tenant_id, kind, title, details, priority, status, opened_by)
  values (new_id, t.book_id, t.property_id, t.unit_id, t.id, p_kind, left(trim(p_title), 200), left(coalesce(p_details, ''), 5000),
          case when p_urgent then 'urgent' else 'normal' end, 'open', 'tenant');
  return new_id;
end $$;

-- Tenant adds a message to one of their own issues.
create or replace function public.portal_add_note(p_issue_id text, p_text text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  i public.issues%rowtype;
begin
  select * into i from public.issues where id = p_issue_id and tenant_id in (select public.my_tenant_ids());
  if not found then raise exception 'not your issue' using errcode = '42501'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'text required' using errcode = '22023'; end if;
  insert into public.issue_notes (issue_id, book_id, author, internal, text)
  values (i.id, i.book_id, 'tenant', false, left(trim(p_text), 5000));
  update public.issues set updated_at = now() where id = i.id;
end $$;

revoke all on function public.portal_claim(), public.portal_home(), public.portal_payments(text),
  public.portal_issues(text), public.portal_open_issue(text, text, text, text, boolean), public.portal_add_note(text, text),
  public.my_book_id(), public.is_my_book(text), public.my_tenant_ids() from public, anon;
grant execute on function public.portal_claim(), public.portal_home(), public.portal_payments(text),
  public.portal_issues(text), public.portal_open_issue(text, text, text, text, boolean), public.portal_add_note(text, text),
  public.my_book_id(), public.is_my_book(text), public.my_tenant_ids() to authenticated;

-- ── Storage: private bucket for receipts and photos ───────────────────────
insert into storage.buckets (id, name, public) values ('propman', 'propman', false)
on conflict (id) do nothing;

create policy "landlord files" on storage.objects for all to authenticated
  using (bucket_id = 'propman' and public.is_my_book((storage.foldername(name))[1]))
  with check (bucket_id = 'propman' and public.is_my_book((storage.foldername(name))[1]));

-- ── Housekeeping ──────────────────────────────────────────────────────────
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger issues_touch before update on public.issues for each row execute function public.touch_updated_at();
create trigger transactions_touch before update on public.transactions for each row execute function public.touch_updated_at();

-- ── Partners ──────────────────────────────────────────────────────────────
-- Sharing a company with a partner: see partners.sql (run after this file).
