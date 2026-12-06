-- Ιστορικό μισθού (αυξήσεις / αλλαγές) ανά υπάλληλο — μόνο HR και ο ίδιος.
create table if not exists salary_history (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  salary numeric not null,
  basis text not null default 'gross',
  effective_from date not null default current_date,
  note text,
  changed_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_salary_history_profile on salary_history (profile_id, effective_from desc);
alter table salary_history enable row level security;
drop policy if exists salary_history_self_read on salary_history;
create policy salary_history_self_read on salary_history for select using (profile_id = auth.uid());
drop policy if exists salary_history_hr_all on salary_history;
create policy salary_history_hr_all on salary_history for all using (is_hr_manager()) with check (is_hr_manager());

-- Αρχική εγγραφή με τον τρέχοντα μισθό όσων έχουν.
insert into salary_history (profile_id, salary, basis, effective_from, note)
select p.id, p.agreed_salary, coalesce(p.salary_basis, 'gross'), coalesce(p.employment_start_date, current_date), 'Αρχικός μισθός'
from profiles p
where p.agreed_salary is not null and p.agreed_salary > 0
  and not exists (select 1 from salary_history h where h.profile_id = p.id);
