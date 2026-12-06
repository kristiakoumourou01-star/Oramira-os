'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { requireProfile, requirePermission } from '@/lib/auth';
import { INTERNAL_ROLES } from '@/lib/permissions';
import { notifyUser } from '@/lib/notifications';
import { computePayroll, resolveGross, type EmployeePayroll, type PayrollExtras } from '@/lib/payroll';
import { loadPayslipData } from '@/lib/payslip-data';
import { renderPayslipPdf } from '@/lib/payslip-pdf';

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const num = (v: unknown, max = 1e7) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : 0; };
const str = (v: unknown, n = 120) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const paths = () => { revalidatePath('/hr'); revalidatePath('/account'); };

function cleanPayroll(d: EmployeePayroll): EmployeePayroll {
  return {
    employeeNo: str(d.employeeNo, 40), idCard: str(d.idCard, 40), siNo: str(d.siNo, 40), taxId: str(d.taxId, 40), address: str(d.address, 300), iban: str(d.iban, 40),
    weeklyHours: num(d.weeklyHours, 80), providentEmployeePct: num(d.providentEmployeePct, 30), providentEmployerPct: num(d.providentEmployerPct, 30),
    medicalEmployee: num(d.medicalEmployee, 5000), medicalEmployer: num(d.medicalEmployer, 5000), allowances: num(d.allowances, 20000), hasThirteenth: !!d.hasThirteenth,
  };
}

