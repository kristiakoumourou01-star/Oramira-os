import 'server-only';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { getOrgSettingsRaw } from '@/lib/org-settings';
import { getBranding } from '@/lib/branding';
import { mergeRules, type EmployeePayroll, type PayrollRules } from '@/lib/payroll';
import type { PayslipData } from '@/lib/payslip-shared';

/** Κανόνες μισθοδοσίας / νομοθεσίας (Ρυθμίσεις). */
export async function loadPayrollRules(): Promise<PayrollRules> {
  const svc = createSupabaseServiceRoleClient() as any;
  const { data } = await svc.from('org_settings').select('data').eq('id', 'org').maybeSingle();
  return mergeRules(data?.data?.payrollRules);
}

/** Στοιχεία εταιρείας για τη μισθοδοσία (org_settings.data.payroll). */
export async function loadCompanyPayroll(): Promise<{ siRegNo: string; taxId: string; addressEn: string; fax: string }> {
  const svc = createSupabaseServiceRoleClient() as any;
  const { data } = await svc.from('org_settings').select('data').eq('id', 'org').maybeSingle();
  const p = (data?.data?.payroll ?? {}) as Record<string, unknown>;
  return { siRegNo: String(p.siRegNo ?? ''), taxId: String(p.taxId ?? ''), addressEn: String(p.addressEn ?? ''), fax: String(p.fax ?? '') };
}

/**
 * Όλα όσα χρειάζεται ένα εκκαθαριστικό: εταιρεία, υπάλληλος, ποσά μήνα και
 * «από αρχή έτους» (εγκεκριμένα εκκαθαριστικά του ίδιου έτους μέχρι αυτόν τον μήνα).
 * Ο έλεγχος πρόσβασης γίνεται ΠΡΙΝ (RLS στο payslips από τον καλούντα).
 */
export async function loadPayslipData(payslipId: string): Promise<PayslipData | null> {
  const svc = createSupabaseServiceRoleClient() as any;
  const { data: slip } = await svc.from('payslips')
    .select('id, profile_id, period, payment_date, status, currency, breakdown, profiles!payslips_profile_id_fkey(full_name, job_title, department, employment_start_date, agreed_salary, salary_basis)')
    .eq('id', payslipId).maybeSingle();
  if (!slip) return null;
  const year = String(slip.period).slice(0, 4);
  const [{ data: pay }, { data: prior }, settings, company, brand, { count: seq }] = await Promise.all([
    svc.from('employee_payroll').select('data').eq('profile_id', slip.profile_id).maybeSingle(),
    svc.from('payslips').select('id, period, breakdown, status').eq('profile_id', slip.profile_id).like('period', `${year}-%`).lte('period', slip.period).in('status', ['approved', 'paid']),
    getOrgSettingsRaw(),
    loadCompanyPayroll(),
    getBranding().catch(() => null),
    // Payroll Period = πόσες πληρωμές έχει πάρει ο υπάλληλος μέσα στο έτος μέχρι και αυτή (1/2026, 2/2026…).
    svc.from('payslips').select('id', { count: 'exact', head: true }).eq('profile_id', slip.profile_id).like('period', `${year}-%`).lte('period', slip.period),
  ]);
  const ytd: Record<string, number> = {};
  const txYtd: Record<string, number> = {};
  const rows = ((prior ?? []) as any[]).filter((r) => r.id !== slip.id).concat([{ breakdown: slip.breakdown }]);
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.breakdown ?? {})) if (typeof v === 'number') ytd[k] = Math.round(((ytd[k] ?? 0) + v) * 100) / 100;
    for (const [k, v] of Object.entries(r.breakdown?.tx ?? {})) if (typeof v === 'number') txYtd[k] = Math.round(((txYtd[k] ?? 0) + v) * 100) / 100;
  }
  const b = settings.business;
  const emp = (slip.profiles ?? {}) as any;
  const pd = (pay?.data ?? {}) as EmployeePayroll;
  const base = Number(slip.breakdown?.baseGross ?? 0);
  const weekly = Number(pd.weeklyHours) || 40;
  return {
    id: slip.id, period: slip.period, paymentDate: slip.payment_date, status: slip.status, currency: slip.currency ?? 'EUR',
    periodNo: Number(seq) || 1,
    company: {
      name: b.officialName || b.tradingName || 'Oramira Ltd',
      address: company.addressEn.trim() ? company.addressEn.split('\n').map((x) => x.trim()).filter(Boolean) : [b.address1, b.address2, [b.postalCode, b.city].filter(Boolean).join(' ')].filter(Boolean),
      fax: company.fax, color: (brand as any)?.colorPrimary ?? '#1F3A30',
      phone: b.landline || b.mobile || '', siRegNo: company.siRegNo, taxId: company.taxId || b.vatNo || '',
    },
    employee: {
      name: emp.full_name ?? '—', jobTitle: emp.job_title ?? '', department: emp.department ?? '', employmentDate: emp.employment_start_date ?? null,
      employeeNo: pd.employeeNo ?? '', idCard: pd.idCard ?? '', siNo: pd.siNo ?? '', taxId: pd.taxId ?? '', address: pd.address ?? '',
      weeklyHours: weekly, hourlyRate: base > 0 ? Math.round((base * 12 / 52 / weekly) * 100) / 100 : null,
      location: pd.location ?? '', region: pd.region ?? '', localLos: pd.localLos ?? '', employeeType: pd.employeeType ?? '',
    },
    proration: (slip.breakdown?.proration ?? null) as PayslipData['proration'],
    b: slip.breakdown ?? {}, ytd, tx: (slip.breakdown?.tx ?? {}) as Record<string, number>, txYtd,
  };
}
