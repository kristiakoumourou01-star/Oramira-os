-- Προμήθειες → μισθοδοσία: κάθε προμήθεια δένεται με το εκκαθαριστικό του μήνα
-- στο οποίο πληρώνεται (και γίνεται «paid» με την έγκριση).
alter table commissions add column if not exists payslip_id uuid references payslips(id) on delete set null;
create index if not exists idx_commissions_payslip on commissions (payslip_id);
create index if not exists idx_commissions_reservation on commissions (reservation_id);
