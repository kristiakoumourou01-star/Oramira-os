-- Μισθοδοσία όπως τα κυπριακά εκκαθαριστικά: στοιχεία μισθοδοσίας ανά υπάλληλο
-- (μόνο HR και ο ίδιος τα βλέπουν), μηνιαίες μισθοδοσίες (πρόχειρη → έγκριση)
-- και ο υπάλληλος βλέπει μόνο τα εγκεκριμένα εκκαθαριστικά του.
create table if not exists employee_payroll (
  profile_id uuid primary key references profiles(id) on delete cascade,
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table employee_payroll enable row level security;
drop policy if exists employee_payroll_self_read on employee_payroll;
create policy employee_payroll_self_read on employee_payroll for select using (profile_id = auth.uid());
drop policy if exists employee_payroll_hr_all on employee_payroll;
create policy employee_payroll_hr_all on employee_payroll for all using (is_hr_manager()) with check (is_hr_manager());

alter table payslips add column if not exists generated_by uuid references profiles(id) on delete set null;
alter table payslips add column if not exists paid_at timestamptz;
create index if not exists idx_payslips_period on payslips (period);

drop policy if exists payslips_self_read on payslips;
create policy payslips_self_read on payslips for select using (profile_id = auth.uid() and status in ('approved', 'paid'));
