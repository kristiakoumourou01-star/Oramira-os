'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient, createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { requireProfile, requirePermission } from '@/lib/auth';
import { INTERNAL_ROLES } from '@/lib/permissions';
import { isPayrollEmployee } from '@/lib/staff-shared';
import { notifyUser } from '@/lib/notifications';
import { computePayroll, resolveGross, benefitsFrom, annualTaxReliefs, mergeRules, prorateBasic, SLIP_INPUT_KEYS, workingDays, type PayrollRules, type EmployeePayroll, type PayrollExtras, type SlipInputs } from '@/lib/payroll';
import { loadPayslipData, loadPayrollRules } from '@/lib/payslip-data';
import { renderPayslipPdf } from '@/lib/payslip-pdf';
import { commissionsForMonth } from '@/lib/commissions';
import { ensureStatutoryLeave } from '@/lib/leave-defaults';
import { nicosiaToday } from '@/lib/nicosia-time-shared';

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const num = (v: unknown, max = 1e7) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : 0; };
const str = (v: unknown, n = 120) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const paths = () => { revalidatePath('/hr'); revalidatePath('/account'); };

/**
 * Who may change an employee's pay: nobody their own (except the account owner),
 * and only the owner (admin) an admin's. Returns a Greek error or null.
 */
async function payTargetError(db: any, me: { id: string; role: string }, profileId: string): Promise<string | null> {
  if (me.role === 'admin') return null;
  if (profileId === me.id) return 'Δεν μπορείτε να αλλάξετε τη δική σας μισθοδοσία.';
  const { data: t } = await db.from('profiles').select('role').eq('id', profileId).maybeSingle();
  if (t?.role === 'admin') return 'Μόνο ο κάτοχος του λογαριασμού αλλάζει τη μισθοδοσία του.';
  return null;
}

function cleanPayroll(d: EmployeePayroll): EmployeePayroll {
  return {
    employeeNo: str(d.employeeNo, 40), idCard: str(d.idCard, 40), siNo: str(d.siNo, 40), taxId: str(d.taxId, 40), address: str(d.address, 300), iban: str(d.iban, 40),
    weeklyHours: num(d.weeklyHours, 80), providentEmployeePct: num(d.providentEmployeePct, 30), providentEmployerPct: num(d.providentEmployerPct, 30),
    medicalEmployee: num(d.medicalEmployee, 5000), medicalEmployer: num(d.medicalEmployer, 5000), allowances: num(d.allowances, 20000), hasThirteenth: !!d.hasThirteenth,
    workDays: Number(d.workDays) === 6 ? 6 : 5, fuelAllowance: num(d.fuelAllowance, 20000), companyCar: !!d.companyCar, carBik: num(d.carBik, 20000), bonusEligible: !!d.bonusEligible,
    children: Math.min(20, Math.floor(num(d.children, 20))), childIncomeEligible: d.childIncomeEligible !== false, housingRelief: num(d.housingRelief, 100000), greenRelief: num(d.greenRelief, 100000), lifeInsurance: num(d.lifeInsurance, 100000),
    generalAccident: num(d.generalAccident, 5000), location: str(d.location, 80), region: str(d.region, 80), localLos: str(d.localLos, 80), employeeType: str(d.employeeType, 80), excluded: !!d.excluded,
  };
}

