-- PropMan — "managed by a company" on properties. Run once in the SQL editor (after bookkeeping.sql).
-- Adds one column; no existing rows are changed (every property starts as run by the landlord). Safe to run again.

alter table public.properties add column if not exists managed_by text not null default '';
notify pgrst, 'reload schema';