/** Στοιχεία μισθοδοσίας υπαλλήλου: μισθός, ταυτότητα / ΚΑ / ΑΦΤ, Ταμείο Προνοίας, ιατρικό, επιδόματα, 13ος. */
export async function savePayrollDetails(profileId: string, p: { agreedSalary: number; salaryBasis: 'gross' | 'net'; employmentStart?: string | null; data: EmployeePayroll }): Promise<R> {
  await requirePermission('hr', 'edit');
  if (!UUID.test(profileId)) return { ok: false, error: 'Άκυρος υπάλληλος.' };
  const db = (await createSupabaseServerClient()) as any;
  const { error: e1 } = await db.from('profiles').update({
    agreed_salary: num(p.agreedSalary) || null, salary_basis: p.salaryBasis === 'net' ? 'net' : 'gross',
    ...(p.employmentStart !== undefined ? { employment_start_date: p.employmentStart || null } : {}),
  }).eq('id', profileId);
  if (e1) return { ok: false, error: e1.message };
  const { error } = await db.from('employee_payroll').upsert({ profile_id: profileId, data: cleanPayroll(p.data ?? {}), updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: /does not exist|schema cache/i.test(error.message) ? 'Λείπει ενημέρωση της βάσης (0120).' : error.message };
  paths();
  return { ok: true };
}

/** Στοιχεία εταιρείας για τα εκκαθαριστικά (Αρ. Μητρώου Εργοδότη ΚΑ, ΑΦΤ). */
export async function saveCompanyPayroll(p: { siRegNo: string; taxId: string }): Promise<R> {
  await requirePermission('hr', 'edit');
  const svc = createSupabaseServiceRoleClient() as any;
  const { data } = await svc.from('org_settings').select('data').eq('id', 'org').maybeSingle();
  const next = { ...(data?.data ?? {}), payroll: { siRegNo: str(p.siRegNo, 40), taxId: str(p.taxId, 40) } };
  const { error } = await svc.from('org_settings').upsert({ id: 'org', data: next });
  if (error) return { ok: false, error: error.message };
  paths();
  return { ok: true };
}

export interface RunExtra { bonus?: number; commission?: number; advances?: number; otherDeductions?: number; thirteenthSalary?: number }

/**
 * Δημιουργία μισθοδοσίας μήνα: ένα πρόχειρο εκκαθαριστικό για κάθε ενεργό
 * υπάλληλο με μισθό. Όσα πρόχειρα υπάρχουν ήδη για τον μήνα ξαναϋπολογίζονται·
 * τα εγκεκριμένα δεν αγγίζονται.
 */
export async function generatePayrollRun(p: { period: string; paymentDate?: string | null; profileIds?: string[]; extras?: Record<string, RunExtra> }): Promise<R<{ created: number; skipped: number; noSalary: string[] }>> {
  const me = await requirePermission('hr', 'edit');
  if (!PERIOD.test(p.period)) return { ok: false, error: 'Διαλέξτε μήνα.' };
  const db = (await createSupabaseServerClient()) as any;
  let q = db.from('profiles').select('id, full_name, agreed_salary, salary_basis').in('role', INTERNAL_ROLES).eq('is_active', true);
  if (p.profileIds?.length) q = q.in('id', p.profileIds.filter((i) => UUID.test(i)));
  const { data: emps, error } = await q;
  if (error) return { ok: false, error: error.message };
  const ids = ((emps ?? []) as any[]).map((e) => e.id);
  if (!ids.length) return { ok: true, created: 0, skipped: 0, noSalary: [] };
  const [{ data: pays }, { data: existing }] = await Promise.all([
    db.from('employee_payroll').select('profile_id, data').in('profile_id', ids),
    db.from('payslips').select('id, profile_id, status').eq('period', p.period).in('profile_id', ids),
  ]);
  const payOf = new Map(((pays ?? []) as any[]).map((r) => [r.profile_id, (r.data ?? {}) as EmployeePayroll]));
  const locked = new Set(((existing ?? []) as any[]).filter((r) => r.status !== 'draft').map((r) => r.profile_id));
  const drafts = ((existing ?? []) as any[]).filter((r) => r.status === 'draft').map((r) => r.id);
  const noSalary: string[] = [];
  const rows: any[] = [];
  for (const e of (emps ?? []) as any[]) {
    if (locked.has(e.id)) continue;
    const salary = Number(e.agreed_salary ?? 0);
    if (!(salary > 0)) { noSalary.push(e.full_name ?? '—'); continue; }
    const d = payOf.get(e.id) ?? {};
    const x = p.extras?.[e.id] ?? {};
    const extras: PayrollExtras = {
      providentEmployeePct: d.providentEmployeePct, providentEmployerPct: d.providentEmployerPct, medicalEmployee: d.medicalEmployee, medicalEmployer: d.medicalEmployer,
      allowances: d.allowances, hasThirteenth: d.hasThirteenth,
      bonus: num(x.bonus), commission: num(x.commission), advances: num(x.advances), otherDeductions: num(x.otherDeductions), thirteenthSalary: num(x.thirteenthSalary),
    };
    const gross = resolveGross(salary, e.salary_basis === 'net' ? 'net' : 'gross', extras);
    const b = computePayroll(gross, extras);
    rows.push({
      profile_id: e.id, period: p.period, payment_date: p.paymentDate || null, currency: 'EUR', status: 'draft', generated_by: me.id,
      gross_amount: b.grossPay, net_amount: b.netPayable, employer_cost: b.employerCost, total_deductions: b.totalDeductions,
      bonus: b.bonus, commission: b.commission, advances: b.advances, breakdown: b,
    });
  }
  if (drafts.length) await db.from('payslips').delete().in('id', drafts).eq('status', 'draft');
  if (rows.length) {
    const { error: e2 } = await db.from('payslips').insert(rows);
    if (e2) return { ok: false, error: e2.message };
  }
  paths();
  return { ok: true, created: rows.length, skipped: locked.size, noSalary };
}

async function pdfFor(id: string): Promise<string | null> {
  const d = await loadPayslipData(id);
  if (!d) return null;
  try {
    const bytes = await renderPayslipPdf(d);
    const path = `payslips/${d.period}/${id}.pdf`;
    const svc = createSupabaseServiceRoleClient();
    const { error } = await svc.storage.from('hr-documents').upload(path, Buffer.from(bytes), { contentType: 'application/pdf', upsert: true });
    return error ? null : path;
  } catch (e) { console.error('payslip pdf', e); return null; }
}

/** Δεύτερη δικλείδα: έγκριση εκκαθαριστικών (ενός ή όλου του μήνα). Μετά τα βλέπει ο υπάλληλος. */
export async function approvePayslips(p: { ids?: string[]; period?: string }): Promise<R<{ approved: number }>> {
  const me = await requirePermission('hr', 'edit');
  const db = (await createSupabaseServerClient()) as any;
  let q = db.from('payslips').select('id, profile_id, period').eq('status', 'draft');
  if (p.ids?.length) q = q.in('id', p.ids.filter((i) => UUID.test(i)));
  else if (p.period && PERIOD.test(p.period)) q = q.eq('period', p.period);
  else return { ok: false, error: 'Τίποτα για έγκριση.' };
  const { data: slips, error } = await q;
  if (error) return { ok: false, error: error.message };
  let n = 0;
  for (const s of (slips ?? []) as any[]) {
    const { error: e2 } = await db.from('payslips').update({ status: 'approved', approved_by: me.id, approved_at: new Date().toISOString() }).eq('id', s.id).eq('status', 'draft');
    if (e2) continue;
    n += 1;
    const path = await pdfFor(s.id);
    if (path) await db.from('payslips').update({ pdf_path: path }).eq('id', s.id);
    await notifyUser({ userId: s.profile_id, title: 'Νέο εκκαθαριστικό', body: `Το εκκαθαριστικό σας για ${s.period.slice(5, 7)}/${s.period.slice(0, 4)} είναι διαθέσιμο.`, link: '/account?tab=payslips', event: 'payslip_ready' }).catch(() => {});
  }
  paths();
  return { ok: true, approved: n };
}

/** Σήμανση ως πληρωμένα (εγκεκριμένα εκκαθαριστικά του μήνα). */
export async function markPayrollPaid(period: string): Promise<R<{ paid: number }>> {
  await requirePermission('hr', 'edit');
  if (!PERIOD.test(period)) return { ok: false, error: 'Άκυρος μήνας.' };
  const db = (await createSupabaseServerClient()) as any;
  const { data, error } = await db.from('payslips').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('period', period).eq('status', 'approved').select('id');
  if (error) return { ok: false, error: error.message };
  paths();
  return { ok: true, paid: (data ?? []).length };
}

/** Διαγραφή πρόχειρου εκκαθαριστικού (τα εγκεκριμένα δεν διαγράφονται). */
export async function deleteDraftPayslip(id: string): Promise<R> {
  await requirePermission('hr', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άκυρο.' };
  const db = (await createSupabaseServerClient()) as any;
  const { error } = await db.from('payslips').delete().eq('id', id).eq('status', 'draft');
  if (error) return { ok: false, error: error.message };
  paths();
  return { ok: true };
}

/** Επαναφορά εγκεκριμένου σε πρόχειρο (για διόρθωση) — ο υπάλληλος δεν το βλέπει μέχρι νέα έγκριση. */
export async function reopenPayslip(id: string): Promise<R> {
  await requirePermission('hr', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άκυρο.' };
  const db = (await createSupabaseServerClient()) as any;
  const { error } = await db.from('payslips').update({ status: 'draft', approved_by: null, approved_at: null, paid_at: null }).eq('id', id).eq('status', 'approved');
  if (error) return { ok: false, error: error.message };
  paths();
  return { ok: true };
}

/** Σύνδεσμος λήψης PDF (ο υπάλληλος για τα δικά του εγκεκριμένα, το HR για όλα). Φτιάχνει το PDF αν λείπει. */
export async function payslipPdfUrl(id: string): Promise<string | null> {
  await requireProfile();
  if (!UUID.test(id)) return null;
  const db = (await createSupabaseServerClient()) as any;
  const { data: slip } = await db.from('payslips').select('id, pdf_path, status').eq('id', id).maybeSingle();
  if (!slip) return null; // RLS: όχι δικό σας / όχι εγκεκριμένο
  let path: string | null = slip.status === 'draft' ? null : slip.pdf_path;
  if (!path) {
    path = await pdfFor(id);
    if (path && slip.status !== 'draft') await createSupabaseServiceRoleClient().from('payslips').update({ pdf_path: path } as any).eq('id', id);
  }
  if (!path) return null;
  const { data } = await createSupabaseServiceRoleClient().storage.from('hr-documents').createSignedUrl(path, 120, { download: true });
  return data?.signedUrl ?? null;
}
