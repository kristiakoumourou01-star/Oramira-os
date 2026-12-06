import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requirePermission } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { effectiveCan, ROLE_LABEL } from '@/lib/permissions';
import { loadPayrollEmployees } from '@/lib/employee-payroll';
import { computeHrAlerts } from '@/lib/hr-intelligence';
import { EMPLOYMENT_TYPE_EL, isPayrollEmployee } from '@/lib/staff-shared';
import { HubTabs, type HubTabDef } from '@/components/ui/HubTabs';
import { EmployeePayrollView } from '@/components/hr/PayrollHub';
import { ContractsAdmin, type ContractRow } from '@/components/hr/ContractsAdmin';
import { EmployeeDocuments, type EmpDoc } from '@/components/hr/EmployeeDocuments';
import { LeaveManager } from '@/components/hr/LeaveManager';
import { HrIntelligence } from '@/components/hr/HrIntelligence';
import { EmployeeBenefits } from '@/components/hr/EmployeeBenefits';
import { BenefitsWallet } from '@/components/marketing/BenefitsWallet';
import { loadBenefitsFor } from '@/lib/benefits';
import { formatCurrency, formatDate } from '@/lib/format';

export const dynamic = 'force-dynamic';

/** Πλήρες προφίλ υπαλλήλου: στοιχεία, μισθοδοσία, συμβάσεις, έγγραφα, άδειες, παροχές, ειδοποιήσεις HR. */
export default async function EmployeeProfilePage({ params, searchParams }: { params: { id: string }; searchParams: { tab?: string } }) {
  const me = await requirePermission('hr');
  const canEdit = effectiveCan(me.role, me.moduleAccess, 'hr', 'edit', me.permissions);
  const db = (await createSupabaseServerClient()) as any;
  const { data: p } = await db.from('profiles').select('id, full_name, role, job_title, department, phone, personal_email, employment_type, work_schedule, employment_start_date, employment_end_date, date_of_birth, nationality, id_passport, social_insurance_no, address, emergency_contact, agreed_salary, salary_basis, benefits, is_active').eq('id', params.id).maybeSingle();
  if (!p) notFound();
  const name = p.full_name ?? '—';
  const [{ employees, slips }, { data: contracts }, { data: docRows }, { data: leave }, { data: balances }, alerts, perks] = await Promise.all([
    loadPayrollEmployees(db, p.id),
    db.from('employee_contracts').select('id, type, title, status, start_date, expiry_date').eq('profile_id', p.id).order('created_at', { ascending: false }),
    db.from('documents').select('id, entity_id, title, description, notes, bucket, storage_path, created_at, uploader:uploaded_by(full_name)').eq('entity_type', 'profile').eq('entity_id', p.id).order('created_at', { ascending: false }),
    db.from('leave_requests').select('id, profile_id, leave_type, start_date, end_date, days, reason, status, created_at').eq('profile_id', p.id).order('start_date', { ascending: false }),
    db.from('leave_balances').select('profile_id, leave_type, year, total_days, used_days').eq('profile_id', p.id),
    computeHrAlerts(db),
    loadBenefitsFor('employee'),
  ]);
  const emp = employees[0];
  const myAlerts = alerts.filter((a) => a.employee === name);
  const hasCar = !!(p.benefits ?? {}).company_car;
  const ended = !!p.employment_end_date || !p.is_active;
  if (hasCar && ended) myAlerts.unshift({ id: `car_${p.id}`, severity: 'high', category: 'Contract', employee: name, message: 'Τερματισμός: ο υπάλληλος έχει εταιρικό αυτοκίνητο — πρέπει να επιστραφεί.' } as any);
  const contractRows: ContractRow[] = ((contracts ?? []) as any[]).map((c) => ({ id: c.id, employee: name, type: c.type, title: c.title, status: c.status, start_date: c.start_date, expiry_date: c.expiry_date }));
  const docs: EmpDoc[] = ((docRows ?? []) as any[]).map((d) => {
    const [kind, exp] = String(d.description ?? '').split('|');
    return { id: d.id, profileId: d.entity_id, employee: name, title: d.title ?? 'Έγγραφο', kind: kind || 'other', expires: exp?.startsWith('λήξη:') ? exp.slice(5) : null, notes: d.notes, bucket: d.bucket, path: d.storage_path, createdAt: d.created_at, uploader: d.uploader?.full_name ?? null };
  });
  const LABELS = ['Ρόλος', 'Απασχόληση', 'Εργάσιμες μέρες'];
  const info = (rows: [string, string | null | undefined][]) => (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map(([k, v]) => <div key={k}><dt className="text-[12px] font-semibold uppercase tracking-wide text-charcoal-600">{k}</dt><dd className="mt-0.5 text-sm text-charcoal" data-no-tr={LABELS.includes(k) ? undefined : ''}>{v || '—'}</dd></div>)}</dl>
  );
  const pending = ((leave ?? []) as any[]).filter((r) => r.status === 'pending').length;

  const tabs: HubTabDef[] = [
    { id: 'info', label: 'Στοιχεία', icon: 'User', sub: 'Προσωπικά και εργασιακά στοιχεία', content: (
      <div className="panel space-y-5 p-6">
        {hasCar && <p className={`rounded-xl border px-4 py-2.5 text-sm ${ended ? 'border-signal-danger/30 bg-rose-50 text-signal-danger' : 'border-forest/25 bg-forest/[0.05] text-charcoal'}`}>{ended ? 'Τερματισμός: ο υπάλληλος έχει εταιρικό αυτοκίνητο — πρέπει να επιστραφεί.' : 'Ο υπάλληλος έχει εταιρικό αυτοκίνητο (να επιστραφεί σε περίπτωση τερματισμού).'}</p>}
        {info([['Θέση', p.job_title], ['Τμήμα', p.department], ['Ρόλος', ROLE_LABEL[p.role as keyof typeof ROLE_LABEL] ?? p.role], ['Απασχόληση', EMPLOYMENT_TYPE_EL[p.employment_type ?? ''] ?? (isPayrollEmployee(p.employment_type) ? 'Υπάλληλος' : null)], ['Ημ. πρόσληψης', p.employment_start_date ? formatDate(p.employment_start_date) : null], ['Εργάσιμες μέρες', p.work_schedule === '6_day' ? 'Εξαήμερο' : 'Πενθήμερο'], ['Ώρες εβδομάδας', '40'], ['Ωρομίσθιο', p.agreed_salary ? formatCurrency(Math.round(Number(p.agreed_salary) * 12 / 52 / 40 * 100) / 100) : null], ['Λήξη απασχόλησης', p.employment_end_date ? formatDate(p.employment_end_date) : null], ['Τηλέφωνο', p.phone], ['Email', p.personal_email], ['Ημ. γέννησης', p.date_of_birth ? formatDate(p.date_of_birth) : null], ['Υπηκοότητα', p.nationality], ['Ταυτότητα / Διαβατήριο', p.id_passport], ['Αρ. Κοιν. Ασφαλίσεων', p.social_insurance_no], ['Διεύθυνση', p.address], ['Επαφή έκτακτης ανάγκης', p.emergency_contact]])}
        <Link href="/settings/users" className="btn-secondary inline-flex text-[13px]">Επεξεργασία στο Staff</Link>
      </div>
    ) },
    { id: 'payroll', label: 'Μισθοδοσία', icon: 'Wallet', value: slips.length, sub: 'Μισθός, αυξήσεις, εκκαθαριστικά', content: (
      <div className="panel p-6">{emp ? <EmployeePayrollView e={emp} slips={slips} /> : <p className="text-sm text-charcoal-600">Δεν υπάρχουν στοιχεία μισθοδοσίας.</p>}</div>
    ) },
    { id: 'contracts', label: 'Συμβάσεις', icon: 'FileSignature', value: contractRows.length, sub: 'Συμβάσεις εργασίας και λήξεις', content: <ContractsAdmin employees={[{ id: p.id, full_name: name }]} contracts={contractRows} /> },
    { id: 'documents', label: 'Έγγραφα', icon: 'FolderOpen', value: docs.length, sub: 'Ταυτότητα, πιστοποιητικά, βιογραφικό', content: <EmployeeDocuments docs={docs} employees={[{ id: p.id, name }]} canEdit={canEdit} /> },
    { id: 'leave', label: 'Άδειες', icon: 'Plane', value: pending, sub: pending ? `${pending} περιμένουν έγκριση` : 'Αιτήματα και υπόλοιπα', content: (
      <LeaveManager me={me.id} canEdit={canEdit} employees={[{ id: p.id, full_name: name }]} balances={((balances ?? []) as any[]).map((b) => ({ ...b, total_days: Number(b.total_days ?? 0), used_days: Number(b.used_days ?? 0) }))} requests={((leave ?? []) as any[]).map((r) => ({ ...r, employee: name }))} />
    ) },
    { id: 'benefits', label: 'Benefits', icon: 'Gift', value: Object.values(p.benefits ?? {}).filter(Boolean).length, sub: 'Παροχές και εκπτώσεις συνεργατών', content: (
      <div className="space-y-4">
        <div className="panel p-6"><p className="mb-3 font-semibold text-charcoal">Παροχές υπαλλήλου</p><EmployeeBenefits profileId={p.id} value={p.benefits ?? {}} canEdit={canEdit} /></div>
        <div className="panel p-6"><p className="mb-1 font-semibold text-charcoal">Εκπτώσεις συνεργατών</p><p className="mb-3 text-[13px] text-charcoal-600">Όσες παροχές του Marketing → Benefits είναι «για Υπαλλήλους» — ο υπάλληλος τις βλέπει στον λογαριασμό του.</p><BenefitsWallet rows={perks} /></div>
      </div>
    ) },
    { id: 'alerts', label: 'Ειδοποιήσεις HR', icon: 'ShieldAlert', value: myAlerts.length, sub: 'Λήξεις, άδειες, μισθοδοσία', content: <div className="panel p-6"><HrIntelligence alerts={myAlerts} /></div> },
  ];
  return (
    <div className="space-y-5">
      <Link href="/hr" className="inline-flex items-center gap-1 text-sm text-charcoal-600 hover:text-forest"><ArrowLeft size={14} /> Ομάδα & HR</Link>
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-forest text-lg font-semibold text-white" data-no-tr>{name.split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl text-charcoal" data-no-tr>{name}</h1>
          <p className="text-sm text-charcoal-600"><span data-no-tr>{p.job_title ?? ''}</span>{p.job_title ? ' · ' : ''}<span>{ROLE_LABEL[p.role as keyof typeof ROLE_LABEL] ?? p.role}</span>{p.agreed_salary ? <> · <span className="tabular-nums">{formatCurrency(Number(p.agreed_salary))}</span></> : null}</p>
        </div>
        {!p.is_active && <span className="rounded-full bg-stone-100 px-3 py-1 text-[12px] text-charcoal-600">Ανενεργός</span>}
      </div>
      <HubTabs tabs={tabs} initial={searchParams?.tab} cols={4} />
    </div>
  );
}
