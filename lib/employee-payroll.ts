import 'server-only';
import { INTERNAL_ROLES, ROLE_LABEL } from '@/lib/permissions';
import { isPayrollEmployee } from '@/lib/staff-shared';
import type { PayrollEmployee, PayrollSlip } from '@/components/hr/PayrollHub';

/**
 * Υπάλληλοι της μισθοδοσίας (ενεργά μέλη ομάδας που ΔΕΝ είναι ιδιοκτήτης /
 * εξωτερικός συνεργάτης), με στοιχεία μισθοδοσίας, ιστορικό μισθού και εκκαθαριστικά.
 */
export async function loadPayrollEmployees(db: any, onlyId?: string): Promise<{ employees: PayrollEmployee[]; slips: PayrollSlip[] }> {
  let q = db.from('profiles').select('id, full_name, job_title, role, agreed_salary, salary_basis, employment_start_date, employment_type, is_active').in('role', INTERNAL_ROLES).order('full_name');
  q = onlyId ? q.eq('id', onlyId) : q.eq('is_active', true);
  const { data: profs } = await q;
  const list = ((profs ?? []) as any[]).filter((p) => onlyId || isPayrollEmployee(p.employment_type));
  const ids = list.map((p) => p.id);
  if (!ids.length) return { employees: [], slips: [] };
  const [{ data: pay }, { data: hist }, { data: slips }] = await Promise.all([
    db.from('employee_payroll').select('profile_id, data').in('profile_id', ids),
    db.from('salary_history').select('id, profile_id, salary, basis, effective_from, note, created_at').in('profile_id', ids).order('effective_from', { ascending: false }).order('created_at', { ascending: false }),
    db.from('payslips').select('id, profile_id, period, status, payment_date, breakdown').in('profile_id', ids).order('period', { ascending: false }).limit(3000),
  ]);
  const payOf = new Map(((pay ?? []) as any[]).map((r) => [r.profile_id, r.data ?? {}]));
  const name = new Map(list.map((p) => [p.id, p.full_name ?? '—']));
  return {
    employees: list.map((e) => ({
      id: e.id, name: e.full_name ?? '—', jobTitle: e.job_title ?? null, agreedSalary: e.agreed_salary != null ? Number(e.agreed_salary) : null, salaryBasis: e.salary_basis ?? null,
      employmentStart: e.employment_start_date ?? null, payroll: payOf.get(e.id) ?? {}, role: ROLE_LABEL[e.role as keyof typeof ROLE_LABEL] ?? e.role,
      history: ((hist ?? []) as any[]).filter((h) => h.profile_id === e.id).map((h) => ({ id: h.id, salary: Number(h.salary), basis: h.basis, from: h.effective_from, note: h.note ?? null })),
    })),
    slips: ((slips ?? []) as any[]).map((p) => ({ id: p.id, profileId: p.profile_id, employee: name.get(p.profile_id) ?? '—', period: p.period, status: p.status, paymentDate: p.payment_date, b: p.breakdown ?? {} })),
  };
}
