'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Columns3, Search, X, Pencil, FileText, IdCard, Upload, Users, UserMinus, CalendarClock, Plane, Phone, Mail, LayoutGrid, List, Trash2, CalendarOff, CalendarDays } from 'lucide-react';
import { PopSelect } from '@/components/ui/PopSelect';
import { StatusPill } from '@/components/ui/StatusPill';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { Pager } from '@/components/ui/SidePanel';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { getDocumentUrl } from '@/app/actions/storage';
import { getEmployeeDocUploadUrl, recordEmployeeDoc } from '@/app/actions/hr-docs';
import { saveEmployeeRecord, type EmployeeRecordInput } from '@/app/actions/employees';
import { DOC_KIND_EL, EMPLOYMENT_TYPES, EMPLOYMENT_TYPE_EL, EMPTY_HR, isTerminated, isPayrollEmployee, type EmployeeDoc, type EmployeeHr, type StaffStats } from '@/lib/staff-shared';
import { DATE_TAG, currentLocale } from '@/lib/locale-shared';
import { formatCurrency } from '@/lib/format';

export interface EmployeeRowIn { id: string; full_name: string | null; role: string; is_active: boolean; email?: string | null; hr?: EmployeeHr; roleLabel: string; self: boolean; mustChangePassword?: boolean; stats?: StaffStats }

const ddmmyyyy = (iso: string | null | undefined) => { if (!iso) return '—'; const d = iso.slice(0, 10).split('-'); return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : '—'; };
const COLS: [string, string][] = [
  ['job', 'Θέση'], ['dept', 'Τμήμα'], ['email', 'E-mail'], ['mobile', 'Κινητό'], ['role', 'Ρόλος'], ['type', 'Απασχόληση'],
  ['start', 'Πρώτη μέρα'], ['end', 'Τερματισμός'], ['contract', 'Σύμβαση'], ['status', 'Κατάσταση'],
  ['dob', 'Ημ. γέννησης'], ['nationality', 'Υπηκοότητα'], ['idp', 'Ταυτότητα / Διαβατήριο'], ['si', 'Κοιν. ασφαλίσεις'], ['address', 'Διεύθυνση'], ['salary', 'Μισθός'], ['docs', 'Έγγραφα'],
];
const DEFAULT_COLS = ['job', 'dept', 'email', 'mobile', 'role', 'start', 'end', 'contract', 'status'];
const LS = 'oramira:staff-cols-v1';
const iconBtn = 'flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 transition hover:bg-stone-100 hover:text-charcoal';

/**
 * Staff → Υπάλληλοι, όπως οι Πελάτες στο FitnessCRM: οργανωμένος πίνακας με
 * στήλες που διαλέγετε (πρώτη μέρα, τερματισμός, σύμβαση, προσωπικά στοιχεία…),
 * γρήγορη προβολή με όλα τα στοιχεία και τα έγγραφα, και επεξεργασία καρτέλας.
 */
