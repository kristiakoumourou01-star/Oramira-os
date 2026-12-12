-- Μητρώο παραβιάσεων δεδομένων (GDPR άρθρο 33 §5): κάθε περιστατικό καταγράφεται,
-- και αν υπάρχει κίνδυνος για τα πρόσωπα, ενημερώνεται ο Επίτροπος μέσα σε 72 ώρες
-- από τη στιγμή που το μάθαμε. Μόνο οι διαχειριστές το βλέπουν.
create table if not exists data_breaches (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  discovered_at timestamptz not null default now(),
  occurred_at timestamptz,
  description text,
  data_types text,
  people_affected integer,
  risk text not null default 'unknown' check (risk in ('unknown', 'none', 'risk', 'high')),
  contained_at timestamptz,
  commissioner_notified_at timestamptz,
  commissioner_ref text,
  individuals_notified_at timestamptz,
  delay_reason text,
  actions text,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_data_breaches_discovered on data_breaches (discovered_at desc);

alter table data_breaches enable row level security;
drop policy if exists data_breaches_admin_all on data_breaches;
create policy data_breaches_admin_all on data_breaches for all
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
