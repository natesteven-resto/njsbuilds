-- Money: personal finance manager (single owner).
--
-- Security model: every table has row level security ON and NO policies, and
-- the API roles are revoked. Nothing in these tables can be read or written
-- with the public (anon) key or by any signed-in user. Only the server, using
-- the service role key after it has verified the owner's session, touches them.

create extension if not exists pgcrypto;

-- A bank connection ("item" in aggregator terms). The access token is stored
-- encrypted by the app (AES-256-GCM); the database never sees it in the clear.
create table if not exists money_items (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'plaid',
  provider_item_id text not null unique,
  access_token_enc text not null,
  institution_id text,
  institution_name text not null default 'Bank',
  sync_cursor text,
  status text not null default 'ok' check (status in ('ok', 'login_required', 'error')),
  error_code text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists money_accounts (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references money_items(id) on delete cascade,
  provider_account_id text unique,
  institution text not null default '',
  name text not null,
  mask text,
  type text not null check (type in ('depository', 'credit', 'loan', 'investment', 'other')),
  subtype text,
  balance numeric(14,2) not null default 0,
  available numeric(14,2),
  credit_limit numeric(14,2),
  apr numeric(6,3),
  apr_source text check (apr_source in ('bank', 'manual')),
  min_payment numeric(14,2),
  statement_balance numeric(14,2),
  due_date date,
  promo_apr numeric(6,3),
  promo_ends date,
  is_manual boolean not null default false,
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);

-- amount: positive = money out, negative = money in.
create table if not exists money_transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references money_accounts(id) on delete cascade,
  provider_txn_id text unique,
  date date not null,
  amount numeric(14,2) not null,
  name text not null,
  merchant text not null,
  merchant_key text not null,
  category text not null default 'other',
  category_source text not null default 'auto' check (category_source in ('auto', 'rule', 'user', 'ai')),
  pending boolean not null default false,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists money_transactions_date_idx on money_transactions (date desc);
create index if not exists money_transactions_merchant_idx on money_transactions (merchant_key);

-- What the owner has said about a merchant. One row per merchant.
create table if not exists money_rules (
  merchant_key text primary key,
  category text,
  verdict text check (verdict in ('keep', 'cut', 'cancelled')),
  label text,
  quiet boolean not null default false,
  updated_at timestamptz not null default now()
);

-- "What's this?" questions.
create table if not exists money_reviews (
  id uuid primary key default gen_random_uuid(),
  txn_id uuid not null unique references money_transactions(id) on delete cascade,
  reason text not null,
  question text not null,
  detail text not null default '',
  status text not null default 'open' check (status in ('open', 'answered', 'dismissed')),
  answer text,
  created_at timestamptz not null default now(),
  answered_at timestamptz
);

-- Single-row settings.
create table if not exists money_profile (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists money_audits (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('weekly', 'manual')),
  period_start date not null,
  period_end date not null,
  status text not null check (status in ('ok', 'failed')),
  model text,
  facts jsonb,
  report jsonb,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists money_audits_created_idx on money_audits (created_at desc);

-- One row per day: totals for the trend lines.
create table if not exists money_history (
  date date primary key,
  debt numeric(14,2) not null,
  cash numeric(14,2) not null,
  invested numeric(14,2) not null
);

-- Outbox for email now and phone push later.
create table if not exists money_notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  title text not null,
  body text not null default '',
  href text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  emailed_at timestamptz,
  pushed_at timestamptz
);

-- Phones registered for push (used once the iPhone app exists).
create table if not exists money_devices (
  id uuid primary key default gen_random_uuid(),
  push_token text not null unique,
  platform text not null default 'ios',
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array[
    'money_items', 'money_accounts', 'money_transactions', 'money_rules', 'money_reviews',
    'money_profile', 'money_audits', 'money_history', 'money_notifications', 'money_devices'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