/** Στοιχεία μισθοδοσίας υπαλλήλου: μισθός, ταυτότητα / ΚΑ / ΑΦΤ, Ταμείο Προνοίας, ιατρικό, επιδόματα, 13ος. */
export async function savePayrollDetails(profileId: string, p: { agreedSalary: number; salaryBasis: 'gross' | 'net'; employmentStart?: string | null; data: EmployeePayroll; effectiveFrom?: string | null; note?: string }): Promise<R> {
  const me = await requirePermission('hr', 'edit');
  if (!UUID.test(profileId)) return { ok: false, error: 'Άκυρος υπάλληλος.' };
  const db = (await createSupabaseServerClient()) as any;
  const denied = await payTargetError(db, me, profileId);
  if (denied) return { ok: false, error: denied };
  // Αλλαγή μισθού → καταγραφή στο ιστορικό (αύξηση / μείωση με ημερομηνία ισχύος).
  const { data: cur } = await db.from('profiles').select('agreed_salary, salary_basis, employment_start_date').eq('id', profileId).maybeSingle();
  const newSalary = num(p.agreedSalary), newBasis = p.salaryBasis === 'net' ? 'net' : 'gross';
  if (newSalary > 0 && (Number(cur?.agreed_salary ?? 0) !== newSalary || (cur?.salary_basis ?? 'gross') !== newBasis)) {
    const eff = /^\d{4}-\d{2}-\d{2}$/.test(p.effectiveFrom ?? '') ? p.effectiveFrom : (!cur?.agreed_salary ? (p.employmentStart || cur?.employment_start_date || null) : null);
    await db.from('salary_history').insert({ profile_id: profileId, salary: newSalary, basis: newBasis, effective_from: eff ?? nicosiaToday(), note: str(p.note, 200) || (cur?.agreed_salary ? (newSalary > Number(cur.agreed_salary) ? 'Αύξηση' : 'Αλλαγή μισθού') : 'Αρχικός μισθός'), changed_by: me.id });
  }
  const { error: e1 } = await db.from('profiles').update({
    agreed_salary: num(p.agreedSalary) || null, salary_basis: p.salaryBasis === 'net' ? 'net' : 'gross',
    ...(p.employmentStart !== undefined ? { employment_start_date: p.employmentStart || null } : {}),
  }).eq('id', profileId);
  if (e1) return { ok: false, error: e1.message };
  const clean = cleanPayroll(p.data ?? {});
  const { error } = await db.from('employee_payroll').upsert({ profile_id: profileId, data: clean, updated_at: new Date().toISOString() });
  // Η καρτέλα του υπαλλήλου ακολουθεί: πενθήμερο/εξαήμερο και παροχές (αυτοκίνητο, καύσιμα, τηλέφωνο, ιατρικό, bonus).
  const { data: bp } = await db.from('profiles').select('benefits').eq('id', profileId).maybeSingle();
  await db.from('profiles').update({ work_schedule: clean.workDays === 6 ? '6_day' : '5_day', benefits: { ...(bp?.benefits ?? {}), ...benefitsFrom(clean) } }).eq('id', profileId);
  await ensureStatutoryLeave(profileId, clean.workDays === 6 ? 6 : 5, p.employmentStart ?? cur?.employment_start_date ?? null);
  if (error) return { ok: false, error: /does not exist|schema cache/i.test(error.message) ? 'Λείπει ενημέρωση της βάσης (0120).' : error.message };
  paths();
  return { ok: true };
}

/** Στοιχεία εταιρείας για τα εκκαθαριστικά (Αρ. Μητρώου Εργοδότη ΚΑ, ΑΦΤ). */
export async function saveCompanyPayroll(p: { siRegNo: string; taxId: string; addressEn?: string; fax?: string }): Promise<R> {
  await requirePermission('hr', 'edit');
  const svc = createSupabaseServiceRoleClient() as any;
  const { data } = await svc.from('org_settings').select('data').eq('id', 'org').maybeSingle();
  const next = { ...(data?.data ?? {}), payroll: { siRegNo: str(p.siRegNo, 40), taxId: str(p.taxId, 40), addressEn: str(p.addressEn, 300), fax: str(p.fax, 40) } };
  const { error } = await svc.from('org_settings').upsert({ id: 'org', data: next });
  if (error) return { ok: false, error: error.message };
  paths();
  return { ok: true };
}


