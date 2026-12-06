import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { INTERNAL_ROLES, effectiveCan } from '@/lib/permissions';
import { LeaveManager } from '@/components/hr/LeaveManager';
import { PayrollHub } from '@/components/hr/PayrollHub';
import { loadCompanyPayroll } from '@/lib/payslip-data';
import { loadPayrollEmployees } from '@/lib/employee-payroll';
import { CommissionsAdmin, type CommissionRow } from '@/components/hr/CommissionsAdmin';
import { TeamPerformance } from '@/components/hr/TeamPerformance';
import { computeHrAlerts } from '@/lib/hr-intelligence';
import { buildTeamPerformance } from '@/lib/team-performance';
import { HubTabs, type HubTabDef } from '@/components/ui/HubTabs';
import { WorkspaceHeader } from '@/components/ui/WorkspaceHeader';
import { formatCurrency } from '@/lib/format';

export const dynamic = 'force-dynamic';

/**
 * Ομάδα & HR: μόνο οι υπάλληλοι (όχι ιδιοκτήτης / εξωτερικοί συνεργάτες).
 * Υπάλληλοι, Άδειες, Μισθοδοσία. Συμβάσεις, έγγραφα, παροχές και ειδοποιήσεις
 * HR είναι στο πλήρες προφίλ κάθε υπαλλήλου.
 */
export default async function HRWorkspacePage({ searchParams }: { searchParams: { tab?: string } }) {
  const me = await requirePermission('hr');
  const supabase = await createSupabaseServerClient();
  const canEditHr = effectiveCan(me.role, me.moduleAccess, 'hr', 'edit', me.permissions);
  const { employees: payrollEmps, slips } = await loadPayrollEmployees(supabase);
  const ids = new Set(payrollEmps.map((e) => e.id));
  const [{ data: allLeave }, { data: balances }, { data: commissions }, company, hrAlerts, teamScores] = await Promise.all([
    supabase.from('leave_requests').select('id, profile_id, leave_type, start_date, end_date, days, reason, status, created_at, profiles!leave_requests_profile_id_fkey(full_name)').order('start_date', { ascending: false }).limit(1000),
    supabase.from('leave_balances').select('profile_id, leave_type, year, total_days, used_days'),
    supabase.from('commissions').select('id, base_value, commission_pct, amount, status, created_at, profiles(full_name)').order('created_at', { ascending: false }).limit(50),
    loadCompanyPayroll(),
    computeHrAlerts(supabase),
    buildTeamPerformance(supabase, INTERNAL_ROLES),
  ]);
  const emps = payrollEmps.map((e) => ({ id: e.id, full_name: e.name }));
  const leave = ((allLeave ?? []) as any[]).filter((r) => ids.has(r.profile_id));
  const pendingCount = leave.filter((r) => r.status === 'pending').length;
  const commissionRows: CommissionRow[] = (commissions ?? []).map((c: any) => ({ id: c.id, employee: c.profiles?.full_name ?? null, base_value: c.base_value, commission_pct: c.commission_pct, amount: c.amount, status: c.status, created_at: c.created_at }));
  const alertsOf = (name: string) => hrAlerts.filter((a) => a.employee === name).length;
  const scores = teamScores.filter((s) => ids.has(s.agentId));

  const tabs: HubTabDef[] = [
    {
      id: 'team', label: 'Υπάλληλοι', icon: 'Users', value: payrollEmps.length, sub: 'Πλήρες προφίλ, απόδοση και βαθμολογία', content: (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-stone-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="px-4 py-3 sm:px-5"><p className="font-semibold text-charcoal">Υπάλληλοι</p><p className="text-[13px] text-charcoal-600">Όσοι έχουν οριστεί «υπάλληλος» στο Staff μπαίνουν εδώ και στη μισθοδοσία αυτόματα.</p></div>
            {payrollEmps.length === 0 ? <p className="border-t border-stone-line p-6 text-sm text-charcoal-600">Δεν υπάρχουν υπάλληλοι. Προσθέστε μέλη από το Staff.</p> : (
              <div className="overflow-x-auto border-t border-stone-line"><table className="o-table">
                <thead><tr><th>Υπάλληλος</th><th>Ρόλος</th><th className="text-right">Μισθός</th><th>Ειδοποιήσεις HR</th><th /></tr></thead>
                <tbody>{payrollEmps.map((e) => { const n = alertsOf(e.name); return (
                  <tr key={e.id}>
                    <td className="o-strong"><Link href={`/hr/employees/${e.id}`} className="hover:text-forest hover:underline" data-no-tr>{e.name}</Link>{e.jobTitle && <span className="block text-[12px] font-normal text-charcoal-600" data-no-tr>{e.jobTitle}</span>}</td>
                    <td>{e.role}</td>
                    <td className="text-right tabular-nums">{e.agreedSalary ? formatCurrency(e.agreedSalary) : '—'}</td>
                    <td>{n ? <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[12px] font-medium text-signal-danger">{n}</span> : <span className="text-[12px] text-charcoal-600">—</span>}</td>
                    <td className="text-right"><Link href={`/hr/employees/${e.id}`} className="inline-flex h-8 items-center rounded-[10px] bg-forest px-3 text-[12px] font-medium text-white hover:bg-forest/90">Πλήρες προφίλ</Link></td>
                  </tr>
                ); })}</tbody>
              </table></div>
            )}
          </div>
          <div className="panel p-6"><TeamPerformance scores={scores} /></div>
        </div>
      ),
    },
    {
      id: 'leave', label: 'Άδειες', icon: 'Plane', value: pendingCount, sub: pendingCount ? `${pendingCount} περιμένουν έγκριση` : 'Αιτήματα και υπόλοιπα', content: (
        <LeaveManager me={me.id} canEdit={canEditHr} employees={emps} balances={((balances ?? []) as any[]).filter((b) => ids.has(b.profile_id)).map((b) => ({ ...b, total_days: Number(b.total_days ?? 0), used_days: Number(b.used_days ?? 0) }))} requests={leave.map((r) => ({ ...r, employee: r.profiles?.full_name ?? null }))} />
      ),
    },
    {
      id: 'salary', label: 'Μισθοδοσία', icon: 'Wallet', value: new Set(slips.map((p) => p.period)).size, sub: 'Μηνιαίες μισθοδοσίες, εκκαθαριστικά και προμήθειες', content: (
        <div className="space-y-4">
          <PayrollHub employees={payrollEmps} slips={slips} company={company} canEdit={canEditHr} />
          <CommissionsAdmin commissions={commissionRows} />
        </div>
      ),
    },
  ];

  const allowed = ['team', 'leave', 'salary'];
  const initial = searchParams?.tab === 'payslips' ? 'salary' : allowed.includes(searchParams?.tab ?? '') ? searchParams.tab : undefined;
  return (
    <div className="space-y-5">
      <WorkspaceHeader eyebrow="Ομάδα" title="Ομάδα & HR" description="Οι υπάλληλοι, οι άδειες και η μισθοδοσία τους. Συμβάσεις, έγγραφα, παροχές και ειδοποιήσεις HR είναι στο πλήρες προφίλ κάθε υπαλλήλου." />
      <HubTabs tabs={tabs} initial={initial} cols={3} />
    </div>
  );
}
