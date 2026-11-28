-- Πότε μπήκε το lead στο CRM (η σειρά follow-up μετρά από εδώ, όχι από την ώρα της φόρμας).
alter table public.leads add column if not exists entered_at timestamptz not null default now();
update public.leads set entered_at = created_at where entered_at > created_at and source is distinct from 'meta';
-- Τα leads του Facebook που πέρασαν σήμερα: η ώρα εισόδου στο CRM είναι σήμερα.
update public.leads set entered_at = '2026-11-28 17:46:00+00' where source = 'meta' and entered_at > '2026-11-28 17:40:00+00';
create index if not exists leads_entered_at_idx on public.leads (entered_at);