const monthEnd = (period: string) => { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

function cleanInputs(i: SlipInputs | undefined): SlipInputs {
  const out: SlipInputs = {};
  for (const k of SLIP_INPUT_KEYS) { const v = num((i as any)?.[k]); if (v) (out as any)[k] = v; }
  // Η προμήθεια: κενό = αυτόματα από τις πωλήσεις, αριθμός (και 0) = χειροκίνητα.
  const cm = (i as any)?.commission; if (cm === 0 || cm === '0') out.commission = 0;
  const t = (i as any)?.taxOverride; if (t !== null && t !== undefined && t !== '' && Number.isFinite(Number(t))) out.taxOverride = num(t);
  const bo = (i as any)?.basicOverride; if (bo !== null && bo !== undefined && bo !== '' && Number.isFinite(Number(bo)) && Number(bo) > 0) out.basicOverride = num(bo);
  const tx: Record<string, number> = {};
  for (const [k, v] of Object.entries(i?.tx ?? {})) { const x = num(v, 10000); if (x || ['workHours', 'workDays'].includes(k)) tx[k] = x; }
  if (Object.keys(tx).length) out.tx = tx;
  return out;
}

/** Ένας μισθός από το ιστορικό (ή ο τρέχων) με ημερομηνία ισχύος. */
interface RateRow { from: string; salary: number; basis: string | null }
interface Employment { start?: string | null; end?: string | null; days: 5 | 6 }

/** Οι μισθοί που αφορούν τον μήνα: ο τελευταίος πριν την αρχή του + όσοι αλλάζουν μέσα του. */
function ratesForMonth(hist: { salary: number; basis: string; effective_from: string }[], period: string, fallback: { salary: number; basis: string | null }): RateRow[] {
  const mStart = `${period}-01`;
  const sorted = [...hist].filter((h) => Number(h.salary) > 0 && String(h.effective_from) <= monthEnd(period)).sort((a, b) => String(a.effective_from).localeCompare(String(b.effective_from)));
  const before = sorted.filter((h) => h.effective_from <= mStart).pop();
  const inside = sorted.filter((h) => h.effective_from > mStart);
  const out: RateRow[] = [];
  if (before) out.push({ from: before.effective_from, salary: Number(before.salary), basis: before.basis });
  // Αλλαγές την ίδια μέρα: ισχύει η τελευταία καταχώριση.
  for (const h of inside) { if (out.length && out[out.length - 1].from === h.effective_from) out.pop(); out.push({ from: h.effective_from, salary: Number(h.salary), basis: h.basis }); }
  if (!out.length && fallback.salary > 0) out.push({ from: '1900-01-01', salary: fallback.salary, basis: fallback.basis });
  return out;
}

/**
 * Υπολογισμός ενός εκκαθαριστικού από τα στοιχεία του υπαλλήλου + τα χειροκίνητα ποσά του μήνα.
 * Ο βασικός μπαίνει με αναλογία εργάσιμων όταν ο υπάλληλος προσλήφθηκε / έφυγε μέσα στον μήνα
 * ή άλλαξε ο μισθός του. null = δεν δούλεψε καθόλου τον μήνα (δεν βγαίνει εκκαθαριστικό).
 */
function buildSlip(rates: RateRow[], d: EmployeePayroll, inputs: SlipInputs, period: string, autoCommission: number, rules: PayrollRules, emp: Employment) {
  const extras: PayrollExtras = {
    providentEmployeePct: d.providentEmployeePct, providentEmployerPct: d.providentEmployerPct, medicalEmployee: d.medicalEmployee, medicalEmployer: d.medicalEmployer,
    allowances: d.allowances, hasThirteenth: d.hasThirteenth, generalAccident: d.generalAccident, fuelAllowance: d.fuelAllowance,
    bikCar: d.companyCar ? d.carBik : undefined,
    ...inputs,
    // Προμήθειες του μήνα από τις πωλήσεις — εκτός αν γράψατε ποσό χειροκίνητα.
    commission: inputs.commission != null ? inputs.commission : autoCommission,
    annualReliefs: annualTaxReliefs(d, rules),
  };
  const grossRates = rates.map((r) => ({ from: r.from, gross: resolveGross(r.salary, r.basis === 'net' ? 'net' : 'gross', extras, rules) }));
  const pr = prorateBasic(period, emp.days, grossRates, emp.start, emp.end);
  if (!pr) return null;
  // Πλήρης μηνιαίος μισθός (ο τελευταίος του μήνα) — για το ωρομίσθιο των υπερωριών.
  const fullGross = inputs.basicOverride ?? (pr.parts[pr.parts.length - 1]?.gross ?? pr.gross);
  const gross0 = inputs.basicOverride ?? pr.gross;
  const prorated = inputs.basicOverride == null && pr.prorated;
  // Υπερωρίες: ώρες × ωρομίσθιο × συντελεστής (Ρυθμίσεις).
  const weeklyH = Number(d.weeklyHours) || rules.weeklyHours;
  const ovt = Number(inputs.tx?.ovtHrs ?? 0);
  if (ovt > 0) extras.overtimePay = Math.round(ovt * (fullGross * 12 / 52 / weeklyH) * rules.overtimeMultiplier * 100) / 100;
  const b = computePayroll(gross0, extras, rules) as any;
  const weekly = Number(d.weeklyHours) || rules.weeklyHours;
  const days = prorated ? pr.worked : workingDays(period, emp.days);
  b.tx = { justHrs: 0, unjustHrs: 0, workHours: Math.round(days * (weekly / emp.days) * 100) / 100, jAbsDays: 0, unjusDays: 0, workDays: days, ovtHrs: 0, anHolHrs: 0, ...(inputs.tx ?? {}) };
  b.inputs = inputs;
  b.commissionAuto = Math.round(autoCommission * 100) / 100;
  // Αναλογία βασικού (εμφανίζεται στο εκκαθαριστικό): εργάσιμες που δούλεψε / εργάσιμες του μήνα.
  b.proration = prorated ? { worked: pr.worked, total: pr.total, parts: pr.parts } : null;
  return b;
}

const scheduleDays = (workSchedule: string | null | undefined, d: EmployeePayroll): 5 | 6 => (workSchedule === '6_day' ? 6 : workSchedule === '5_day' ? 5 : d.workDays === 6 ? 6 : 5);

/**
 * Το εκκαθαριστικό καλύπτει τις αυτόματες προμήθειες του μήνα: όταν η προμήθεια είναι
 * αυτόματη ή γράφτηκε χειροκίνητα ποσό > 0. Χειροκίνητο 0 = «όχι αυτόν τον μήνα» —
 * οι προμήθειες μένουν ελεύθερες και περνούν στον επόμενο μήνα.
 */
const coversCommissions = (inputs: SlipInputs | undefined) => inputs?.commission == null || Number(inputs.commission) > 0;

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
  // Ενεργοί υπάλληλοι + όσοι έφυγαν μέσα στον μήνα (τελευταίο εκκαθαριστικό με αναλογία).
  let q = db.from('profiles').select('id, full_name, agreed_salary, salary_basis, employment_type, employment_start_date, employment_end_date, work_schedule').in('role', INTERNAL_ROLES).or(`is_active.eq.true,employment_end_date.gte.${p.period}-01`);
  if (p.profileIds?.length) q = q.in('id', p.profileIds.filter((i) => UUID.test(i)));
  const { data: allEmps, error } = await q;
  if (error) return { ok: false, error: error.message };
  // Μόνο υπάλληλοι: όχι ιδιοκτήτης / εξωτερικός συνεργάτης.
  const emps = ((allEmps ?? []) as any[]).filter((e) => isPayrollEmployee(e.employment_type));
  const ids = ((emps ?? []) as any[]).map((e) => e.id);
  if (!ids.length) return { ok: true, created: 0, skipped: 0, noSalary: [] };
  const [{ data: pays }, { data: existing }, { data: hist }] = await Promise.all([
    db.from('employee_payroll').select('profile_id, data').in('profile_id', ids),
    db.from('payslips').select('id, profile_id, status, breakdown').eq('period', p.period).in('profile_id', ids),
    db.from('salary_history').select('profile_id, salary, basis, effective_from').in('profile_id', ids).lte('effective_from', monthEnd(p.period)).order('effective_from', { ascending: true }).order('created_at', { ascending: true }),
  ]);
  const histOf = new Map<string, { salary: number; basis: string; effective_from: string }[]>();
  for (const h of (hist ?? []) as any[]) histOf.set(h.profile_id, [...(histOf.get(h.profile_id) ?? []), h]);
  const payOf = new Map(((pays ?? []) as any[]).map((r) => [r.profile_id, (r.data ?? {}) as EmployeePayroll]));
  const locked = new Set(((existing ?? []) as any[]).filter((r) => r.status !== 'draft').map((r) => r.profile_id));
  const draftRows = ((existing ?? []) as any[]).filter((r) => r.status === 'draft');
  const drafts = draftRows.map((r) => r.id);
  const keptInputs = new Map(draftRows.map((r) => [r.profile_id, (r.breakdown?.inputs ?? {}) as SlipInputs]));
  const autoCom = await commissionsForMonth(db, ids, monthEnd(p.period), drafts);
  const rules = await loadPayrollRules();
  const noSalary: string[] = [];
  const rows: any[] = [];
  const mStart = `${p.period}-01`;
  for (const e of (emps ?? []) as any[]) {
    if (locked.has(e.id)) continue;
    // Πρόσληψη μετά το τέλος του μήνα / αποχώρηση πριν την αρχή του → χωρίς εκκαθαριστικό.
    if ((e.employment_start_date && e.employment_start_date > monthEnd(p.period)) || (e.employment_end_date && e.employment_end_date < mStart)) continue;
    if (payOf.get(e.id)?.excluded) continue;
    const rates = ratesForMonth(histOf.get(e.id) ?? [], p.period, { salary: Number(e.agreed_salary ?? 0), basis: e.salary_basis });
    if (!rates.length) { noSalary.push(e.full_name ?? '—'); continue; }
    const d = payOf.get(e.id) ?? {};
    if (d.excluded) continue;
    const x = p.extras?.[e.id] ?? {};
    const inputs = cleanInputs({ ...(keptInputs.get(e.id) ?? {}), ...Object.fromEntries(Object.entries(x).filter(([, v]) => Number(v))) } as SlipInputs);
    const b = buildSlip(rates, d, inputs, p.period, autoCom.get(e.id)?.total ?? 0, rules, { start: e.employment_start_date, end: e.employment_end_date, days: scheduleDays(e.work_schedule, d) });
    if (!b) continue;
    rows.push({
      profile_id: e.id, period: p.period, payment_date: p.paymentDate || null, currency: 'EUR', status: 'draft', generated_by: me.id,
      gross_amount: b.grossPay, net_amount: b.netPayable, employer_cost: b.employerCost, total_deductions: b.totalDeductions,
      bonus: b.bonus, commission: b.commission, advances: b.advances, breakdown: b,
    });
  }
  if (drafts.length) await db.from('payslips').delete().in('id', drafts).eq('status', 'draft');
  if (rows.length) {
    const { data: made, error: e2 } = await db.from('payslips').insert(rows).select('id, profile_id, breakdown');
    if (e2) return { ok: false, error: e2.message };
    // Δέσιμο των προμηθειών του μήνα με το εκκαθαριστικό — και όταν το ποσό μπήκε χειροκίνητα
    // (το χειροκίνητο ποσό τις καλύπτει, αλλιώς θα πληρώνονταν ξανά τον επόμενο μήνα).
    for (const sl of (made ?? []) as any[]) {
      const c = autoCom.get(sl.profile_id);
      if (c?.ids.length && coversCommissions(sl.breakdown?.inputs)) await db.from('commissions').update({ payslip_id: sl.id }).in('id', c.ids).eq('status', 'pending');
    }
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
  let blocked = 0;
  for (const s of (slips ?? []) as any[]) {
    // Κανείς δεν εγκρίνει το δικό του εκκαθαριστικό (εκτός από τον κάτοχο) ούτε —αν δεν είναι κάτοχος— του κατόχου.
    if (await payTargetError(db, me, s.profile_id)) { blocked += 1; continue; }
    const { error: e2 } = await db.from('payslips').update({ status: 'approved', approved_by: me.id, approved_at: new Date().toISOString() }).eq('id', s.id).eq('status', 'draft');
    if (e2) continue;
    n += 1;
    await db.from('commissions').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('payslip_id', s.id).eq('status', 'pending');
    const path = await pdfFor(s.id);
    if (path) await db.from('payslips').update({ pdf_path: path }).eq('id', s.id);
    await notifyUser({ userId: s.profile_id, title: 'Νέο εκκαθαριστικό', body: `Το εκκαθαριστικό σας για ${s.period.slice(5, 7)}/${s.period.slice(0, 4)} είναι διαθέσιμο.`, link: '/account?tab=payslips', event: 'payslip_ready' }).catch(() => {});
  }
  paths();
  if (!n && blocked) return { ok: false, error: 'Δεν μπορείτε να εγκρίνετε το δικό σας εκκαθαριστικό ή του κατόχου του λογαριασμού.' };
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
  const me = await requirePermission('hr', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άκυρο.' };
  const db = (await createSupabaseServerClient()) as any;
  const { data: own } = await db.from('payslips').select('profile_id').eq('id', id).maybeSingle();
  const denied = own ? await payTargetError(db, me, own.profile_id) : null;
  if (denied) return { ok: false, error: denied };
  const { error } = await db.from('payslips').update({ status: 'draft', approved_by: null, approved_at: null, paid_at: null }).eq('id', id).eq('status', 'approved');
  if (error) return { ok: false, error: error.message };
  await db.from('commissions').update({ status: 'pending', paid_at: null }).eq('payslip_id', id).eq('status', 'paid');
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

/** Επεξεργασία πρόχειρου εκκαθαριστικού: χειροκίνητα ποσά, ώρες / μέρες, ημερομηνία πληρωμής. */
export async function updatePayslip(id: string, p: { inputs: SlipInputs; paymentDate?: string | null }): Promise<R> {
  const me = await requirePermission('hr', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άκυρο.' };
  const db = (await createSupabaseServerClient()) as any;
  const { data: slip } = await db.from('payslips').select('id, profile_id, period, status').eq('id', id).maybeSingle();
  if (!slip) return { ok: false, error: 'Δεν βρέθηκε.' };
  if (slip.status !== 'draft') return { ok: false, error: 'Μόνο πρόχειρα αλλάζουν — κάντε πρώτα «Επαναφορά σε πρόχειρο».' };
  const denied = await payTargetError(db, me, slip.profile_id);
  if (denied) return { ok: false, error: denied };
  const [{ data: emp }, { data: pay }, { data: h }] = await Promise.all([
    db.from('profiles').select('agreed_salary, salary_basis, employment_start_date, employment_end_date, work_schedule').eq('id', slip.profile_id).maybeSingle(),
    db.from('employee_payroll').select('data').eq('profile_id', slip.profile_id).maybeSingle(),
    db.from('salary_history').select('salary, basis, effective_from').eq('profile_id', slip.profile_id).lte('effective_from', monthEnd(slip.period)).order('effective_from', { ascending: true }).order('created_at', { ascending: true }),
  ]);
  const inputs = cleanInputs(p.inputs);
  const auto = (await commissionsForMonth(db, [slip.profile_id], monthEnd(slip.period), [id])).get(slip.profile_id) ?? { ids: [], total: 0 };
  const d = (pay?.data ?? {}) as EmployeePayroll;
  const rates = ratesForMonth((h ?? []) as any[], slip.period, { salary: Number(emp?.agreed_salary ?? 0), basis: emp?.salary_basis ?? 'gross' });
  const b = buildSlip(rates, d, inputs, slip.period, auto.total, await loadPayrollRules(), { start: emp?.employment_start_date, end: emp?.employment_end_date, days: scheduleDays(emp?.work_schedule, d) });
  if (!b) return { ok: false, error: 'Ο υπάλληλος δεν εργάστηκε αυτόν τον μήνα (ημ. πρόσληψης / αποχώρησης) — διαγράψτε το πρόχειρο.' };
  await db.from('commissions').update({ payslip_id: null }).eq('payslip_id', id).eq('status', 'pending');
  if (coversCommissions(inputs) && auto.ids.length) await db.from('commissions').update({ payslip_id: id }).in('id', auto.ids).eq('status', 'pending');
  const { error } = await db.from('payslips').update({
    breakdown: b, gross_amount: b.grossPay, net_amount: b.netPayable, employer_cost: b.employerCost, total_deductions: b.totalDeductions,
    bonus: b.bonus, commission: b.commission, advances: b.advances, ...(p.paymentDate !== undefined ? { payment_date: p.paymentDate || null } : {}),
  }).eq('id', id).eq('status', 'draft');
  if (error) return { ok: false, error: error.message };
  paths();
  return { ok: true };
}

/** Παροχές υπαλλήλου (ιατρική ασφάλεια, αυτοκίνητο κ.λπ.). */
export async function saveEmployeeBenefits(profileId: string, benefits: Record<string, boolean>): Promise<R> {
  const me = await requirePermission('hr', 'edit');
  if (!UUID.test(profileId)) return { ok: false, error: 'Άκυρος υπάλληλος.' };
  const clean = Object.fromEntries(Object.entries(benefits ?? {}).filter(([k]) => /^[a-z_]{2,40}$/.test(k)).map(([k, v]) => [k, !!v]));
  const db = (await createSupabaseServerClient()) as any;
  const denied = await payTargetError(db, me, profileId);
  if (denied) return { ok: false, error: denied };
  const { error } = await db.from('profiles').update({ benefits: clean }).eq('id', profileId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/hr/employees/${profileId}`);
  return { ok: true };
}

/** Ρυθμίσεις → Μισθοδοσία & νομοθεσία. */
export async function savePayrollRules(rules: unknown): Promise<R> {
  await requirePermission('hr', 'edit');
  const clean = mergeRules(rules);
  const svc = createSupabaseServiceRoleClient() as any;
  const { data } = await svc.from('org_settings').select('data').eq('id', 'org').maybeSingle();
  const { error } = await svc.from('org_settings').upsert({ id: 'org', data: { ...(data?.data ?? {}), payrollRules: clean } });
  if (error) return { ok: false, error: error.message };
  revalidatePath('/settings'); paths();
  return { ok: true };
}