export function EmployeesPanel({ rows, actions, toolbar, canEdit, canEditDocs, msg, roleChoice, onDelete }: {
  onDelete?: (id: string) => void;
  /** Αλλαγή ρόλου από τον πίνακα (drop down στη στήλη «Ρόλος»). */
  roleChoice?: { options: [string, string][]; value: (id: string) => string; onChange: (id: string, v: string) => void; disabled?: boolean };
  rows: EmployeeRowIn[]; actions: (id: string) => React.ReactNode; toolbar?: React.ReactNode; canEdit: boolean; canEditDocs: boolean; msg?: React.ReactNode;
}) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'active' | 'terminated' | 'inactive' | 'expiring' | 'leave' | ''>('active');
  const [dept, setDept] = useState('');
  const [role, setRole] = useState('');
  const [kind, setKind] = useState<'' | 'employee' | 'other'>('');
  const [per, setPer] = useState(25);
  const [pageNo, setPageNo] = useState(0);
  const [cols, setCols] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem(LS) ?? 'null'); if (Array.isArray(v)) return v; } catch { /* */ } return DEFAULT_COLS; });
  const [colsOpen, setColsOpen] = useState(false);
  const [mode, setModeS] = useState<'cards' | 'list'>(() => { try { return localStorage.getItem(LS + ':mode') === 'list' ? 'list' : 'cards'; } catch { return 'cards'; } });
  const setMode = (m: 'cards' | 'list') => { setModeS(m); try { localStorage.setItem(LS + ':mode', m); } catch { /* */ } };
  const [view, setView] = useState<EmployeeRowIn | null>(null);
  const [edit, setEdit] = useState<EmployeeRowIn | null>(null);
  const has = (k: string) => cols.includes(k);
  const toggleCol = (k: string) => { const n = has(k) ? cols.filter((x) => x !== k) : [...cols, k]; setCols(n); try { localStorage.setItem(LS, JSON.stringify(n)); } catch { /* */ } };

  const depts = useMemo(() => [...new Set(rows.map((r) => r.hr?.department).filter(Boolean) as string[])].sort(), [rows]);
  const roles = useMemo(() => [...new Set(rows.map((r) => r.roleLabel))].sort(), [rows]);
  const today = new Date().toISOString().slice(0, 10);
  const in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const expiringSoon = (r: EmployeeRowIn) => !!r.hr?.contractExpiry && r.hr.contractExpiry >= today && r.hr.contractExpiry <= in30;
  const list = rows.filter((r) => {
    const hr = r.hr ?? EMPTY_HR;
    const term = isTerminated(hr);
    if (status === 'expiring' && !expiringSoon(r)) return false;
    if (status === 'leave' && !hr.onLeaveToday) return false;
    if (status === 'active' && (term || !r.is_active)) return false;
    if (status === 'terminated' && !term) return false;
    if (status === 'inactive' && r.is_active) return false;
    if (dept && hr.department !== dept) return false;
    if (role && r.roleLabel !== role) return false;
    if (kind === 'employee' && !isPayrollEmployee(hr.employmentType)) return false;
    if (kind === 'other' && isPayrollEmployee(hr.employmentType)) return false;
    const t = q.trim().toLowerCase();
    return !t || [r.full_name, r.email, hr.phone, hr.jobTitle, hr.department, hr.idPassport].some((x) => (x ?? '').toLowerCase().includes(t));
  }).sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? '', 'el'));
  const pages = Math.max(1, Math.ceil(list.length / per));
  const pg = Math.min(pageNo, pages - 1);
  const page = list.slice(pg * per, pg * per + per);

  const activeN = rows.filter((r) => r.is_active && !isTerminated(r.hr ?? EMPTY_HR)).length;
  const terminatedN = rows.filter((r) => isTerminated(r.hr ?? EMPTY_HR)).length;
  const empN = rows.filter((r) => r.is_active && isPayrollEmployee(r.hr?.employmentType)).length;
  const otherN = rows.filter((r) => r.is_active && !isPayrollEmployee(r.hr?.employmentType)).length;
  const expiringN = rows.filter(expiringSoon).length;
  const onLeave = rows.filter((r) => r.hr?.onLeaveToday).length;
  const chip = (on: boolean) => `inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors ${on ? 'border-forest bg-forest text-white' : 'border-stone-line text-charcoal hover:border-forest/30'}`;

  return (
    <div className="space-y-5">
      <div className="flex min-w-0 flex-col rounded-2xl border border-stone-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2 text-[14px] text-charcoal-600">
            <span>Προβάλλονται</span>
            <PopSelect ariaLabel="Εγγραφές ανά σελίδα" width="w-[72px]" value={String(per)} onChange={(v) => { setPer(Number(v)); setPageNo(0); }} options={[['10', '10'], ['25', '25'], ['50', '50'], ['100', '100']]} />
            <span>εγγραφές</span>
            <span className="inline-flex rounded-lg border border-stone-line bg-white p-0.5">
              {([['cards', LayoutGrid, 'Κάρτες'], ['list', List, 'Λίστα']] as const).map(([m, I, l]) => (
                <button key={m} type="button" onClick={() => setMode(m)} title={l} aria-label={l} className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[13px] ${mode === m ? 'bg-forest text-white' : 'text-charcoal-600 hover:bg-stone-100'}`}><I size={14} /> <span className="hidden sm:inline">{l}</span></button>
              ))}
            </span>
            {mode === 'list' && <div className="relative">
              <button type="button" onClick={() => setColsOpen((o) => !o)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-stone-100 px-2.5 text-[13px] font-medium text-charcoal transition-colors hover:bg-stone-200"><Columns3 size={14} /> Στήλες</button>
              {colsOpen && (
                <div className="anim-pop absolute left-0 top-[calc(100%+4px)] z-40 w-60 rounded-lg bg-white p-1 shadow-md ring-1 ring-charcoal/10">
                  {COLS.map(([k, l]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-charcoal hover:bg-stone-100">
                      <input type="checkbox" checked={has(k)} onChange={() => toggleCol(k)} /> {l}
                    </label>
                  ))}
                  <button type="button" onClick={() => { setCols(DEFAULT_COLS); try { localStorage.removeItem(LS); } catch { /* */ } }} className="mt-1 w-full border-t border-stone-line px-2 py-1.5 text-left text-sm text-charcoal hover:bg-stone-50">↺ Επαναφορά</button>
                </div>
              )}
            </div>}
            <span className="ml-auto flex flex-wrap gap-2">{toolbar}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { setStatus(status === 'active' ? '' : 'active'); setPageNo(0); }} className={chip(status === 'active')}><Users size={13} /> {activeN} ενεργοί</button>
            <button type="button" onClick={() => { setStatus(status === 'terminated' ? '' : 'terminated'); setPageNo(0); }} className={chip(status === 'terminated')}><UserMinus size={13} /> {terminatedN} τερματισμένοι</button>
            <button type="button" onClick={() => { setKind(kind === 'employee' ? '' : 'employee'); setPageNo(0); }} className={chip(kind === 'employee')} title="Μπαίνουν αυτόματα στο Team & HR και στη μισθοδοσία"><IdCard size={13} /> <span>{empN}</span> <span>υπάλληλοι</span></button>
            <button type="button" onClick={() => { setKind(kind === 'other' ? '' : 'other'); setPageNo(0); }} className={chip(kind === 'other')} title="Ιδιοκτήτες και εξωτερικοί συνεργάτες — χωρίς μισθοδοσία"><Users size={13} /> <span>{otherN}</span> <span>χωρίς μισθοδοσία</span></button>
            {onLeave > 0 && <button type="button" onClick={() => { setStatus(status === 'leave' ? '' : 'leave'); setPageNo(0); }} className={chip(status === 'leave')}><Plane size={13} /> {onLeave} σε άδεια σήμερα</button>}
            {expiringN > 0 && <button type="button" onClick={() => { setStatus(status === 'expiring' ? '' : 'expiring'); setPageNo(0); }} className={chip(status === 'expiring')}><CalendarClock size={13} /> {expiringN} συμβάσεις λήγουν σε 30 ημ.</button>}
            <PopSelect width="min-w-[140px]" ariaLabel="Κατάσταση" value={status} onChange={(v) => { setStatus(v as typeof status); setPageNo(0); }} options={[['', 'Όλοι'], ['active', 'Ενεργοί'], ['terminated', 'Τερματισμένοι'], ['inactive', 'Χωρίς πρόσβαση'], ['leave', 'Σε άδεια σήμερα'], ['expiring', 'Σύμβαση λήγει σύντομα']]} />
            {depts.length > 0 && <PopSelect searchable width="min-w-[140px]" ariaLabel="Τμήμα" value={dept} onChange={(v) => { setDept(v); setPageNo(0); }} options={[['', 'Όλα τα τμήματα'], ...depts.map((d) => [d, d] as [string, string])]} />}
            <PopSelect width="min-w-[140px]" ariaLabel="Ρόλος" value={role} onChange={(v) => { setRole(v); setPageNo(0); }} options={[['', 'Όλοι οι ρόλοι'], ...roles.map((r) => [r, r] as [string, string])]} />
            <label className="relative w-full sm:ml-auto sm:w-[220px]">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-charcoal-600/60" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setPageNo(0); }} placeholder="Όνομα, θέση, τηλέφωνο…" className="input h-8 py-1 pl-8 text-[13px]" />
            </label>
          </div>
          {msg}
        </div>
        {mode === 'cards' ? (
          <div className="border-t border-stone-line p-4 sm:p-5">
            {list.length === 0 ? <p className="py-10 text-center text-sm text-charcoal-600">Κανένας υπάλληλος με αυτά τα φίλτρα.</p> : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((r) => <StaffCard key={r.id} r={r} roleChoice={roleChoice} canEdit={canEdit} onView={() => setView(r)} onEdit={() => setEdit(r)} onDelete={onDelete && !r.self ? () => onDelete(r.id) : undefined} />)}
              </div>
            )}
          </div>
        ) : (<>

        <div className="overflow-x-auto border-t border-stone-line">
          <table className="o-table">
            <thead><tr>
              <th>Ονοματεπώνυμο</th>
              {COLS.filter(([k]) => has(k)).map(([k, l]) => <th key={k}>{l}</th>)}
              <th className="text-right">Ενέργειες</th>
            </tr></thead>
            <tbody>
              {page.map((r) => {
                const hr = r.hr ?? EMPTY_HR;
                const term = isTerminated(hr);
                return (
                  <tr key={r.id} onClick={() => setView(r)} className="cursor-pointer">
                    <td className="o-strong"><span className="block max-w-[180px] truncate" title={r.full_name ?? ''}><span data-no-tr>{r.full_name ?? '—'}</span>{r.self && <span className="ml-1 font-normal text-charcoal-600">(εσείς)</span>}</span></td>
                    {has('job') && <td><span className="block max-w-[150px] truncate">{hr.jobTitle || '—'}</span></td>}
                    {has('dept') && <td>{hr.department || '—'}</td>}
                    {has('email') && <td data-no-tr><span className="block max-w-[180px] truncate" title={r.email ?? ''}>{r.email || '—'}</span></td>}
                    {has('mobile') && <td data-no-tr>{hr.phone || '—'}</td>}
                    {has('role') && <td onClick={roleChoice && !r.self ? (e) => e.stopPropagation() : undefined}>{roleChoice && !r.self
                      ? <PopSelect width="min-w-[160px]" ariaLabel="Ρόλος" value={roleChoice.value(r.id)} onChange={(v) => roleChoice.onChange(r.id, v)} options={roleChoice.options} />
                      : <StatusPill tone={r.role === 'owner' || r.role === 'admin' ? 'violet' : 'blue'}>{r.roleLabel}</StatusPill>}</td>}
                    {has('type') && <td>{hr.employmentType ? EMPLOYMENT_TYPE_EL[hr.employmentType] ?? hr.employmentType : '—'}</td>}
                    {has('start') && <td>{ddmmyyyy(hr.startDate)}</td>}
                    {has('end') && <td className={hr.endDate ? 'font-medium text-charcoal' : ''} title={hr.terminationReason ?? ''}>{ddmmyyyy(hr.endDate)}</td>}
                    {has('contract') && <td onClick={(e) => e.stopPropagation()}>{hr.contract ? <DocLink doc={hr.contract} label="Προβολή" /> : <span>—</span>}</td>}
                    {has('status') && <td><EmpStatus active={r.is_active} terminated={term} onLeave={hr.onLeaveToday} /></td>}
                    {has('dob') && <td>{ddmmyyyy(hr.dateOfBirth)}</td>}
                    {has('nationality') && <td>{hr.nationality || '—'}</td>}
                    {has('idp') && <td data-no-tr>{hr.idPassport || '—'}</td>}
                    {has('si') && <td data-no-tr>{hr.socialInsuranceNo || '—'}</td>}
                    {has('address') && <td><span className="block max-w-[180px] truncate" title={hr.address ?? ''}>{hr.address || '—'}</span></td>}
                    {has('salary') && <td>{hr.agreedSalary != null ? formatCurrency(hr.agreedSalary) : '—'}</td>}
                    {has('docs') && <td>{hr.docs.length}</td>}
                    <td onClick={(e) => e.stopPropagation()}>
                      <span className="flex justify-end gap-0.5">
                        <button type="button" onClick={() => setView(r)} title="Προβολή καρτέλας" aria-label="Προβολή καρτέλας" className={iconBtn}><IdCard size={15} /></button>
                        {canEdit && <button type="button" onClick={() => setEdit(r)} title="Επεξεργασία καρτέλας" aria-label="Επεξεργασία καρτέλας" className={iconBtn}><Pencil size={15} /></button>}
                        {actions(r.id)}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {list.length === 0 && <tr><td colSpan={20} className="py-10 text-center text-sm text-charcoal-600">Κανένας υπάλληλος με αυτά τα φίλτρα.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager from={list.length ? pg * per + 1 : 0} to={Math.min(list.length, pg * per + per)} total={list.length} page={pg} pages={pages} onPage={setPageNo} />
        </>)}
      </div>

      {view && <QuickView r={view} canEdit={canEdit} canEditDocs={canEditDocs} onClose={() => setView(null)} onEdit={() => { setEdit(view); setView(null); }} />}
      {edit && <EditDialog r={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function EmpStatus({ active, terminated, onLeave }: { active: boolean; terminated: boolean; onLeave: boolean }) {
  if (terminated) return <StatusPill tone="red" dot>Τερματισμένος</StatusPill>;
  if (!active) return <StatusPill tone="neutral" dot>Χωρίς πρόσβαση</StatusPill>;
  if (onLeave) return <StatusPill tone="amber" dot>Σε άδεια</StatusPill>;
  return <StatusPill tone="green" dot>Ενεργός</StatusPill>;
}

function DocLink({ doc, label }: { doc: EmployeeDoc; label?: string }) {
  const [pending, start] = useTransition();
  const open = () => start(async () => { try { const url = await getDocumentUrl(doc.bucket as any, doc.path); window.open(url, '_blank', 'noopener'); } catch { alert('Το έγγραφο δεν άνοιξε.'); } });
  return <button type="button" disabled={pending} onClick={open} className="inline-flex items-center gap-1 rounded-full border border-forest/30 px-2 py-0.5 text-[11px] font-medium text-forest transition-colors hover:bg-forest/[0.06]"><FileText size={12} /> {pending ? '…' : label ?? doc.title}</button>;
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal-600">{label}</p><p className="mt-0.5 break-words text-[14px] text-charcoal">{value || '—'}</p></div>;
}

function QuickView({ r, canEdit, canEditDocs, onClose, onEdit }: { r: EmployeeRowIn; canEdit: boolean; canEditDocs: boolean; onClose: () => void; onEdit: () => void }) {
  const hr = r.hr ?? EMPTY_HR;
  const term = isTerminated(hr);
  const router = useRouter();
  const [kind, setKind] = useState('contract');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setErr(null);
    const sb = createSupabaseBrowserClient();
    for (const f of Array.from(files)) {
      const u = await getEmployeeDocUploadUrl(r.id, f.name, f.size);
      if (!u.ok) { setErr(u.error); continue; }
      const { error } = await sb.storage.from(u.bucket).uploadToSignedUrl(u.path, u.token, f, { contentType: f.type || undefined });
      if (error) { setErr(error.message); continue; }
      const res = await recordEmployeeDoc({ profileId: r.id, path: u.path, title: f.name, kind });
      if (!res.ok) setErr(res.error);
    }
    setBusy(false);
    if (file.current) file.current.value = '';
    router.refresh();
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div className="anim-fade absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="anim-pop relative flex h-full w-full max-w-[520px] flex-col overflow-y-auto bg-white shadow-overlay">
        <div className="flex items-start justify-between gap-3 border-b border-stone-line p-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-forest/[0.09] text-[15px] font-semibold text-forest">{(r.full_name ?? '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}</span>
            <div className="min-w-0">
              <p className="truncate text-[18px] font-semibold text-charcoal" data-no-tr>{r.full_name ?? '—'}</p>
              <p className="flex flex-wrap gap-x-1.5 text-[13px] text-charcoal-600">{[hr.jobTitle, hr.department, r.roleLabel].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && <span className="mr-1.5 opacity-60">·</span>}<span>{x}</span></span>)}</p>
              <div className="mt-1"><EmpStatus active={r.is_active} terminated={term} onLeave={hr.onLeaveToday} /></div>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Κλείσιμο" className={iconBtn}><X size={17} /></button>
        </div>
        <div className="space-y-5 p-5">
          <div className="flex flex-wrap gap-2">
            {hr.phone && <a href={`tel:${hr.phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-stone-line px-3 text-[13px] text-charcoal hover:border-forest/30"><Phone size={14} /> Κλήση</a>}
            {r.email && <a href={`mailto:${r.email}`} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-stone-line px-3 text-[13px] text-charcoal hover:border-forest/30"><Mail size={14} /> Email</a>}
            {canEdit && <button type="button" onClick={onEdit} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-forest px-3 text-[13px] font-medium text-white hover:bg-forest/90"><Pencil size={14} /> Επεξεργασία</button>}
          </div>
          <Section title="Εργασία">
            <Info label="Πρώτη μέρα" value={ddmmyyyy(hr.startDate)} />
            <Info label="Τερματισμός" value={ddmmyyyy(hr.endDate)} />
            <Info label="Απασχόληση" value={hr.employmentType ? EMPLOYMENT_TYPE_EL[hr.employmentType] ?? hr.employmentType : null} />
            <Info label="Λήξη σύμβασης" value={hr.contractExpiry ? ddmmyyyy(hr.contractExpiry) : null} />
            <Info label="Μισθός" value={hr.agreedSalary != null ? `${formatCurrency(hr.agreedSalary)}${hr.salaryFrequency ? ` · ${hr.salaryFrequency === 'monthly' ? 'μηνιαίος' : hr.salaryFrequency === 'weekly' ? 'εβδομαδιαίος' : hr.salaryFrequency}` : ''}` : null} />
            <Info label="Στο σύστημα από" value={ddmmyyyy(hr.createdAt)} />
            {hr.endDate && <div className="col-span-2"><Info label="Λόγος τερματισμού" value={hr.terminationReason} /></div>}
          </Section>
          <Section title="Προσωπικά στοιχεία">
            <Info label="E-mail εργασίας" value={r.email} />
            <Info label="Προσωπικό e-mail" value={hr.personalEmail} />
            <Info label="Κινητό" value={hr.phone} />
            <Info label="Ημ. γέννησης" value={hr.dateOfBirth ? ddmmyyyy(hr.dateOfBirth) : null} />
            <Info label="Υπηκοότητα" value={hr.nationality} />
            <Info label="Ταυτότητα / Διαβατήριο" value={hr.idPassport} />
            <Info label="Κοιν. ασφαλίσεις" value={hr.socialInsuranceNo} />
            <Info label="Επαφή έκτακτης ανάγκης" value={hr.emergencyContact} />
            <div className="col-span-2"><Info label="Διεύθυνση" value={hr.address} /></div>
          </Section>
          <div className="rounded-xl border border-stone-line p-4">
            <p className="mb-3 text-[15px] font-semibold text-charcoal">Έγγραφα ({hr.docs.length})</p>
            {hr.docs.length === 0 ? <p className="text-[13px] text-charcoal-600">Δεν έχει ανέβει κανένα έγγραφο.</p> : (
              <ul className="divide-y divide-stone-line">
                {hr.docs.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 py-2 text-[13px]">
                    <span className="min-w-0"><span className="block truncate font-medium text-charcoal" data-no-tr>{d.title}</span><span className="text-charcoal-600">{DOC_KIND_EL[d.kind] ?? d.kind} · {ddmmyyyy(d.createdAt)}{d.expires ? ` · λήξη ${ddmmyyyy(d.expires)}` : ''}</span></span>
                    <DocLink doc={d} label="Προβολή" />
                  </li>
                ))}
              </ul>
            )}
            {canEditDocs && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-line pt-3">
                <PopSelect width="min-w-[170px]" ariaLabel="Τύπος εγγράφου" value={kind} onChange={setKind} options={Object.entries(DOC_KIND_EL) as [string, string][]} />
                <input ref={file} type="file" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
                <button type="button" disabled={busy} onClick={() => file.current?.click()} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-stone-line px-3 text-[13px] text-charcoal hover:border-forest/30"><Upload size={14} /> {busy ? 'Ανέβασμα…' : 'Ανέβασμα'}</button>
                {err && <p className="w-full text-[13px] text-signal-danger">{err}</p>}
              </div>
            )}
          </div>
          {hr.hrNotes && <div className="rounded-xl border border-stone-line p-4"><p className="mb-1 text-[15px] font-semibold text-charcoal">Σημειώσεις HR</p><p className="whitespace-pre-wrap text-[14px] text-charcoal">{hr.hrNotes}</p></div>}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-xl border border-stone-line p-4"><p className="mb-3 text-[15px] font-semibold text-charcoal">{title}</p><div className="grid grid-cols-2 gap-x-4 gap-y-3">{children}</div></div>;
}

function EditDialog({ r, onClose }: { r: EmployeeRowIn; onClose: () => void }) {
  const hr = r.hr ?? EMPTY_HR;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState<EmployeeRecordInput>({
    fullName: r.full_name ?? '', jobTitle: hr.jobTitle ?? '', department: hr.department ?? '', phone: hr.phone ?? '', personalEmail: hr.personalEmail ?? '',
    employmentType: hr.employmentType ?? '', startDate: hr.startDate ?? '', endDate: hr.endDate ?? '', terminationReason: hr.terminationReason ?? '',
    dateOfBirth: hr.dateOfBirth ?? '', nationality: hr.nationality ?? '', idPassport: hr.idPassport ?? '', socialInsuranceNo: hr.socialInsuranceNo ?? '',
    address: hr.address ?? '', emergencyContact: hr.emergencyContact ?? '', agreedSalary: hr.agreedSalary != null ? String(hr.agreedSalary) : '', salaryFrequency: hr.salaryFrequency ?? 'monthly', hrNotes: hr.hrNotes ?? '',
  });
  const set = (k: keyof EmployeeRecordInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = () => start(async () => { const res = await saveEmployeeRecord(r.id, f); if (!res.ok) { setErr(res.error); return; } router.refresh(); onClose(); });
  const lbl = 'mb-1 block text-[12px] font-semibold uppercase tracking-wide text-charcoal-600';
  const field = (k: keyof EmployeeRecordInput, label: string, type = 'text', span = false) => (
    <label className={`block ${span ? 'sm:col-span-2' : ''}`}><span className={lbl}>{label}</span><input type={type} className="input text-sm" value={(f[k] as string) ?? ''} onChange={set(k)} /></label>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4" role="dialog" aria-modal="true">
      <div className="anim-zoom my-6 w-full max-w-2xl rounded-2xl bg-white shadow-overlay">
        <div className="flex items-center justify-between border-b border-stone-line px-5 py-4">
          <p className="text-[17px] font-semibold text-charcoal">Καρτέλα υπαλλήλου · <span data-no-tr>{r.full_name}</span></p>
          <button type="button" onClick={onClose} aria-label="Κλείσιμο" className={iconBtn}><X size={17} /></button>
        </div>
        <div className="space-y-5 p-5">
          <div>
            <p className="mb-2 text-[14px] font-semibold text-charcoal">Εργασία</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {field('fullName', 'Ονοματεπώνυμο', 'text', true)}
              {field('jobTitle', 'Θέση')}
              {field('department', 'Τμήμα')}
              <div><span className={lbl}>Απασχόληση</span><PopSelect width="w-full" value={f.employmentType ?? ''} onChange={(v) => setF((x) => ({ ...x, employmentType: v }))} options={[['', '—'], ...EMPLOYMENT_TYPES]} /></div>
              {field('startDate', 'Πρώτη μέρα εργασίας', 'date')}
              {field('agreedSalary', 'Μισθός (€)')}
              <div><span className={lbl}>Συχνότητα μισθού</span><PopSelect width="w-full" value={f.salaryFrequency ?? ''} onChange={(v) => setF((x) => ({ ...x, salaryFrequency: v }))} options={[['monthly', 'Μηνιαίος'], ['biweekly', 'Ανά 2 εβδομάδες'], ['weekly', 'Εβδομαδιαίος'], ['hourly', 'Ωριαίος']]} /></div>
            </div>
          </div>
          <div className="rounded-xl border border-stone-line bg-stone-50/60 p-4">
            <p className="mb-2 text-[14px] font-semibold text-charcoal">Τερματισμός εργασίας</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {field('endDate', 'Τελευταία μέρα', 'date')}
              <label className="block sm:col-span-2"><span className={lbl}>Λόγος</span><textarea rows={2} className="input text-sm" value={f.terminationReason ?? ''} onChange={set('terminationReason')} placeholder="π.χ. παραίτηση, λήξη σύμβασης…" /></label>
            </div>
            <p className="mt-2 text-[12px] text-charcoal-600">Αφήστε κενό όσο ο υπάλληλος δουλεύει. Για να κλείσει και η πρόσβασή του στην πλατφόρμα, χρησιμοποιήστε την «Απενεργοποίηση».</p>
          </div>
          <div>
            <p className="mb-2 text-[14px] font-semibold text-charcoal">Προσωπικά στοιχεία</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="block"><span className={lbl}>Κινητό</span><PhoneInput value={(f.phone as string) ?? ''} onChange={(v) => setF((x) => ({ ...x, phone: v }))} /></div>
              {field('personalEmail', 'Προσωπικό e-mail', 'email')}
              {field('dateOfBirth', 'Ημ. γέννησης', 'date')}
              {field('nationality', 'Υπηκοότητα')}
              {field('idPassport', 'Ταυτότητα / Διαβατήριο')}
              {field('socialInsuranceNo', 'Αρ. κοιν. ασφαλίσεων')}
              {field('address', 'Διεύθυνση', 'text', true)}
              {field('emergencyContact', 'Επαφή έκτακτης ανάγκης', 'text', true)}
              <label className="block sm:col-span-2"><span className={lbl}>Σημειώσεις HR</span><textarea rows={3} className="input text-sm" value={f.hrNotes ?? ''} onChange={set('hrNotes')} /></label>
            </div>
          </div>
          {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-signal-danger">{err}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-stone-line px-5 py-4">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-[10px] border border-stone-line px-4 text-[14px] text-charcoal hover:border-forest/30">Άκυρο</button>
          <button type="button" disabled={pending} onClick={save} className="inline-flex h-9 items-center rounded-[10px] bg-forest px-4 text-[14px] font-medium text-white hover:bg-forest/90">{pending ? 'Αποθήκευση…' : 'Αποθήκευση'}</button>
        </div>
      </div>
    </div>
  );
}

const fmtDT = (iso: string) => { try { return new Date(iso).toLocaleString(DATE_TAG[currentLocale().lang], { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; } };

/** Κάρτα υπαλλήλου, όπως το Staff του FitnessCRM. */
function StaffCard({ r, roleChoice, canEdit, onView, onEdit, onDelete }: {
  r: EmployeeRowIn; canEdit: boolean; onView: () => void; onEdit: () => void; onDelete?: () => void;
  roleChoice?: { options: [string, string][]; value: (id: string) => string; onChange: (id: string, v: string) => void };
}) {
  const s = r.stats;
  const hr = r.hr ?? EMPTY_HR;
  const initials = (r.full_name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  const stat = (label: string, value: React.ReactNode) => <div><p className="text-[12.5px] text-charcoal-600">{label}</p><p className="text-[15px] font-semibold tabular-nums text-charcoal">{value}</p></div>;
  return (
    <div className="flex flex-col rounded-2xl border border-stone-line bg-white p-5 transition-shadow hover:shadow-[0_2px_10px_rgba(0,0,0,0.05)]">
      <div className="flex items-start gap-3">
        <button type="button" onClick={onView} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-forest text-[15px] font-semibold text-white" data-no-tr>{initials}</button>
        <button type="button" onClick={onView} className="min-w-0 flex-1 text-left">
          <p className="text-[16px] font-semibold leading-snug text-charcoal"><span data-no-tr>{r.full_name ?? '—'}</span>{r.self && <span className="ml-1 text-[13px] font-normal text-charcoal-600">(εσείς)</span>}</p>
          {hr.jobTitle && <p className="truncate text-[12.5px] text-charcoal-600" data-no-tr>{hr.jobTitle}</p>}
          <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${isPayrollEmployee(hr.employmentType) ? 'bg-forest/10 text-forest' : 'bg-stone-100 text-charcoal-600'}`}>{isPayrollEmployee(hr.employmentType) ? 'Υπάλληλος · μισθοδοσία' : (EMPLOYMENT_TYPE_EL[hr.employmentType ?? ''] ?? 'Χωρίς μισθοδοσία')}</span>
        </button>
        {roleChoice && !r.self
          ? <PopSelect width="min-w-[130px]" ariaLabel="Ρόλος" value={roleChoice.value(r.id)} onChange={(v) => roleChoice.onChange(r.id, v)} options={roleChoice.options} />
          : <span className="shrink-0 rounded-full border border-stone-line px-2.5 py-0.5 text-[12.5px] font-medium text-charcoal">{r.roleLabel}</span>}
      </div>
      <div className="mt-4 flex items-baseline gap-2">
        <span className="text-[30px] font-semibold leading-none tabular-nums text-charcoal">{s?.upcomingViewings ?? 0}</span>
        <span className="text-[13px] text-charcoal-600">επερχόμενες προβολές</span>
      </div>
      <Link href="/sales/activities" className="mt-3 inline-flex w-fit items-center rounded-lg border border-stone-line px-3 py-1.5 text-[13px] font-medium text-charcoal hover:border-forest/30">Προβολή ραντεβού</Link>
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
        {stat('Ανοιχτά leads', s?.openLeads ?? 0)}
        {stat('Κλεισίματα μήνα', s?.wonMonth ?? 0)}
        {stat('Εκκρεμή follow-ups', s?.dueFollowUps ?? 0)}
        <div><p className="text-[12.5px] text-charcoal-600">Κατάσταση</p><div className="mt-0.5"><EmpStatus active={r.is_active} terminated={isTerminated(hr)} onLeave={hr.onLeaveToday} /></div></div>
      </div>
      <div className="mt-4 space-y-1.5 text-[13px] text-charcoal-600">
        <p className="flex items-center gap-2"><CalendarDays size={15} className="shrink-0" />{s?.nextViewing ? <span data-no-tr>{fmtDT(s.nextViewing)}</span> : <span>Καμία επερχόμενη προβολή</span>}</p>
        <p className="flex items-center gap-2"><CalendarOff size={15} className="shrink-0" />{s?.nextLeave ? <span data-no-tr>{ddmmyyyy(s.nextLeave.start)} – {ddmmyyyy(s.nextLeave.end)}</span> : <span>Καμία επερχόμενη άδεια</span>}</p>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-stone-line pt-3 text-[13px]" style={{ marginTop: '1rem' }}>
        {canEdit && <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-charcoal hover:bg-stone-100"><Pencil size={14} /> Επεξεργασία</button>}
        {isPayrollEmployee(hr.employmentType) && <Link href={`/hr/employees/${r.id}`} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-medium text-forest hover:bg-forest/10"><IdCard size={14} /> Πλήρες προφίλ</Link>}
        <Link href="/settings/users?tab=leave" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-charcoal hover:bg-stone-100"><CalendarOff size={14} /> Άδειες</Link>
        {onDelete && <button type="button" onClick={onDelete} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-signal-danger hover:bg-signal-danger/10"><Trash2 size={14} /> Διαγραφή</button>}
      </div>
    </div>
  );
}
