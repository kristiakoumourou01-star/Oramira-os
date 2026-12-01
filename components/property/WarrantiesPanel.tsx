'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Pencil, Trash2, FileText, X, Upload } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { getPropertyDocUploadUrl, recordPropertyDoc } from '@/app/actions/property-docs';
import { getDocumentUrl } from '@/app/actions/storage';
import { saveWarranty, deleteWarranty } from '@/app/actions/warranties';
import { StatusPill } from '@/components/ui/StatusPill';

export interface WarrantyRow { id: string; unitId: string; category: string; startsOn: string | null; endsOn: string | null; notes: string | null; doc: { bucket: string; path: string; title: string | null } | null; documentId: string | null }

const KINDS = ['Κατασκευή / φέρων οργανισμός', 'Στεγάνωση / μόνωση', 'Ηλεκτρολογικά', 'Υδραυλικά', 'Κλιματισμός', 'Ηλιακός / θερμοσίφωνας', 'Ηλεκτρικές συσκευές', 'Κουφώματα', 'Πισίνα', 'Άλλο'];
const ddmmyyyy = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');

/** Εγγυήσεις ανά σπίτι: τι καλύπτει, από–έως, έγγραφο εγγύησης· με ένδειξη όταν λήγει. */
export function WarrantiesPanel({ projectId, units, rows, canEdit }: { projectId: string; units: { id: string; label: string }[]; rows: WarrantyRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [edit, setEdit] = useState<WarrantyRow | 'new' | null>(null);
  const [unitF, setUnitF] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const unitName = new Map(units.map((u) => [u.id, u.label]));
  const today = new Date().toISOString().slice(0, 10);
  const in60 = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  const list = rows.filter((r) => !unitF || r.unitId === unitF);
  const open = async (d: WarrantyRow['doc']) => { if (!d) return; const url = await getDocumentUrl(d.bucket as any, d.path); if (url) window.open(url, '_blank'); };
  const state = (r: WarrantyRow) => (!r.endsOn ? <StatusPill tone="blue">Χωρίς λήξη</StatusPill> : r.endsOn < today ? <StatusPill tone="red" dot>Έληξε</StatusPill> : r.endsOn <= in60 ? <StatusPill tone="amber" dot>Λήγει σύντομα</StatusPill> : <StatusPill tone="green" dot>Σε ισχύ</StatusPill>);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input h-9 w-auto py-1 text-sm" value={unitF} onChange={(e) => setUnitF(e.target.value)} aria-label="Μονάδα">
          <option value="">Όλα τα σπίτια</option>
          {units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </select>
        {msg && <span className="text-sm text-charcoal-600">{msg}</span>}
        {canEdit && <button type="button" onClick={() => setEdit('new')} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-forest px-3 text-[13px] font-medium text-white hover:bg-forest/90"><Plus size={15} /> Νέα εγγύηση</button>}
      </div>
      <div className="overflow-hidden rounded-2xl border border-stone-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        {list.length === 0 ? <p className="p-6 text-sm text-charcoal-600">Δεν έχουν καταχωρηθεί εγγυήσεις. Προσθέστε την πρώτη με το «Νέα εγγύηση» (π.χ. στεγάνωση 10 χρόνια, με το πιστοποιητικό).</p> : (
          <div className="overflow-x-auto"><table className="o-table">
            <thead><tr><th>Εγγύηση</th><th>Σπίτι</th><th>Από</th><th>Λήξη</th><th>Κατάσταση</th><th>Έγγραφο</th><th /></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td className="o-strong"><span className="block max-w-[240px] truncate" title={r.notes ?? ''}>{r.category}</span></td>
                  <td data-no-tr>{unitName.get(r.unitId) ?? '—'}</td>
                  <td>{ddmmyyyy(r.startsOn)}</td>
                  <td>{ddmmyyyy(r.endsOn)}</td>
                  <td>{state(r)}</td>
                  <td>{r.doc ? <button type="button" onClick={() => open(r.doc)} className="inline-flex items-center gap-1 rounded-full border border-forest/30 px-2 py-0.5 text-[12px] text-forest hover:bg-forest/[0.06]"><FileText size={12} /> Προβολή</button> : <span>—</span>}</td>
                  <td className="text-right">
                    {canEdit && <span className="inline-flex gap-0.5">
                      <button type="button" onClick={() => setEdit(r)} title="Επεξεργασία" aria-label="Επεξεργασία" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-stone-100"><Pencil size={14} /></button>
                      <button type="button" disabled={pending} onClick={() => { if (confirm(`Διαγραφή της εγγύησης «${r.category}»;`)) start(async () => { const x = await deleteWarranty(r.id); setMsg(x.ok ? 'Διαγράφηκε.' : x.error); router.refresh(); }); }} title="Διαγραφή" aria-label="Διαγραφή" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-rose-50 hover:text-signal-danger"><Trash2 size={14} /></button>
                    </span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
      {edit && <WarrantyDialog projectId={projectId} units={units} row={edit === 'new' ? null : edit} defaultUnit={unitF} onClose={() => setEdit(null)} onDone={() => { setEdit(null); setMsg('Αποθηκεύτηκε.'); router.refresh(); }} />}
    </div>
  );
}

function WarrantyDialog({ projectId, units, row, defaultUnit, onClose, onDone }: { projectId: string; units: { id: string; label: string }[]; row: WarrantyRow | null; defaultUnit: string; onClose: () => void; onDone: () => void }) {
  const [unitId, setUnitId] = useState(row?.unitId ?? defaultUnit ?? units[0]?.id ?? '');
  const [kind, setKind] = useState(row?.category ?? KINDS[0]);
  const [from, setFrom] = useState(row?.startsOn ?? '');
  const [years, setYears] = useState('');
  const [to, setTo] = useState(row?.endsOn ?? '');
  const [notes, setNotes] = useState(row?.notes ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const addYears = (y: string) => { setYears(y); const n = Number(y); if (from && n > 0) { const d = new Date(from); d.setFullYear(d.getFullYear() + n); setTo(d.toISOString().slice(0, 10)); } };
  const save = () => start(async () => {
    setErr(null);
    let documentId: string | null | undefined = undefined;
    if (file) {
      const u = await getPropertyDocUploadUrl(projectId, unitId, file.name, file.size);
      if (!u.ok) { setErr(u.error); return; }
      const sb = createSupabaseBrowserClient();
      const { error } = await sb.storage.from(u.bucket).uploadToSignedUrl(u.path, u.token, file, { contentType: file.type || undefined });
      if (error) { setErr(error.message); return; }
      const r = await recordPropertyDoc({ projectId, unitId, path: u.path, title: `Εγγύηση: ${kind}`, category: 'warranty' });
      if (!r.ok) { setErr(r.error); return; }
      documentId = r.id ?? null;
    }
    const r = await saveWarranty({ id: row?.id, unitId, category: kind, startsOn: from || null, endsOn: to || null, notes, ...(documentId !== undefined ? { documentId } : {}) });
    if (r.ok) onDone(); else setErr(r.error);
  });
  const lbl = 'mb-1 block text-[12px] font-semibold uppercase tracking-wide text-charcoal-600';
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-3" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-overlay" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-stone-line px-5 py-4"><h3 className="text-lg font-semibold">{row ? 'Επεξεργασία εγγύησης' : 'Νέα εγγύηση'}</h3><button type="button" onClick={onClose} aria-label="Κλείσιμο"><X size={18} /></button></div>
        <div className="space-y-3 px-5 py-4">
          <label className="block"><span className={lbl}>Σπίτι</span><select className="input" value={unitId} onChange={(e) => setUnitId(e.target.value)}>{units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select></label>
          <label className="block"><span className={lbl}>Τι καλύπτει</span>
            <input className="input" list="warranty-kinds" value={kind} onChange={(e) => setKind(e.target.value)} />
            <datalist id="warranty-kinds">{KINDS.map((k) => <option key={k} value={k} />)}</datalist></label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className={lbl}>Από</span><input className="input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (years) addYears(years); }} /></label>
            <label className="block"><span className={lbl}>Χρόνια</span><input className="input" type="number" min={1} max={30} placeholder="π.χ. 10" value={years} onChange={(e) => addYears(e.target.value)} /></label>
            <label className="block"><span className={lbl}>Λήξη</span><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <label className="block"><span className={lbl}>Σημειώσεις</span><textarea className="input min-h-[64px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Προμηθευτής, όροι, τηλέφωνο εξυπηρέτησης…" /></label>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-stone-line px-3 py-3 text-sm text-charcoal-600 hover:border-forest/40">
            <Upload size={15} /> <span className="truncate" data-no-tr={file ? '' : undefined}>{file ? file.name : row?.doc ? 'Αντικατάσταση εγγράφου εγγύησης (PDF / φωτογραφία)' : 'Έγγραφο εγγύησης (PDF / φωτογραφία)'}</span>
            <input type="file" className="hidden" accept=".pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {err && <p className="text-sm text-signal-danger">{err}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-stone-line px-5 py-3"><button type="button" className="btn-ghost" onClick={onClose}>Άκυρο</button><button type="button" className="btn-primary" disabled={pending || !unitId} onClick={save}>{pending ? 'Αποθήκευση…' : 'Αποθήκευση'}</button></div>
      </div>
    </div>
  );
}
