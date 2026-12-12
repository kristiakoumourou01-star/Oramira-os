'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check, Clock, ExternalLink, Plus, ShieldAlert } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/StatusPill';
import { saveBreach } from '@/app/actions/gdpr';
import {
  BREACH_RISKS, COMMISSIONER_EMAIL, COMMISSIONER_URL, deadlineOf, deadlineState, needsIndividuals,
  type Breach, type BreachInput,
} from '@/lib/breaches-shared';
import { formatDateTime } from '@/lib/format';

const Lbl = ({ children }: { children: React.ReactNode }) => <span className="eyebrow mb-1 block">{children}</span>;
const Help = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-charcoal-600/60">{children}</p>;

/** ISO → τιμή για <input type="datetime-local"> στην τοπική ώρα. */
const toLocal = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

function DeadlineBadge({ b }: { b: { discovered_at: string; risk: Breach['risk']; commissioner_notified_at?: string | null } }) {
  const st = deadlineState(b);
  if (st.kind === 'not_needed') return <StatusPill tone="neutral">Δεν χρειάζεται ενημέρωση</StatusPill>;
  if (st.kind === 'done') return <StatusPill tone={st.late ? 'amber' : 'green'}>{st.late ? 'Ενημερώθηκε εκπρόθεσμα' : 'Ενημερώθηκε ο Επίτροπος'}</StatusPill>;
  if (st.kind === 'overdue') return <StatusPill tone="red"><span>Εκπρόθεσμο</span> <span>{st.hoursOver} ώρες</span></StatusPill>;
  return <StatusPill tone={st.hoursLeft < 24 ? 'red' : 'amber'}><span>Απομένουν</span> <span>{st.hoursLeft} ώρες</span></StatusPill>;
}

const EMPTY = (): BreachInput => ({ title: '', discovered_at: new Date().toISOString(), risk: 'unknown', status: 'open' });

