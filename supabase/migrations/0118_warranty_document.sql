-- Εγγυήσεις: συνδεδεμένο έγγραφο (το πιστοποιητικό εγγύησης) και ημερομηνία καταχώρισης.
alter table warranties add column if not exists document_id uuid references documents(id) on delete set null;
alter table warranties add column if not exists created_at timestamptz not null default now();
