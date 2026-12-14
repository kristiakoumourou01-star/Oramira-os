'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarPlus, Check, ChevronDown, Download, FileText, Pencil, RotateCcw, Trash2, Wallet, X, Building2, AlertTriangle, BadgeCheck, TrendingUp, UserRound, Filter } from 'lucide-react';
import { StatusPill } from '@/components/ui/StatusPill';
import { PopSelect } from '@/components/ui/PopSelect';
import { toneFor } from '@/lib/status-tone-shared';
import { generatePayrollRun, approvePayslips, markPayrollPaid, deleteDraftPayslip, reopenPayslip, savePayrollDetails, saveCompanyPayroll, payslipPdfUrl, updatePayslip, type RunExtra } from '@/app/actions/payroll';
import { TRANSACTION_LINES, type EmployeePayroll, type SlipInputs } from '@/lib/payroll';
import { PAYSLIP_STATUS } from '@/lib/payslip-shared';
import { DATE_TAG, currentLocale } from '@/lib/locale-shared';
import { formatCurrency } from '@/lib/format';
import { nicosiaToday } from '@/lib/nicosia-time-shared';

export interface SalaryChange { id: string; salary: number; basis: string; from: string; note: string | null }
export interface PayrollEmployee { id: string; name: string; jobTitle: string | null; agreedSalary: number | null; salaryBasis: string | null; employmentStart: string | null; payroll: EmployeePayroll; role: string; history: SalaryChange[] }
export interface PayrollSlip { id: string; profileId: string; employee: string; period: string; status: string; paymentDate: string | null; b: Record<string, any> }