/** Settings → GDPR → Μητρώο παραβιάσεων δεδομένων (άρθρα 33–34 GDPR). */
export function DataBreaches({ initial, canEdit }: { initial: Breach[]; canEdit: boolean }) {
  const router = useRouter();
  const [edit, setEdit] = useState<BreachInput | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = initial.filter((b) => b.status === 'open');
  const urgent = open.filter((b) => { const s = deadlineState(b); return s.kind === 'running' || s.kind === 'overdue'; });

  const set = (p: Partial<BreachInput>) => setEdit((x) => (x ? { ...x, ...p } : x));
  const save = () => start(async () => {
    if (!edit) return;
    const res = await saveBreach(edit);
    if (!res.ok) { setErr(res.error); return; }
    setEdit(null); setErr(null); router.refresh();
  });

  return (
    <div className="panel space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="flex items-center gap-2"><ShieldAlert size={16} className="text-forest" /> Μητρώο παραβιάσεων δεδομένων</h4>
          <Help>Αν χαθούν, διαρρεύσουν ή δει κάποιος χωρίς άδεια προσωπικά δεδομένα (π.χ. email σε λάθος παραλήπτη, χαμένο laptop, hack), καταγράψτε το εδώ. Ο Επίτροπος Προστασίας Δεδομένων ενημερώνεται μέσα σε 72 ώρες από τη στιγμή που το μάθατε.</Help>
        </div>
        {canEdit && <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => { setEdit(EMPTY()); setErr(null); }}><Plus size={13} /> Νέο περιστατικό</button>}
      </div>

      {urgent.length > 0 && (
        <p className="flex items-start gap-2 rounded-md bg-signal-danger/10 px-3 py-2 text-sm text-signal-danger">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span><span>Περιστατικά που περιμένουν ενημέρωση του Επιτρόπου:</span> <span className="font-semibold">{urgent.length}</span></span>
        </p>
      )}

      {initial.length === 0 ? <p className="text-sm text-charcoal-600/70">Κανένα περιστατικό καταγεγραμμένο.</p> : (
        <div className="overflow-x-auto">
          <table className="o-table w-full">
            <thead><tr><th>Το μάθαμε</th><th>Περιστατικό</th><th>Κίνδυνος</th><th>Προθεσμία 72 ωρών</th><th>Κατάσταση</th></tr></thead>
            <tbody>{initial.map((b) => (
              <tr key={b.id} className={canEdit ? 'cursor-pointer' : ''} onClick={() => { if (canEdit) { setEdit({ ...b }); setErr(null); } }}>
                <td className="whitespace-nowrap text-sm">{formatDateTime(b.discovered_at)}</td>
                <td className="text-sm"><span className="font-medium text-charcoal" data-no-tr>{b.title}</span>{b.people_affected != null && <span className="block text-xs text-charcoal-600/70"><span>Πρόσωπα:</span> <span>{b.people_affected}</span></span>}</td>
                <td className="text-sm">{BREACH_RISKS.find((r) => r.key === b.risk)?.label}</td>
                <td><DeadlineBadge b={b} /></td>
                <td>{b.status === 'closed' ? <StatusPill tone="neutral">Κλειστό</StatusPill> : <StatusPill tone="forest">Ανοιχτό</StatusPill>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Περιστατικό παραβίασης' : 'Νέο περιστατικό παραβίασης'} size="lg">
        {edit && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-md bg-stone/60 px-3 py-2 text-sm">
              <Clock size={14} className="text-forest" />
              <span>Προθεσμία ενημέρωσης:</span> <span className="font-semibold">{formatDateTime(deadlineOf(edit).toISOString())}</span>
              <DeadlineBadge b={{ discovered_at: edit.discovered_at, risk: edit.risk, commissioner_notified_at: edit.commissioner_notified_at ?? null }} />
            </div>

            <label className="block"><Lbl>Τι συνέβη</Lbl><input className="input" value={edit.title} onChange={(e) => set({ title: e.target.value })} placeholder="π.χ. Email με λίστα πελατών στάλθηκε σε λάθος παραλήπτη" /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><Lbl>Πότε το μάθαμε</Lbl><input type="datetime-local" className="input" value={toLocal(edit.discovered_at)} onChange={(e) => set({ discovered_at: fromLocal(e.target.value) ?? edit.discovered_at })} /><Help>Από εδώ μετράνε οι 72 ώρες.</Help></label>
              <label className="block"><Lbl>Πότε συνέβη (αν το ξέρουμε)</Lbl><input type="datetime-local" className="input" value={toLocal(edit.occurred_at)} onChange={(e) => set({ occurred_at: fromLocal(e.target.value) })} /></label>
            </div>
            <label className="block"><Lbl>Περιγραφή</Lbl><textarea className="input min-h-[72px]" value={edit.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><Lbl>Ποια δεδομένα</Lbl><input className="input" value={edit.data_types ?? ''} onChange={(e) => set({ data_types: e.target.value })} placeholder="π.χ. ονόματα, email, τηλέφωνα, ταυτότητες" /></label>
              <label className="block"><Lbl>Πόσα πρόσωπα (περίπου)</Lbl><input type="number" min={0} className="input" value={edit.people_affected ?? ''} onChange={(e) => set({ people_affected: e.target.value === '' ? null : Number(e.target.value) })} /></label>
            </div>

            <div>
              <Lbl>Κίνδυνος για τα πρόσωπα</Lbl>
              <div className="grid gap-2 sm:grid-cols-2">
                {BREACH_RISKS.map((r) => (
                  <button key={r.key} type="button" onClick={() => set({ risk: r.key })} className={`rounded-xl border px-3 py-2 text-left transition-colors ${edit.risk === r.key ? 'border-forest bg-forest text-white' : 'border-stone-line bg-white hover:border-forest/40'}`}>
                    <span className="block text-sm font-medium">{r.label}</span>
                    <span className={`block text-xs ${edit.risk === r.key ? 'text-white/80' : 'text-charcoal-600/70'}`}>{r.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <label className="block"><Lbl>Μέτρα που πήραμε</Lbl><textarea className="input min-h-[64px]" value={edit.actions ?? ''} onChange={(e) => set({ actions: e.target.value })} placeholder="π.χ. ζητήσαμε διαγραφή του email, αλλάξαμε κωδικούς" /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><Lbl>Πότε περιορίστηκε</Lbl><input type="datetime-local" className="input" value={toLocal(edit.contained_at)} onChange={(e) => set({ contained_at: fromLocal(e.target.value) })} /></label>
              <label className="block"><Lbl>Ενημέρωση Επιτρόπου</Lbl><input type="datetime-local" className="input" value={toLocal(edit.commissioner_notified_at)} onChange={(e) => set({ commissioner_notified_at: fromLocal(e.target.value) })} /></label>
              <label className="block"><Lbl>Αριθμός αναφοράς Επιτρόπου</Lbl><input className="input" value={edit.commissioner_ref ?? ''} onChange={(e) => set({ commissioner_ref: e.target.value })} /></label>
              {needsIndividuals(edit) && <label className="block"><Lbl>Ενημέρωση των προσώπων</Lbl><input type="datetime-local" className="input" value={toLocal(edit.individuals_notified_at)} onChange={(e) => set({ individuals_notified_at: fromLocal(e.target.value) })} /></label>}
            </div>
            {(() => { const s = deadlineState({ discovered_at: edit.discovered_at, risk: edit.risk, commissioner_notified_at: edit.commissioner_notified_at ?? null }); return (s.kind === 'overdue' || (s.kind === 'done' && s.late)); })() && (
              <label className="block"><Lbl>Λόγος καθυστέρησης</Lbl><textarea className="input min-h-[56px]" value={edit.delay_reason ?? ''} onChange={(e) => set({ delay_reason: e.target.value })} /><Help>Ο νόμος ζητά να εξηγηθεί γιατί η ενημέρωση έγινε μετά τις 72 ώρες.</Help></label>
            )}

            <p className="text-xs text-charcoal-600/70">
              <span>Η ενημέρωση γίνεται στο Γραφείο Επιτρόπου Προστασίας Δεδομένων:</span>{' '}
              <a href={`mailto:${COMMISSIONER_EMAIL}`} className="underline" data-no-tr>{COMMISSIONER_EMAIL}</a>{' · '}
              <a href={COMMISSIONER_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline" data-no-tr>dataprotection.gov.cy <ExternalLink size={11} /></a>
            </p>

            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.status === 'closed'} onChange={(e) => set({ status: e.target.checked ? 'closed' : 'open' })} /> Το περιστατικό έκλεισε</label>

            {err && <p className="text-sm text-signal-danger">{err}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setEdit(null)}>Άκυρο</button>
              <button type="button" className="btn-primary" disabled={pending} onClick={save}><Check size={15} /> {pending ? 'Αποθήκευση…' : 'Αποθήκευση'}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