const lbl = 'mb-1 block text-[12px] font-semibold uppercase tracking-wide text-charcoal-600';
const money = (n: number | undefined) => formatCurrency(Number(n ?? 0));
const thisMonth = () => nicosiaToday().slice(0, 7);
const lastDay = (period: string) => { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const monthLabel = (m: number) => new Date(2026, m - 1, 1).toLocaleDateString(DATE_TAG[currentLocale().lang], { month: 'long' });
const monthName = (period: string) => { const [y, m] = period.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(DATE_TAG[currentLocale().lang], { month: 'long', year: 'numeric' }); };

/**
 * Μισθοδοσία: μηνιαίες μισθοδοσίες για όλη την ομάδα (κυπριακές αποκοπές),
 * πρόχειρη → έγκριση → πληρωμή, εκκαθαριστικά για προβολή / PDF / CSV,
 * και τα στοιχεία μισθοδοσίας κάθε υπαλλήλου.
 */
export function PayrollHub({ employees, slips, company, canEdit }: { employees: PayrollEmployee[]; slips: PayrollSlip[]; company: { siRegNo: string; taxId: string; addressEn: string; fax: string }; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [period, setPeriod] = useState(thisMonth());
  const [payDate, setPayDate] = useState(lastDay(thisMonth()));
  const [showExtras, setShowExtras] = useState(false);
  const [extras, setExtras] = useState<Record<string, RunExtra>>({});
  const [open, setOpen] = useState<string | null>(slips[0]?.period ?? null);
  const [edit, setEdit] = useState<PayrollEmployee | null>(null);
  const [slipEdit, setSlipEdit] = useState<PayrollSlip | null>(null);
  const [profile, setProfile] = useState<PayrollEmployee | null>(null);
  const [fYear, setFYear] = useState('');
  const [fMonth, setFMonth] = useState('');
  const [fTitle, setFTitle] = useState('');
  const [fRole, setFRole] = useState('');
  const [fEmp, setFEmp] = useState('');
  const [fStatus, setFStatus] = useState('');
  const empById = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const thisYear = new Date().getFullYear();
  const yearOpts = Array.from(new Set([thisYear - 2, thisYear - 1, thisYear, thisYear + 1, ...slips.map((x) => Number(x.period.slice(0, 4)))])).sort((a, b) => b - a);
  const titles = Array.from(new Set(employees.map((e) => e.jobTitle).filter(Boolean))) as string[];
  const roles = Array.from(new Set(employees.map((e) => e.role).filter(Boolean)));
  const passes = (x: PayrollSlip) => { const e = empById.get(x.profileId); return (!fYear || x.period.startsWith(fYear)) && (!fMonth || x.period.slice(5, 7) === fMonth) && (!fTitle || e?.jobTitle === fTitle) && (!fRole || e?.role === fRole) && (!fEmp || x.profileId === fEmp) && (!fStatus || x.status === fStatus); };
  const empPasses = (e: PayrollEmployee) => (!fTitle || e.jobTitle === fTitle) && (!fRole || e.role === fRole) && (!fEmp || e.id === fEmp);
  const [co, setCo] = useState(company);
  const [coOpen, setCoOpen] = useState(false);

  const months = useMemo(() => {
    const m = new Map<string, PayrollSlip[]>();
    for (const s of slips) if (passes(s)) m.set(s.period, [...(m.get(s.period) ?? []), s]);
    return Array.from(m.entries()).sort((a, b) => b[0].localeCompare(a[0]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slips, fYear, fMonth, fTitle, fRole, fEmp, fStatus]);
  const missing = (e: PayrollEmployee) => e.payroll.excluded ? [] : [!(Number(e.agreedSalary) > 0) && 'μισθός', !e.payroll.siNo && 'αρ. ΚΑ', !e.payroll.idCard && 'ταυτότητα', !e.payroll.taxId && 'ΑΦΤ'].filter(Boolean) as string[];
  const run = (fn: () => Promise<{ ok: boolean; error?: string } & Record<string, any>>, ok: (r: any) => string) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: ok(r) } : { ok: false, text: r.error ?? 'Σφάλμα' }); router.refresh(); });
  const generate = () => run(() => generatePayrollRun({ period, paymentDate: payDate || null, extras }), (r) => {
    setOpen(period);
    const parts = [`Δημιουργήθηκαν ${r.created} πρόχειρα εκκαθαριστικά για ${monthName(period)}.`];
    if (r.skipped) parts.push(`${r.skipped} ήταν ήδη εγκεκριμένα.`);
    if (r.noSalary?.length) parts.push(`Χωρίς μισθό: ${r.noSalary.join(', ')}.`);
    return parts.join(' ');
  });
  const pdf = (id: string) => start(async () => { const u = await payslipPdfUrl(id); if (u) window.location.href = u; else setMsg({ ok: false, text: 'Το PDF δεν είναι διαθέσιμο.' }); });
  const csv = (period: string, rows: PayrollSlip[]) => {
    const head = ['Employee', 'Period', 'Basic', 'Gross', 'Social Ins (EE)', 'GESY (EE)', 'Income Tax', 'Prov. Fund (EE)', 'Med. Scheme (EE)', 'Other Ded.', 'Advances', 'Net', 'Social Ins (ER)', 'GESY (ER)', 'Prov. Fund (ER)', 'Soc. Cohesion', 'Redundancy', 'Ind. Training', 'Med. Scheme (ER)', '13th Prov.', 'Employer cost', 'Status'];
    const keys = ['baseGross', 'grossPay', 'socialInsuranceEmployee', 'gesyEmployee', 'paye', 'providentEmployee', 'medicalEmployee', 'otherDeductions', 'advances', 'netPayable', 'socialInsuranceEmployer', 'gesyEmployer', 'providentEmployer', 'socialCohesion', 'redundancy', 'training', 'medicalEmployer', 'thirteenthProvision', 'employerCost'];
    const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [head.map(q).join(','), ...rows.map((r) => [q(r.employee), r.period, ...keys.map((k) => Number(r.b[k] ?? 0).toFixed(2)), r.status].join(','))];
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `payroll-${period}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-5">
      {msg && <p className={`rounded-xl border px-4 py-2.5 text-sm ${msg.ok ? 'border-forest/20 bg-forest/[0.05] text-forest' : 'border-signal-danger/30 bg-rose-50 text-signal-danger'}`}>{msg.text}</p>}

      {canEdit && (
        <div className="rounded-2xl border border-forest/25 bg-gradient-to-br from-white to-forest/[0.07] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-full sm:basis-auto">
              <p className="flex items-center gap-2 font-semibold text-charcoal"><span className="flex h-8 w-8 items-center justify-center rounded-lg icon-tile"><CalendarPlus size={16} /></span> Νέα μισθοδοσία μήνα</p>
              <p className="text-[13px] text-charcoal-600">Δημιουργεί πρόχειρο εκκαθαριστικό για κάθε υπάλληλο με μισθό. Μετά ελέγχετε και εγκρίνετε — μόνο τότε το βλέπει ο υπάλληλος.</p>
            </div>
            <div><span className={lbl}>Μήνας</span><PopSelect width="min-w-[150px]" ariaLabel="Μήνας" value={period.slice(5, 7)} onChange={(v) => { const p = `${period.slice(0, 4)}-${v}`; setPeriod(p); setPayDate(lastDay(p)); }} options={Array.from({ length: 12 }, (_, i) => [String(i + 1).padStart(2, '0'), monthLabel(i + 1)] as [string, string])} /></div>
            <div><span className={lbl}>Έτος</span><PopSelect width="w-[100px]" ariaLabel="Έτος" value={period.slice(0, 4)} onChange={(v) => { const p = `${v}-${period.slice(5, 7)}`; setPeriod(p); setPayDate(lastDay(p)); }} options={yearOpts.map((y) => [String(y), String(y)] as [string, string])} /></div>
            <label className="block"><span className={lbl}>Ημ. πληρωμής</span><input type="date" className="input h-10" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></label>
            <button type="button" className="btn-secondary h-10" onClick={() => setShowExtras((x) => !x)}>Έκτακτα ποσά <ChevronDown size={14} className={showExtras ? 'rotate-180' : ''} /></button>
            <button type="button" className="btn-primary h-10" disabled={pending || !period} onClick={generate}><Wallet size={15} /> {pending ? 'Υπολογισμός…' : 'Δημιουργία μισθοδοσίας'}</button>
          </div>
          {showExtras && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-stone-line">
              <table className="o-table">
                <thead><tr><th>Υπάλληλος</th><th>Bonus (€)</th><th>Προμήθεια (€) — κενό = αυτόματα</th><th>13ος μισθός (€)</th><th>Προκαταβολή (€)</th><th>Άλλες αποκοπές (€)</th></tr></thead>
                <tbody>{employees.map((e) => (
                  <tr key={e.id}><td className="o-strong" data-no-tr>{e.name}</td>
                    {(['bonus', 'commission', 'thirteenthSalary', 'advances', 'otherDeductions'] as const).map((k) => (
                      <td key={k}><input className="input h-8 w-[110px] py-1 text-[13px]" inputMode="decimal" value={extras[e.id]?.[k] ?? ''} placeholder="0"
                        onChange={(ev) => { const v = Number(ev.target.value.replace(',', '.')); setExtras((x) => ({ ...x, [e.id]: { ...x[e.id], [k]: Number.isFinite(v) ? v : 0 } })); }} /></td>
                    ))}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-forest/15 bg-forest/[0.04] px-4 py-3">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-charcoal"><Filter size={14} className="text-forest" /> Φίλτρα</span>
        <PopSelect width="w-[120px]" ariaLabel="Έτος" value={fYear} onChange={setFYear} options={[['', 'Όλα τα έτη'], ...yearOpts.map((y) => [String(y), String(y)] as [string, string])]} />
        <PopSelect width="min-w-[140px]" ariaLabel="Μήνας" value={fMonth} onChange={setFMonth} options={[['', 'Όλοι οι μήνες'], ...Array.from({ length: 12 }, (_, i) => [String(i + 1).padStart(2, '0'), monthLabel(i + 1)] as [string, string])]} />
        {titles.length > 0 && <PopSelect width="min-w-[150px]" ariaLabel="Θέση" value={fTitle} onChange={setFTitle} options={[['', 'Όλες οι θέσεις'], ...titles.map((t) => [t, t] as [string, string])]} />}
        <PopSelect width="min-w-[150px]" ariaLabel="Ρόλος" value={fRole} onChange={setFRole} options={[['', 'Όλοι οι ρόλοι'], ...roles.map((r) => [r, r] as [string, string])]} />
        <PopSelect searchable width="min-w-[170px]" ariaLabel="Υπάλληλος" value={fEmp} onChange={setFEmp} options={[['', 'Όλοι οι υπάλληλοι'], ...employees.map((e) => [e.id, e.name] as [string, string])]} />
        <PopSelect width="min-w-[140px]" ariaLabel="Κατάσταση" value={fStatus} onChange={setFStatus} options={[['', 'Όλες οι καταστάσεις'], ...Object.entries(PAYSLIP_STATUS)]} />
        {(fYear || fMonth || fTitle || fRole || fEmp || fStatus) && <button type="button" className="text-[13px] font-medium text-forest hover:underline" onClick={() => { setFYear(''); setFMonth(''); setFTitle(''); setFRole(''); setFEmp(''); setFStatus(''); }}>Καθαρισμός</button>}
      </div>

      <div className="space-y-3">
        {months.length === 0 && <p className="rounded-2xl border border-stone-line bg-white p-6 text-sm text-charcoal-600">Δεν υπάρχει ακόμη μισθοδοσία. Διαλέξτε μήνα και πατήστε «Δημιουργία μισθοδοσίας».</p>}
        {months.map(([m, rows]) => {
          const sum = (k: string) => rows.reduce((a, r) => a + Number(r.b[k] ?? 0), 0);
          const drafts = rows.filter((r) => r.status === 'draft').length;
          const approved = rows.filter((r) => r.status === 'approved').length;
          const state = drafts === rows.length ? 'draft' : drafts ? 'partial' : approved ? 'approved' : 'paid';
          const isOpen = open === m;
          return (
            <div key={m} className={`overflow-hidden rounded-2xl border border-l-4 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] ${state === 'draft' || state === 'partial' ? 'border-stone-line border-l-signal-warning' : 'border-stone-line border-l-forest'}`}>
              <button type="button" onClick={() => setOpen(isOpen ? null : m)} className={`flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-left hover:bg-forest/[0.05] sm:px-5 ${isOpen ? 'bg-forest/[0.05]' : ''}`}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl icon-tile"><Wallet size={17} /></span>
                <span className="min-w-[150px] flex-1"><span className="block font-semibold capitalize text-charcoal">{monthName(m)}</span><span className="text-[12px] text-charcoal-600"><span>{rows.length}</span> <span>εκκαθαριστικά</span></span></span>
                <StatusPill tone={state === 'partial' ? 'amber' : toneFor(state)} dot>{state === 'partial' ? 'Μερικώς εγκεκριμένη' : PAYSLIP_STATUS[state]}</StatusPill>
                <span className="grid grid-cols-3 gap-2 text-right text-[12px] text-charcoal-600">
                  <span className="rounded-xl bg-stone-100/80 px-3 py-1.5"><span className="block">Μικτά</span><span className="font-semibold tabular-nums text-charcoal">{money(sum('grossPay'))}</span></span>
                  <span className="rounded-xl bg-forest/10 px-3 py-1.5"><span className="block text-forest">Καθαρά</span><span className="font-bold tabular-nums text-forest">{money(sum('netPayable'))}</span></span>
                  <span className="rounded-xl bg-stone-100/80 px-3 py-1.5"><span className="block">Κόστος εργοδότη</span><span className="font-semibold tabular-nums text-charcoal">{money(sum('employerCost'))}</span></span>
                </span>
                <ChevronDown size={16} className={`text-charcoal-600 transition ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && (
                <div className="border-t border-stone-line">
                  <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
                    {canEdit && drafts > 0 && <button type="button" className="btn-primary h-9 text-[13px]" disabled={pending} onClick={() => { const warn = rows.map((r) => empById.get(r.profileId)).filter((e): e is PayrollEmployee => !!e && missing(e).length > 0); if (confirm(`${warn.length ? `Προσοχή: λείπουν στοιχεία (ΚΑ / ταυτότητα / ΑΦΤ) για ${warn.map((e) => e.name).join(', ')}.\n\n` : ''}Έγκριση ${drafts} εκκαθαριστικών για ${monthName(m)}; Μετά θα τα βλέπουν οι υπάλληλοι.`)) run(() => approvePayslips({ period: m }), (r) => `Εγκρίθηκαν ${r.approved} εκκαθαριστικά — οι υπάλληλοι ειδοποιήθηκαν.`); }}><BadgeCheck size={15} /> Έγκριση μήνα</button>}
                    {canEdit && approved > 0 && <button type="button" className="btn-secondary h-9 text-[13px]" disabled={pending} onClick={() => run(() => markPayrollPaid(m), (r) => `${r.paid} εκκαθαριστικά σημειώθηκαν ως πληρωμένα.`)}><Check size={15} /> Σήμανση ως πληρωμένα</button>}
                    <button type="button" className="btn-secondary h-9 text-[13px]" onClick={() => csv(m, rows)}><Download size={15} /> Λήψη Excel (CSV)</button>
                    {canEdit && <button type="button" className="btn-ghost h-9 text-[13px]" disabled={pending} onClick={() => { setPeriod(m); setPayDate(rows[0]?.paymentDate ?? lastDay(m)); run(() => generatePayrollRun({ period: m, paymentDate: rows[0]?.paymentDate ?? lastDay(m), extras }), (r) => `Ξαναϋπολογίστηκαν ${r.created} πρόχειρα.`); }}><RotateCcw size={14} /> Επανυπολογισμός πρόχειρων</button>}
                  </div>
                  <div className="overflow-x-auto border-t border-stone-line">
                    <table className="o-table">
                      <thead className="bg-forest/[0.06]"><tr><th>Υπάλληλος</th><th className="text-right">Προμήθεια</th><th className="text-right">Μικτά</th><th className="text-right">Κοιν. Ασφ.</th><th className="text-right">ΓεΣΥ</th><th className="text-right">Φόρος</th><th className="text-right">Ταμ. Προνοίας</th><th className="text-right">Άλλες</th><th className="text-right">Καθαρά</th><th className="text-right">Κόστος εργοδότη</th><th>Κατάσταση</th><th /></tr></thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.id}>
                            <td className="o-strong"><button type="button" className="text-left hover:text-forest hover:underline" onClick={() => { const e = empById.get(r.profileId); if (e) setProfile(e); }} data-no-tr>{r.employee}</button>
                              {r.b.proration && <span className="block text-[12px] font-normal text-charcoal-600"><span>Αναλογία:</span> <span className="tabular-nums">{r.b.proration.worked}/{r.b.proration.total}</span> <span>εργάσιμες</span></span>}</td>
                            <td className="text-right tabular-nums">{Number(r.b.commission ?? 0) ? <span className="font-semibold text-forest">{money(r.b.commission)}</span> : '—'}</td>
                            <td className="text-right tabular-nums">{money(r.b.grossPay)}</td>
                            <td className="text-right tabular-nums">{money(r.b.socialInsuranceEmployee)}</td>
                            <td className="text-right tabular-nums">{money(r.b.gesyEmployee)}</td>
                            <td className="text-right tabular-nums">{money(r.b.paye)}</td>
                            <td className="text-right tabular-nums">{money(r.b.providentEmployee)}</td>
                            <td className="text-right tabular-nums">{money(Number(r.b.medicalEmployee ?? 0) + Number(r.b.otherDeductions ?? 0) + Number(r.b.advances ?? 0))}</td>
                            <td className="text-right font-bold tabular-nums text-forest">{money(r.b.netPayable)}</td>
                            <td className="text-right tabular-nums">{money(r.b.employerCost)}</td>
                            <td><StatusPill tone={toneFor(r.status)} dot>{PAYSLIP_STATUS[r.status] ?? r.status}</StatusPill></td>
                            <td className="text-right"><span className="inline-flex gap-0.5">
                              <a href={`/payslips/${r.id}`} target="_blank" rel="noopener noreferrer" title="Προβολή" aria-label="Προβολή" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-forest/10 hover:text-forest"><FileText size={15} /></a>
                              <button type="button" onClick={() => pdf(r.id)} title="PDF" aria-label="PDF" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-forest/10 hover:text-forest"><Download size={15} /></button>
                              {canEdit && r.status === 'draft' && <button type="button" onClick={() => setSlipEdit(r)} title="Επεξεργασία εκκαθαριστικού" aria-label="Επεξεργασία εκκαθαριστικού" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-forest/10 hover:text-forest"><Pencil size={14} /></button>}
                              {canEdit && r.status === 'draft' && <button type="button" disabled={pending} onClick={() => run(() => approvePayslips({ ids: [r.id] }), () => `Εγκρίθηκε το εκκαθαριστικό του/της ${r.employee}.`)} title="Έγκριση" aria-label="Έγκριση" className="flex h-8 w-8 items-center justify-center rounded-full text-forest hover:bg-forest/10"><Check size={15} /></button>}
                              {canEdit && r.status === 'draft' && <button type="button" disabled={pending} onClick={() => { if (confirm('Διαγραφή του πρόχειρου;')) run(() => deleteDraftPayslip(r.id), () => 'Διαγράφηκε.'); }} title="Διαγραφή" aria-label="Διαγραφή" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-rose-50 hover:text-signal-danger"><Trash2 size={15} /></button>}
                              {canEdit && r.status === 'approved' && <button type="button" disabled={pending} onClick={() => { if (confirm('Επαναφορά σε πρόχειρο για διόρθωση; Ο υπάλληλος δεν θα το βλέπει μέχρι να εγκριθεί ξανά.')) run(() => reopenPayslip(r.id), () => 'Έγινε πρόχειρο.'); }} title="Επαναφορά σε πρόχειρο" aria-label="Επαναφορά σε πρόχειρο" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-forest/10"><RotateCcw size={14} /></button>}
                            </span></td>
                          </tr>
                        ))}
                        <tr className="bg-forest/[0.08] font-semibold">
                          <td>Σύνολο</td>
                          <td className="text-right tabular-nums">{money(sum('commission'))}</td>
                          {['grossPay', 'socialInsuranceEmployee', 'gesyEmployee', 'paye', 'providentEmployee'].map((k) => <td key={k} className="text-right tabular-nums">{money(sum(k))}</td>)}
                          <td className="text-right tabular-nums">{money(sum('medicalEmployee') + sum('otherDeductions') + sum('advances'))}</td>
                          <td className="text-right font-bold tabular-nums text-forest">{money(sum('netPayable'))}</td><td className="text-right tabular-nums">{money(sum('employerCost'))}</td><td /><td />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-2xl border border-stone-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="border-b border-forest/10 bg-forest/[0.04] px-4 py-3 sm:px-5"><p className="font-semibold text-charcoal">Στοιχεία μισθοδοσίας υπαλλήλων</p><p className="text-[13px] text-charcoal-600">Μισθός, ταυτότητα, αρ. Κοινωνικών Ασφαλίσεων, ΑΦΤ, Ταμείο Προνοίας, ιατρικό σχέδιο, επιδόματα και 13ος — εμφανίζονται στο εκκαθαριστικό.</p></div>
        <div className="overflow-x-auto border-t border-stone-line">
          <table className="o-table">
            <thead><tr><th>Υπάλληλος</th><th className="text-right">Μισθός</th><th>Βάση</th><th>13ος</th><th>Λείπουν</th><th /></tr></thead>
            <tbody>{employees.filter(empPasses).map((e) => { const miss = missing(e); return (
              <tr key={e.id}>
                <td className="o-strong"><button type="button" onClick={() => setProfile(e)} className="text-left hover:text-forest hover:underline" data-no-tr>{e.name}</button><span className="block text-[12px] font-normal text-charcoal-600"><span data-no-tr>{e.jobTitle ?? ''}</span>{e.jobTitle ? ' · ' : ''}<span>{e.role}</span></span></td>
                <td className="text-right tabular-nums">{e.agreedSalary ? money(e.agreedSalary) : '—'}</td>
                <td>{e.salaryBasis === 'net' ? 'Καθαρός μισθός' : 'Μικτός μισθός'}</td>
                <td>{e.payroll.hasThirteenth ? 'Ναι' : 'Όχι'}</td>
                <td>{e.payroll.excluded ? <span className="text-[12px] text-charcoal-600">Εκτός μισθοδοσίας</span> : miss.length ? <span className="flex flex-wrap items-center gap-1 text-[12px] text-signal-warning"><AlertTriangle size={13} /> {miss.map((x) => <span key={x} className="rounded-full border border-signal-warning/30 px-2 py-0.5">{x}</span>)}</span> : <span className="inline-flex items-center gap-1 text-[12px] text-forest"><Check size={13} /> Πλήρη</span>}</td>
                <td className="text-right"><button type="button" onClick={() => setProfile(e)} className="mr-1.5 inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-stone-line px-2.5 text-[12px] text-charcoal hover:border-forest/40"><UserRound size={13} /> Προφίλ</button>{canEdit && <button type="button" onClick={() => setEdit(e)} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-stone-line px-2.5 text-[12px] text-charcoal hover:border-forest/40"><Pencil size={13} /> Στοιχεία</button>}</td>
              </tr>
            ); })}</tbody>
          </table>
        </div>
        <div className="border-t border-stone-line">
          <button type="button" onClick={() => setCoOpen((x) => !x)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left text-[13px] hover:bg-forest/[0.03] sm:px-5">
            <span className="flex items-center gap-2 font-semibold text-charcoal"><Building2 size={15} className="text-forest" /> Εταιρεία στο εκκαθαριστικό</span>
            <span className="text-charcoal-600"><span>S.I. Reg. No:</span> <span data-no-tr>{co.siRegNo || '—'}</span></span>
            {co.taxId && <span className="text-charcoal-600"><span>Tax Id:</span> <span data-no-tr>{co.taxId}</span></span>}
            <span className="ml-auto inline-flex items-center gap-1 font-medium text-forest">{canEdit ? <><Pencil size={13} /> <span>Αλλαγή</span></> : null}<ChevronDown size={14} className={coOpen ? 'rotate-180' : ''} /></span>
          </button>
          {coOpen && canEdit && (
          <form className="flex flex-wrap items-end gap-3 border-t border-stone-line px-4 py-3 sm:px-5" onSubmit={(ev) => { ev.preventDefault(); run(() => saveCompanyPayroll(co), () => 'Τα στοιχεία της εταιρείας αποθηκεύτηκαν.'); setCoOpen(false); }}>
            <label className="block"><span className={lbl}>Αρ. Μητρώου Εργοδότη (ΚΑ)</span><input className="input h-9" value={co.siRegNo} onChange={(e) => setCo({ ...co, siRegNo: e.target.value })} /></label>
            <label className="block"><span className={lbl}>ΑΦΤ εταιρείας</span><input className="input h-9" value={co.taxId} onChange={(e) => setCo({ ...co, taxId: e.target.value })} /></label>
            <label className="block"><span className={lbl}>Fax</span><input className="input h-9" value={co.fax} onChange={(e) => setCo({ ...co, fax: e.target.value })} /></label>
            <label className="block min-w-[220px] flex-1"><span className={lbl}>Διεύθυνση στα αγγλικά (μία γραμμή ανά σειρά)</span><textarea className="input min-h-[60px]" value={co.addressEn} onChange={(e) => setCo({ ...co, addressEn: e.target.value })} placeholder={'1st of April 28\n3117 Limassol'} /></label>
            <button type="submit" className="btn-secondary h-9 text-[13px]" disabled={pending}>Αποθήκευση</button>
            <p className="basis-full text-[12px] text-charcoal-600">Επωνυμία και τηλέφωνο έρχονται από τις Ρυθμίσεις → Επιχείρηση.</p>
          </form>
          )}
        </div>
      </div>

      {edit && <DetailsDialog e={edit} onClose={() => setEdit(null)} onDone={(t) => { setEdit(null); setMsg({ ok: true, text: t }); router.refresh(); }} />}
      {profile && <ProfileDialog e={profile} slips={slips.filter((x) => x.profileId === profile.id)} onClose={() => setProfile(null)} onEdit={canEdit ? () => { setEdit(profile); setProfile(null); } : undefined} onPdf={pdf} />}
      {slipEdit && <SlipDialog s={slipEdit} onClose={() => setSlipEdit(null)} onDone={(t) => { setSlipEdit(null); setMsg({ ok: true, text: t }); router.refresh(); }} />}
    </div>
  );
}

function DetailsDialog({ e, onClose, onDone }: { e: PayrollEmployee; onClose: () => void; onDone: (t: string) => void }) {
  const [salary, setSalary] = useState(e.agreedSalary != null ? String(e.agreedSalary) : '');
  const [basis, setBasis] = useState<'gross' | 'net'>(e.salaryBasis === 'net' ? 'net' : 'gross');
  const [startDate, setStartDate] = useState(e.employmentStart ?? '');
  const [effFrom, setEffFrom] = useState(nicosiaToday());
  const [note, setNote] = useState('');
  const [d, setD] = useState<EmployeePayroll>({ providentEmployeePct: 0, providentEmployerPct: 0, medicalEmployee: 0, medicalEmployer: 0, allowances: 0, hasThirteenth: false, ...e.payroll });
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (p: Partial<EmployeePayroll>) => setD((x) => ({ ...x, ...p }));
  const n = (v: string) => { const x = Number(v.replace(',', '.')); return Number.isFinite(x) ? x : 0; };
  const changed = e.agreedSalary != null && n(salary) !== Number(e.agreedSalary);
  const txt = (k: keyof EmployeePayroll, label: string, ph = '') => <label className="block"><span className={lbl}>{label}</span><input className="input" value={String(d[k] ?? '')} placeholder={ph} onChange={(ev) => set({ [k]: ev.target.value } as any)} /></label>;
  const numf = (k: keyof EmployeePayroll, label: string, ph = '0') => <label className="block"><span className={lbl}>{label}</span><input className="input" inputMode="decimal" value={d[k] ? String(d[k]) : ''} placeholder={ph} onChange={(ev) => set({ [k]: n(ev.target.value) } as any)} /></label>;
  const save = () => start(async () => {
    const r = await savePayrollDetails(e.id, { agreedSalary: n(salary), salaryBasis: basis, employmentStart: startDate || null, data: d, effectiveFrom: changed ? effFrom : null, note: changed ? note : undefined });
    if (r.ok) onDone(`Τα στοιχεία μισθοδοσίας του/της ${e.name} αποθηκεύτηκαν.`); else setErr(r.error);
  });
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-charcoal/30 sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-overlay sm:rounded-2xl" onClick={(ev) => ev.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-stone-line px-6 py-4"><h3 className="text-xl"><span>Στοιχεία μισθοδοσίας</span> · <em className="text-forest" data-no-tr>{e.name}</em></h3><button type="button" onClick={onClose} aria-label="Κλείσιμο"><X size={18} /></button></div>
        <div className="space-y-4 overflow-y-auto px-6 py-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className={lbl}>Μηνιαίος μισθός (€)</span><input className="input" inputMode="decimal" value={salary} onChange={(ev) => setSalary(ev.target.value)} /></label>
            <label className="block"><span className={lbl}>Ο μισθός είναι</span><select className="input" value={basis} onChange={(ev) => setBasis(ev.target.value as 'gross' | 'net')}><option value="gross">Μικτός μισθός</option><option value="net">Καθαρός (υπολογίζεται ο μικτός)</option></select></label>
            <label className="block"><span className={lbl}>Ημ. πρόσληψης</span><input type="date" className="input" value={startDate} onChange={(ev) => setStartDate(ev.target.value)} /></label>
          </div>
          {changed && (
            <div className="grid gap-3 rounded-xl border border-forest/30 bg-forest/[0.04] p-3 sm:grid-cols-2">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-forest sm:col-span-2"><TrendingUp size={14} /> <span>Αλλαγή μισθού</span> <span className="tabular-nums" data-no-tr>{formatCurrency(Number(e.agreedSalary))} → {formatCurrency(n(salary))}</span></p>
              <label className="block"><span className={lbl}>Ισχύει από</span><input type="date" className="input" value={effFrom} onChange={(ev) => setEffFrom(ev.target.value)} /></label>
              <label className="block"><span className={lbl}>Σημείωση</span><input className="input" value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="π.χ. Ετήσια αύξηση" /></label>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {txt('employeeNo', 'Αρ. υπαλλήλου')}{txt('idCard', 'Αρ. ταυτότητας')}{txt('siNo', 'Αρ. Κοιν. Ασφαλίσεων')}
            {txt('taxId', 'ΑΦΤ (Tax Id)')}{txt('iban', 'IBAN')}<div><span className={lbl}>Εργάσιμες μέρες</span><PopSelect ariaLabel="Εργάσιμες μέρες" width="w-full" value={String(d.workDays ?? 5)} onChange={(v) => set({ workDays: v === '6' ? 6 : 5 })} options={[['5', 'Πενθήμερο (8 ώρες/μέρα)'], ['6', 'Εξαήμερο (6,67 ώρες/μέρα)']]} /></div>
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-stone-line px-3 py-2 text-sm"><input type="checkbox" checked={!!d.excluded} onChange={(ev) => set({ excluded: ev.target.checked })} /> <span>Εκτός μισθοδοσίας (π.χ. ιδιοκτήτης — δεν βγαίνει εκκαθαριστικό)</span></label>
          <label className="block"><span className={lbl}>Διεύθυνση</span><textarea className="input min-h-[56px]" value={d.address ?? ''} onChange={(ev) => set({ address: ev.target.value })} /></label>
          <div className="grid gap-3 sm:grid-cols-4">
            {txt('location', 'Location', 'π.χ. Limassol')}{txt('region', 'Region')}{txt('localLos', 'Local Los')}{txt('employeeType', 'Employee Type', 'π.χ. Employee')}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {numf('providentEmployeePct', 'Ταμ. Προνοίας υπαλλήλου %', 'π.χ. 2')}{numf('providentEmployerPct', 'Ταμ. Προνοίας εργοδότη %', 'π.χ. 3')}{numf('allowances', 'Επίδομα τηλεφώνου / μήνα (€)', 'π.χ. 20')}
            {numf('medicalEmployee', 'Ιατρικό υπαλλήλου / μήνα (€)')}{numf('medicalEmployer', 'Ιατρικό εργοδότη / μήνα (€)')}{numf('generalAccident', 'Ασφάλεια ατυχημάτων / μήνα (€)')}
            {numf('fuelAllowance', 'Καύσιμα / μήνα (€)')}
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={!!d.hasThirteenth} onChange={(ev) => set({ hasThirteenth: ev.target.checked })} /> Παίρνει 13ο μισθό</label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={!!d.bonusEligible} onChange={(ev) => set({ bonusEligible: ev.target.checked })} /> Δικαιούται bonus</label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={!!d.companyCar} onChange={(ev) => set({ companyCar: ev.target.checked })} /> Εταιρικό αυτοκίνητο</label>
            {d.companyCar && numf('carBik', 'Αυτοκίνητο: ωφέλημα σε είδος €/μήνα')}
          </div>
          <div className="space-y-2 rounded-xl border border-stone-line p-3">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-forest">Φορολογικές εκπτώσεις (νόμος 2026)</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {numf('children', 'Εξαρτώμενα παιδιά (έως 24)', '0')}
              {numf('housingRelief', 'Ενοίκιο / τόκοι 1ης κατοικίας €/έτος', '0')}
              {numf('greenRelief', 'Πράσινες αναβαθμίσεις / EV €/έτος', '0')}
              {numf('lifeInsurance', 'Ασφάλιστρα ζωής €/έτος', '0')}
              <label className="flex items-center gap-2 self-end pb-2 text-sm sm:col-span-2"><input type="checkbox" checked={d.childIncomeEligible !== false} onChange={(ev) => set({ childIncomeEligible: ev.target.checked })} /> <span>Το οικογενειακό εισόδημα είναι μέσα στα όρια για την έκπτωση παιδιών</span></label>
            </div>
            <p className="text-[12px] text-charcoal-600">Μειώνουν τον φόρο κάθε μήνα (παιδιά: €1.000 / €1.250 / €1.500 ανά γονέα· ενοίκιο/τόκοι έως €2.000· πράσινες έως €1.000 — όρια από τις Ρυθμίσεις).</p>
          </div>
          <p className="text-[12px] text-charcoal-600"><span>Ώρες: 40 την εβδομάδα (τυπικό) — ωρομίσθιο</span> <span className="font-semibold tabular-nums">€{(Math.round(n(salary) * 12 / 52 / 40 * 100) / 100).toFixed(2)}</span>. <span>Το επίδομα τηλεφώνου δεν έχει Κοινωνικές Ασφαλίσεις· φόρος και ΓεΣΥ σύμφωνα με τις Ρυθμίσεις → Μισθοδοσία. Τα καύσιμα φορολογούνται κανονικά.</span> <span>Με 13ο μισθό ο φόρος μοιράζεται σε 13 δόσεις και ο εργοδότης κρατά πρόβλεψη 13ου κάθε μήνα.</span></p>
          {err && <p className="text-sm text-signal-danger">{err}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-stone-line px-6 py-4"><button type="button" className="btn-ghost" onClick={onClose}>Ακύρωση</button><button type="button" className="btn-primary" disabled={pending} onClick={save}>{pending ? 'Αποθήκευση…' : 'Αποθήκευση'}</button></div>
      </div>
    </div>
  );
}

const EARN_IN: [keyof SlipInputs, string][] = [['thirteenthAdjustment', '13th Adjustm'], ['otherEarnings', 'Other Earn'], ['basicArrears', 'Basic Arr.'], ['thirteenthSalary', '13Th Sal.'], ['annualHoliday', 'Annual Hol'], ['utilities', 'Utilities'], ['bonus', 'Perf.Bonus'], ['commission', 'Commission'], ['bikCar', '+BIK Car']];
const DED_IN: [keyof SlipInputs, string][] = [['advances', 'Advances'], ['otherDeductions', 'Other Ded.'], ['loan', 'Prf.Loan'], ['rent', 'Rent']];

/** Επεξεργασία πρόχειρου εκκαθαριστικού: όλες οι γραμμές του δείγματος, ώρες / μέρες και ημερομηνία πληρωμής. */
function SlipDialog({ s, onClose, onDone }: { s: PayrollSlip; onClose: () => void; onDone: (t: string) => void }) {
  const init = (s.b.inputs ?? {}) as SlipInputs;
  const [v, setV] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    for (const [k] of [...EARN_IN, ...DED_IN]) o[k] = init[k] != null ? String(init[k]) : '';
    o.generalAccident = init.generalAccident != null ? String(init.generalAccident) : '';
    o.taxOverride = init.taxOverride != null ? String(init.taxOverride) : '';
    o.basicOverride = init.basicOverride != null ? String(init.basicOverride) : '';
    return o;
  });
  const [tx, setTx] = useState<Record<string, string>>(() => Object.fromEntries(TRANSACTION_LINES.map(([k]) => [k, s.b.tx?.[k] != null ? String(s.b.tx[k]) : ''])));
  const [payDate, setPayDate] = useState(s.paymentDate ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const n = (x: string) => { const y = Number(String(x).replace(',', '.')); return x.trim() === '' || !Number.isFinite(y) ? undefined : y; };
  const autoCom = Number(s.b.commissionAuto ?? 0);
  const manualCom = n(v.commission ?? '');
  const comDiffers = manualCom !== undefined && manualCom > 0 && Math.abs(manualCom - autoCom) >= 0.01;
  const field = (k: string, label: string, ph = '0,00') => <label key={k} className="block"><span className="mb-1 block text-[11px] font-semibold text-charcoal-600" data-no-tr>{label}</span><input className="input h-9 py-1 text-[13px] tabular-nums" inputMode="decimal" placeholder={ph} value={v[k] ?? ''} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} /></label>;
  const save = () => start(async () => {
    const inputs: SlipInputs = { tx: {} };
    for (const [k] of [...EARN_IN, ...DED_IN]) { const x = n(v[k]); if (x) (inputs as any)[k] = x; }
    if (n(v.commission) === 0) inputs.commission = 0;
    const ga = n(v.generalAccident); if (ga) inputs.generalAccident = ga;
    const to = n(v.taxOverride); if (to !== undefined) inputs.taxOverride = to;
    const bo = n(v.basicOverride); if (bo) inputs.basicOverride = bo;
    for (const [k] of TRANSACTION_LINES) { const x = n(tx[k]); if (x !== undefined) inputs.tx![k] = x; }
    const r = await updatePayslip(s.id, { inputs, paymentDate: payDate || null });
    if (r.ok) onDone(`Το εκκαθαριστικό του/της ${s.employee} ενημερώθηκε.`); else setErr(r.error);
  });
  const sec = 'mb-2 text-[12px] font-semibold uppercase tracking-wide text-forest';
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-charcoal/30 sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-t-2xl bg-white shadow-overlay sm:rounded-2xl" onClick={(ev) => ev.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-stone-line px-6 py-4"><h3 className="text-xl"><span>Επεξεργασία εκκαθαριστικού</span> · <em className="text-forest" data-no-tr>{s.employee}</em></h3><button type="button" onClick={onClose} aria-label="Κλείσιμο"><X size={18} /></button></div>
        <div className="space-y-5 overflow-y-auto px-6 py-5">
          <p className="text-[13px] text-charcoal-600">Συμπληρώστε μόνο ό,τι αλλάζει αυτόν τον μήνα. Οι Κοινωνικές Ασφαλίσεις, το ΓεΣΥ, τα Ταμεία και ο φόρος ξαναϋπολογίζονται αυτόματα.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="mb-1 block text-[11px] font-semibold text-charcoal-600">Ημ. πληρωμής</span><input type="date" className="input h-9 py-1 text-[13px]" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></label>
            {field('basicOverride', 'Basic (αλλαγή μόνο αυτόν τον μήνα)', String(s.b.baseGross ?? ''))}
            {field('taxOverride', 'Tax-1 (χειροκίνητα)', 'αυτόματο')}
          </div>
          <div className="rounded-xl border border-forest/25 bg-forest/[0.05] p-3">
            <p className={sec}>Commission — <span>προμήθειες πωλήσεων του μήνα</span></p>
            <div className="grid items-end gap-3 sm:grid-cols-3">
              <div><p className="text-[11px] font-semibold text-charcoal-600">Αυτόματα από τις πωλήσεις</p><p className="text-lg font-bold tabular-nums text-forest">{money(autoCom)}</p></div>
              {field('commission', 'Commission (αλλαγή χειροκίνητα)', 'αυτόματο')}
              <p className="text-[12px] text-charcoal-600">Αφήστε το κενό για να μπει αυτόματα το ποσό των πωλήσεων.</p>
            </div>
            {comDiffers && (
              <p className="mt-3 flex items-start gap-2 rounded-lg border border-signal-warning/40 bg-amber-50 px-3 py-2 text-[13px] text-charcoal" role="alert">
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-signal-warning" />
                <span><span>Το χειροκίνητο ποσό διαφέρει από το αυτόματο των πωλήσεων</span> (<span className="tabular-nums">{money(autoCom)}</span>). <span>Θα πληρωθεί το χειροκίνητο ποσό και οι προμήθειες του μήνα θα σημειωθούν ως εξοφλημένες με αυτό το εκκαθαριστικό — δεν θα ξαναμπούν τον επόμενο μήνα.</span></span>
              </p>
            )}
            {manualCom === 0 && autoCom > 0 && <p className="mt-3 text-[12px] text-charcoal-600">Με 0 οι προμήθειες δεν πληρώνονται αυτόν τον μήνα και μεταφέρονται στον επόμενο.</p>}
          </div>
          <div><p className={sec}>Earnings</p><div className="grid gap-3 sm:grid-cols-3">{EARN_IN.filter(([k]) => k !== 'commission').map(([k, l]) => field(k, l))}</div></div>
          <div><p className={sec}>Deductions</p><div className="grid gap-3 sm:grid-cols-4">{DED_IN.map(([k, l]) => field(k, l))}</div></div>
          <div><p className={sec}>Contributions</p><div className="grid gap-3 sm:grid-cols-3">{field('generalAccident', 'Gen.Acc.')}</div></div>
          <div><p className={sec}>Transactions</p><div className="grid gap-3 sm:grid-cols-4">{TRANSACTION_LINES.map(([k, l]) => <label key={k} className="block"><span className="mb-1 block text-[11px] font-semibold text-charcoal-600" data-no-tr>{l}</span><input className="input h-9 py-1 text-[13px] tabular-nums" inputMode="decimal" placeholder="0" value={tx[k] ?? ''} onChange={(e) => setTx((x) => ({ ...x, [k]: e.target.value }))} /></label>)}</div></div>
          {err && <p className="text-sm text-signal-danger">{err}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-stone-line px-6 py-4"><button type="button" className="btn-ghost" onClick={onClose}>Ακύρωση</button><button type="button" className="btn-primary" disabled={pending} onClick={save}>{pending ? 'Αποθήκευση…' : 'Αποθήκευση & επανυπολογισμός'}</button></div>
      </div>
    </div>
  );
}

/** Πλήρες προφίλ μισθοδοσίας υπαλλήλου (παράθυρο από τη Μισθοδοσία). */
function ProfileDialog({ e, slips, onClose, onEdit }: { e: PayrollEmployee; slips: PayrollSlip[]; onClose: () => void; onEdit?: () => void; onPdf?: (id: string) => void }) {
  const tag = DATE_TAG[currentLocale().lang];
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-charcoal/30 sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col rounded-t-2xl bg-white shadow-overlay sm:rounded-2xl" onClick={(ev) => ev.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-stone-line px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full icon-tile text-[14px] font-semibold" data-no-tr>{e.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>
            <div><h3 className="text-xl" data-no-tr>{e.name}</h3><p className="text-[13px] text-charcoal-600"><span data-no-tr>{e.jobTitle ?? ''}</span>{e.jobTitle ? ' · ' : ''}<span>{e.role}</span>{e.employmentStart && <> · <span>Από</span> <span>{new Date(e.employmentStart).toLocaleDateString(tag)}</span></>}</p></div>
          </div>
          <span className="flex items-center gap-2"><a href={`/hr/employees/${e.id}`} className="btn-secondary h-9 text-[13px]">Πλήρες προφίλ</a>{onEdit && <button type="button" onClick={onEdit} className="btn-secondary h-9 text-[13px]"><Pencil size={14} /> Στοιχεία</button>}<button type="button" onClick={onClose} aria-label="Κλείσιμο"><X size={18} /></button></span>
        </div>
        <div className="overflow-y-auto px-6 py-5"><EmployeePayrollView e={e} slips={slips} /></div>
      </div>
    </div>
  );
}

/** Μισθός, αυξήσεις, εκκαθαριστικά και σύνολα ανά έτος ενός υπαλλήλου. */
export function EmployeePayrollView({ e, slips }: { e: PayrollEmployee; slips: PayrollSlip[] }) {
  const [, start] = useTransition();
  const onPdf = (id: string) => start(async () => { const u = await payslipPdfUrl(id); if (u) window.location.href = u; });
  const years = Array.from(new Set(slips.map((x) => x.period.slice(0, 4)))).sort().reverse();
  const [year, setYear] = useState(years[0] ?? String(new Date().getFullYear()));
  const list = slips.filter((x) => x.period.startsWith(year)).sort((a, b) => b.period.localeCompare(a.period));
  const sum = (k: string) => list.reduce((a, r) => a + Number(r.b[k] ?? 0), 0);
  const hist = [...e.history].sort((a, b) => a.from.localeCompare(b.from));
  const tag = DATE_TAG[currentLocale().lang];
  const kpi = (l: string, v: string, hi?: boolean) => <div className={`rounded-xl border px-3 py-2 ${hi ? 'border-forest/30 bg-forest/10' : 'border-stone-line bg-stone-50'}`}><p className={`text-[11px] uppercase tracking-wide ${hi ? 'text-forest' : 'text-charcoal-600'}`}>{l}</p><p className={`text-[15px] font-semibold tabular-nums ${hi ? 'text-forest' : 'text-charcoal'}`}>{v}</p></div>;
  return (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {kpi('Τρέχων μισθός', e.agreedSalary ? formatCurrency(e.agreedSalary) : '—')}
            {kpi(`Μικτά ${year}`, formatCurrency(sum('grossPay')))}
            {kpi(`Καθαρά ${year}`, formatCurrency(sum('netPayable')), true)}
            {kpi(`Κόστος εργοδότη ${year}`, formatCurrency(sum('employerCost')))}
          </div>

          <div>
            <p className="mb-2 flex items-center gap-1.5 font-semibold text-charcoal"><TrendingUp size={15} className="text-forest" /> Ιστορικό μισθού</p>
            {hist.length === 0 ? <p className="text-sm text-charcoal-600">Δεν έχει καταγραφεί μισθός.</p> : (
              <div className="overflow-x-auto rounded-xl border border-stone-line"><table className="o-table">
                <thead className="bg-forest/[0.06]"><tr><th>Από</th><th className="text-right">Μισθός</th><th>Βάση</th><th className="text-right">Αλλαγή</th><th>Σημείωση</th></tr></thead>
                <tbody>{hist.map((h, i) => { const prev = hist[i - 1]; const pct = prev && prev.salary ? ((h.salary - prev.salary) / prev.salary) * 100 : null; return (
                  <tr key={h.id}><td className="tabular-nums">{new Date(h.from).toLocaleDateString(tag)}</td><td className="text-right font-semibold tabular-nums">{formatCurrency(h.salary)}</td><td>{h.basis === 'net' ? 'Καθαρός μισθός' : 'Μικτός μισθός'}</td>
                    <td className={`text-right tabular-nums ${pct == null ? '' : pct >= 0 ? 'text-forest' : 'text-signal-danger'}`}>{pct == null ? '—' : `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`}</td><td>{h.note ?? ''}</td></tr>
                ); })}</tbody>
              </table></div>
            )}
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="font-semibold text-charcoal">Εκκαθαριστικά & πληρωμές</p>
              {years.length > 0 && <PopSelect width="w-[100px]" ariaLabel="Έτος" value={year} onChange={setYear} options={years.map((y) => [y, y] as [string, string])} />}</div>
            {list.length === 0 ? <p className="text-sm text-charcoal-600">Δεν υπάρχουν εκκαθαριστικά για αυτό το έτος.</p> : (
              <div className="overflow-x-auto rounded-xl border border-stone-line"><table className="o-table">
                <thead className="bg-forest/[0.06]"><tr><th>Μήνας</th><th>Πληρωμή</th><th className="text-right">Μικτά</th><th className="text-right">Αποκοπές</th><th className="text-right">Καθαρά</th><th className="text-right">Κόστος εργοδότη</th><th>Κατάσταση</th><th /></tr></thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id}><td className="o-strong capitalize">{monthName(r.period)}</td><td className="tabular-nums">{r.paymentDate ? new Date(r.paymentDate).toLocaleDateString(tag) : '—'}</td>
                      <td className="text-right tabular-nums">{money(r.b.grossPay)}</td><td className="text-right tabular-nums">{money(Number(r.b.totalDeductions ?? 0) + Number(r.b.advances ?? 0))}</td><td className="text-right font-semibold tabular-nums">{money(r.b.netPayable)}</td><td className="text-right tabular-nums">{money(r.b.employerCost)}</td>
                      <td><StatusPill tone={toneFor(r.status)} dot>{PAYSLIP_STATUS[r.status] ?? r.status}</StatusPill></td>
                      <td className="text-right"><span className="inline-flex gap-0.5"><a href={`/payslips/${r.id}`} target="_blank" rel="noopener noreferrer" title="Προβολή" aria-label="Προβολή" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-forest/10 hover:text-forest"><FileText size={15} /></a><button type="button" onClick={() => onPdf(r.id)} title="PDF" aria-label="PDF" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-forest/10 hover:text-forest"><Download size={15} /></button></span></td></tr>
                  ))}
                  <tr className="bg-forest/[0.08] font-semibold"><td>Σύνολο</td><td /><td className="text-right tabular-nums">{money(sum('grossPay'))}</td><td className="text-right tabular-nums">{money(sum('totalDeductions') + sum('advances'))}</td><td className="text-right tabular-nums">{money(sum('netPayable'))}</td><td className="text-right tabular-nums">{money(sum('employerCost'))}</td><td /><td /></tr>
                </tbody>
              </table></div>
            )}
          </div>
        </div>
  );
}
