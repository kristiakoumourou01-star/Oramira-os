'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LABEL_CLASS, LABEL_COLORS } from '@/lib/pipeline-shared';
import { Check, Plus, Trash2, Star, ChevronDown, ChevronRight, FileText, X, GripVertical } from 'lucide-react';
import { saveOrgSlice } from '@/app/actions/org-settings';
import { UndoButton } from '@/components/admin/UndoButton';
import { FLOW, STATUS_EL, slugKey, type FlowStatus, type LostReason, type PipelineDef, type PipelineSettings, type StageDef } from '@/lib/pipeline-shared';

const Lbl = ({ children }: { children: React.ReactNode }) => <span className="eyebrow mb-1 block">{children}</span>;

/** Settings → Pipelines & φόρμες: pipelines, στάδια με όρια ημερών, λόγοι απώλειας, πηγές, προμήθεια. */
export function PipelineSettingsEditor({ initial, canEdit, vatRates }: { initial: PipelineSettings; canEdit: boolean; vatRates: number[] }) {
  const router = useRouter();
  const [v, setV] = useState<PipelineSettings>(initial);
  const [open, setOpen] = useState<string | null>(initial.pipelines[0]?.key ?? null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [src, setSrc] = useState('');
  const dis = !canEdit;
  const patch = (p: Partial<PipelineSettings>) => { setV((x) => ({ ...x, ...p })); setMsg(null); };
  const setPipe = (key: string, p: Partial<PipelineDef>) => patch({ pipelines: v.pipelines.map((q) => (q.key === key ? { ...q, ...p } : q)) });
  const stagesOf = (key: string) => v.pipelines.find((q) => q.key === key)!.stages;
  const setStage = (key: string, i: number, p: Partial<StageDef>) => setPipe(key, { stages: stagesOf(key).map((s, j) => (j === i ? { ...s, ...p } : s)) });
  /** Σύρσιμο: μετακίνηση σταδίου από → σε (το «κλείσιμο» μένει πάντα τελευταίο). */
  const dropStage = (key: string, from: number, to: number) => {
    const st = [...stagesOf(key)];
    if (from === to || st[from]?.status === 'won') return;
    const [it] = st.splice(from, 1);
    const wonAt = st.findIndex((x) => x.status === 'won');
    st.splice(Math.min(to, wonAt >= 0 ? wonAt : st.length), 0, it);
    setPipe(key, { stages: st });
  };
  /** Ένα στάδιο που «σημαίνει» Lost / αργότερα / χωρίς απάντηση γίνεται αποτέλεσμα κλεισίματος. */
  const toOutcome = (key: string, i: number, status: LostReason['status']) => {
    const st = stagesOf(key)[i]; if (!st) return;
    const rk = slugKey(st.label || 'reason', v.lostReasons.map((x) => x.key));
    setV((x) => ({
      ...x,
      pipelines: x.pipelines.map((q) => (q.key === key ? { ...q, stages: q.stages.filter((_, j) => j !== i) } : q)),
      lostReasons: [...x.lostReasons, { key: rk, label: st.label || 'Lost', status, quick: true }],
    }));
    setMsg({ ok: true, text: `Το «${st.label}» μπήκε στο «Κλείσιμο χωρίς πώληση» (κάτω) ως κουμπί. Πατήστε Αποθήκευση.` });
  };
  const [drag, setDrag] = useState<{ list: string; i: number } | null>(null);
  const [over, setOver] = useState<{ list: string; i: number } | null>(null);
  const removeStage = (key: string, i: number) => {
    const st = stagesOf(key);
    if (st[i].status === 'won' || (st[i].status === 'new' && st.filter((x) => x.status === 'new').length === 1)) return;
    setPipe(key, { stages: st.filter((_, j) => j !== i) });
  };
  const addStage = (key: string) => {
    const st = stagesOf(key);
    const label = 'Νέο στάδιο';
    const s2: StageDef = { key: slugKey(label, st.map((x) => x.key)), status: 'qualified', label, probability: 50, maxDays: 7 };
    setPipe(key, { stages: [...st.slice(0, -1), s2, st[st.length - 1]] }); // πριν το «κλείσιμο»
  };
  const addPipe = () => {
    const key = slugKey('pipeline', v.pipelines.map((p) => p.key));
    patch({ pipelines: [...v.pipelines, { key, name: 'Νέο pipeline', stages: [{ key: 'new', status: 'new', label: 'Νέο', probability: 5, maxDays: 2 }, { key: 'contacted', status: 'contacted', label: 'Επικοινωνία', probability: 20, maxDays: 5 }, { key: 'offer', status: 'offer', label: 'Προσφορά', probability: 60, maxDays: 10 }, { key: 'won', status: 'won', label: 'Κλείσιμο', probability: 100, maxDays: null }] }] });
    setOpen(key);
  };
  const save = () => start(async () => { const r = await saveOrgSlice('pipelines', v); if (r.ok) { setDirty(false); setMsg({ ok: true, text: 'Αποθηκεύτηκε.' }); router.refresh(); } else setMsg({ ok: false, text: r.error }); });
  // Αυτόματη αποθήκευση: κάθε αλλαγή σώζεται μόνη της λίγο μετά (χωρίς να ψάχνετε το κουμπί).
  const [dirty, setDirty] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!canEdit) return;
    setDirty(true);
    const t = setTimeout(() => { start(async () => { const r = await saveOrgSlice('pipelines', v); if (r.ok) { setDirty(false); setMsg((m) => (m && !m.ok ? m : { ok: true, text: 'Αποθηκεύτηκε αυτόματα.' })); } else setMsg({ ok: false, text: r.error }); }); }, 900);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = v.commission;
  const setC = (p: Partial<PipelineSettings['commission']>) => patch({ commission: { ...c, ...p } });

  return (
    <div className="space-y-4">
      <div className="panel space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4>Pipelines</h4>
            <p className="text-xs text-charcoal-600/60">Φτιάξτε όσα στάδια θέλετε, με δικά σας ονόματα και σειρά (σύρετε από τις τελίτσες ⋮⋮). Για Lost / Δεν ενδιαφέρεται διαλέξτε στο «Σημαίνει» → «Κλείσιμο χωρίς πώληση». Το «Σημαίνει» λέει στο σύστημα τι είναι το στάδιο (για αυτοματισμούς, αναφορές και προμήθειες). Η πιθανότητα μετρά στις προβλέψεις· αν ένα lead μείνει περισσότερες μέρες από το όριο, φαίνεται «σε καθυστέρηση» και ο υπεύθυνος ειδοποιείται.</p>
          </div>
          {canEdit && v.pipelines.length < 12 && <button type="button" onClick={addPipe} className="btn-secondary px-3 py-1.5 text-xs"><Plus size={13} /> Pipeline</button>}
        </div>
        {v.pipelines.map((p) => {
          const isOpen = open === p.key; const isDef = v.defaultKey === p.key;
          return (
            <div key={p.key} className="rounded-md border border-stone-line">
              <div className="flex items-center gap-2 px-3 py-2">
                <button aria-label="Άνοιγμα / κλείσιμο" type="button" onClick={() => setOpen(isOpen ? null : p.key)} className="text-charcoal-600">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
                <input className="input flex-1 py-1 text-sm font-medium" disabled={dis} value={p.name} onChange={(e) => setPipe(p.key, { name: e.target.value })} />
                <button type="button" disabled={dis} title="Προεπιλογή για τα νέα leads" onClick={() => patch({ defaultKey: p.key })} className={isDef ? 'text-champagne' : 'text-charcoal-600/40 hover:text-champagne'}><Star size={15} className={isDef ? 'fill-champagne' : ''} /></button>
                <span className="text-xs text-charcoal-600/60">{p.stages.length} στάδια</span>
                {canEdit && v.pipelines.length > 1 && <button aria-label="Διαγραφή" type="button" onClick={() => { if (window.confirm(`Διαγραφή του «${p.name}»; Τα leads του πάνε στο προεπιλεγμένο.`)) patch({ pipelines: v.pipelines.filter((q) => q.key !== p.key), defaultKey: isDef ? v.pipelines.find((q) => q.key !== p.key)!.key : v.defaultKey }); }} className="text-charcoal-600/40 hover:text-signal-danger"><Trash2 size={14} /></button>}
              </div>
              {isOpen && (
                <div className="border-t border-stone-line p-3">
                  <div className="hidden items-center gap-2 text-[11px] text-charcoal-600/70 2xl:flex">
                    <span className="w-6" /><span className="flex-[2_1_10rem]">Όνομα σταδίου</span><span className="flex-[1_1_9rem]">Σημαίνει</span><span className="w-[88px]">Πιθανότητα</span><span className="w-[88px]">Όριο</span><span className="w-5" />
                  </div>
                  {p.stages.map((st, i) => {
                    const won = st.status === 'won';
                    const lastNew = st.status === 'new' && p.stages.filter((x) => x.status === 'new').length === 1;
                    return (
                      <div key={st.key} draggable={canEdit && !won}
                        onDragStart={(e) => { if ((e.target as HTMLElement).closest('input,select')) { e.preventDefault(); return; } e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', st.key); setDrag({ list: p.key, i }); }}
                        onDragOver={(e) => { if (drag?.list === p.key) { e.preventDefault(); setOver({ list: p.key, i }); } }}
                        onDrop={(e) => { e.preventDefault(); if (drag?.list === p.key) dropStage(p.key, drag.i, i); setDrag(null); setOver(null); }}
                        onDragEnd={() => { setDrag(null); setOver(null); }}
                        className={`mt-1 flex flex-wrap items-center gap-2 border-b border-stone-line/60 pb-1 last:border-0 2xl:border-0 2xl:pb-0 ${over?.list === p.key && over.i === i && drag?.i !== i ? 'rounded-md ring-2 ring-forest/40' : ''} ${drag?.list === p.key && drag.i === i ? 'opacity-50' : ''}`}>
                        <span className="flex w-6 items-center text-charcoal-600/50">
                          <span className={won || !canEdit ? 'invisible' : 'cursor-grab active:cursor-grabbing'} title="Σύρετε για αλλαγή σειράς"><GripVertical size={15} /></span>
                        </span>
                        <input className="input min-w-0 flex-[2_1_10rem] py-1 text-sm" placeholder="Όνομα σταδίου" aria-label="Όνομα σταδίου" disabled={dis} value={st.label} maxLength={40} onChange={(e) => setStage(p.key, i, { label: e.target.value })} />
                        <input className="input min-w-0 flex-[2_1_9rem] py-1 text-sm" placeholder="Όνομα στα αγγλικά" title="Όνομα στα αγγλικά (όταν η εφαρμογή είναι στα αγγλικά)" aria-label="Όνομα στα αγγλικά" disabled={dis} value={st.en ?? ''} maxLength={40} onChange={(e) => setStage(p.key, i, { en: e.target.value })} />
                        <select className="input min-w-0 flex-[1_1_9rem] py-1 text-sm" aria-label="Σημαίνει" title="Σημαίνει" disabled={dis || won || lastNew} value={st.status} onChange={(e) => { const x = e.target.value; if (x.startsWith('out:')) toOutcome(p.key, i, x.slice(4) as LostReason['status']); else setStage(p.key, i, { status: x as FlowStatus }); }}>
                          <optgroup label="Στάδιο πώλησης">{FLOW.filter((f) => f !== 'won' || won).map((f) => <option key={f} value={f}>{STATUS_EL[f]}</option>)}</optgroup>
                          {!won && <optgroup label="Κλείσιμο χωρίς πώληση"><option value="out:lost">✕ Lost / Δεν ενδιαφέρεται</option></optgroup>}
                        </select>
                        <label className="flex w-[88px] items-center gap-1 text-xs text-charcoal-600/70" title="Πιθανότητα κλεισίματος"><input className="input min-w-0 py-1 text-right text-sm" type="number" min={0} max={100} disabled={dis} value={st.probability} onChange={(e) => setStage(p.key, i, { probability: Number(e.target.value) })} />%</label>
                        {won ? <span className="w-[88px] text-center text-xs text-charcoal-600/50">—</span>
                          : <label className="flex w-[88px] items-center gap-1 text-xs text-charcoal-600/70" title="Όριο ημερών στο στάδιο"><input className="input min-w-0 py-1 text-right text-sm" type="number" min={1} max={365} placeholder="∞" disabled={dis} value={st.maxDays ?? ''} onChange={(e) => setStage(p.key, i, { maxDays: e.target.value === '' ? null : Number(e.target.value) })} />μ.</label>}
                        {canEdit && !won && !lastNew
                          ? <button type="button" onClick={() => { if (window.confirm(`Διαγραφή του σταδίου «${st.label}»; Τα leads του θα φαίνονται στο στάδιο με την ίδια σημασία ή στο προηγούμενο.`)) removeStage(p.key, i); }} className="w-5 text-charcoal-600/40 hover:text-signal-danger" aria-label="Διαγραφή σταδίου"><Trash2 size={14} /></button>
                          : <span className="w-5" />}
                      </div>
                    );
                  })}
                  {canEdit && p.stages.length < 20 && <button type="button" onClick={() => addStage(p.key)} className="btn-ghost mt-2 text-xs"><Plus size={13} /> Στάδιο</button>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="panel space-y-2 p-5">
        <h4>Κλείσιμο χωρίς πώληση: Lost, Not interested…</h4>
        <p className="text-xs text-charcoal-600/60">Τα αποτελέσματα που μπορεί να έχει ένα lead όταν δεν προχωρά. Με «Κουμπί» εμφανίζεται ως κουμπί ενός κλικ δίπλα στο «Κλείσιμο (Won)»· τα υπόλοιπα είναι στο «Άλλος λόγος…». Στο Lead Management κάθε αποτέλεσμα έχει δική του ενότητα, και μετρά στο «Γιατί χάνονται».</p>
        <div className="hidden items-center gap-2 text-[11px] text-charcoal-600/70 sm:flex"><span className="w-6" /><span className="flex-1">Όνομα</span><span className="w-[170px]">Σημαίνει</span><span className="w-[72px]">Κουμπί</span><span className="w-5" /></div>
        {v.lostReasons.map((r, i) => {
          const setR = (x: Partial<LostReason>) => patch({ lostReasons: v.lostReasons.map((y, j) => (j === i ? { ...y, ...x } : y)) });
          return (
            <div key={r.key} draggable={canEdit}
              onDragStart={(e) => { if ((e.target as HTMLElement).closest('input,select')) { e.preventDefault(); return; } e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.key); setDrag({ list: '#out', i }); }}
              onDragOver={(e) => { if (drag?.list === '#out') { e.preventDefault(); setOver({ list: '#out', i }); } }}
              onDrop={(e) => { e.preventDefault(); if (drag?.list === '#out' && drag.i !== i) { const a = [...v.lostReasons]; const [it] = a.splice(drag.i, 1); a.splice(i, 0, it); patch({ lostReasons: a }); } setDrag(null); setOver(null); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}
              className={`flex flex-wrap items-center gap-2 border-b border-stone-line/60 pb-1 last:border-0 sm:flex-nowrap sm:border-0 sm:pb-0 ${over?.list === '#out' && over.i === i && drag?.i !== i ? 'rounded-md ring-2 ring-forest/40' : ''} ${drag?.list === '#out' && drag.i === i ? 'opacity-50' : ''}`}>
              <span className="flex w-6 items-center text-charcoal-600/50">
                <span className={canEdit ? 'cursor-grab active:cursor-grabbing' : 'invisible'} title="Σύρετε για αλλαγή σειράς"><GripVertical size={15} /></span>
              </span>
              <input className="input min-w-0 flex-[1_1_10rem] py-1 text-sm" aria-label="Όνομα" disabled={dis} value={r.label} maxLength={80} onChange={(e) => setR({ label: e.target.value })} />
              <select className="input w-[170px] py-1 text-sm" aria-label="Σημαίνει" disabled={dis} value={r.status} onChange={(e) => setR({ status: e.target.value as LostReason['status'] })}>
                <option value="lost">Lost (χάθηκε)</option>
              </select>
              <label className="flex w-[72px] items-center gap-1.5 text-xs text-charcoal-600"><input type="checkbox" disabled={dis} checked={!!r.quick} onChange={(e) => setR({ quick: e.target.checked })} /> Κουμπί</label>
              {canEdit ? <button type="button" onClick={() => patch({ lostReasons: v.lostReasons.filter((_, j) => j !== i) })} className="w-5 text-charcoal-600/40 hover:text-signal-danger" aria-label="Διαγραφή"><Trash2 size={14} /></button> : <span className="w-5" />}
            </div>
          );
        })}
        {canEdit && <button type="button" onClick={() => patch({ lostReasons: [...v.lostReasons, { key: slugKey('reason', v.lostReasons.map((x) => x.key)), label: 'Νέο αποτέλεσμα', status: 'lost', quick: true }] })} className="btn-ghost text-xs"><Plus size={13} /> Αποτέλεσμα</button>}
      </div>

      <div className="panel space-y-3 p-5">
        <h4>Labels deals &amp; Leads Inbox</h4>
        <p className="text-xs text-charcoal-600/60">Labels (όπως Pipedrive: Hot / Warm / Cold) για leads και deals — φαίνονται στις κάρτες και φιλτράρονται.</p>
        <div className="space-y-1.5">
          {v.dealLabels.map((l, i) => (
            <div key={l.key} className="flex flex-wrap items-center gap-2">
              <input className="input w-48 py-1 text-sm" disabled={dis} value={l.name} maxLength={30} onChange={(e) => patch({ dealLabels: v.dealLabels.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <div className="flex gap-1">{LABEL_COLORS.map((c) => <button key={c} type="button" disabled={dis} title={c} aria-label={c} onClick={() => patch({ dealLabels: v.dealLabels.map((x, j) => (j === i ? { ...x, color: c } : x)) })} className={`h-6 w-6 rounded border ${LABEL_CLASS[c]} ${l.color === c ? 'ring-2 ring-forest' : ''}`} />)}</div>
              <span className={`rounded border px-2 text-xs ${LABEL_CLASS[l.color]}`}>{l.name || '—'}</span>
              {canEdit && <button type="button" onClick={() => patch({ dealLabels: v.dealLabels.filter((_, j) => j !== i) })} className="text-charcoal-600/50 hover:text-signal-danger" aria-label="Διαγραφή"><Trash2 size={14} /></button>}
            </div>
          ))}
          {canEdit && <button type="button" onClick={() => patch({ dealLabels: [...v.dealLabels, { key: slugKey('label', v.dealLabels.map((x) => x.key)), name: 'Νέο label', color: 'gray' }] })} className="btn-ghost text-xs"><Plus size={13} /> Label</button>}
        </div>
        <label className="flex items-start gap-2 border-t border-stone-line pt-3 text-sm">
          <input type="checkbox" className="mt-0.5" disabled={dis} checked={v.inboxFirst} onChange={(e) => patch({ inboxFirst: e.target.checked })} />
          <span><span className="font-medium text-charcoal">Τα νέα εισερχόμενα μπαίνουν πρώτα στο Leads Inbox</span><span className="block text-xs text-charcoal-600/70">Φόρμες, Meta, WhatsApp και κράτηση προβολής περιμένουν στο Sales → Leads Inbox μέχρι να τα «μετατρέψετε σε deal». Ό,τι καταχωρεί το προσωπικό πάει κατευθείαν στο pipeline.</span></span>
        </label>
      </div>

      <div className="panel space-y-2 p-5">
        <h4>Πηγές leads</h4>
        <div className="flex flex-wrap gap-1">{v.sources.map((s) => <span key={s} className="badge-neutral inline-flex items-center gap-1">{s}{canEdit && <button aria-label="Αφαίρεση" type="button" onClick={() => patch({ sources: v.sources.filter((x) => x !== s) })}><X size={11} /></button>}</span>)}</div>
        {canEdit && <div className="flex max-w-sm gap-2"><input className="input py-1 text-sm" value={src} placeholder="Νέα πηγή" onChange={(e) => setSrc(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && src.trim()) { e.preventDefault(); patch({ sources: [...v.sources, src.trim()] }); setSrc(''); } }} /><button aria-label="Προσθήκη" type="button" onClick={() => { if (src.trim()) { patch({ sources: [...v.sources, src.trim()] }); setSrc(''); } }} className="btn-secondary px-2 py-1 text-xs"><Plus size={12} /></button></div>}
      </div>

      <div className="panel space-y-3 p-5">
        <h4 className="flex items-center gap-2"><FileText size={15} /> Τιμολόγιο προμήθειας όταν κλείνει μια πώληση</h4>
        <div className="space-y-1 text-sm">
          {([['off', 'Τίποτα'], ['prepare', 'Ετοιμάζεται για έλεγχο — ειδοποίηση με έτοιμο τιμολόγιο (προτείνεται)'], ['auto', 'Εκδίδεται αυτόματα — αριθμημένο, οριστικό']] as const).map(([k, l]) => (
            <label key={k} className="flex items-center gap-2"><input type="radio" disabled={dis} checked={c.mode === k} onChange={() => setC({ mode: k })} /> {l}</label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block"><Lbl>Προμήθεια % (όταν η μονάδα δεν έχει δική της)</Lbl><input className="input py-1.5 text-sm" type="number" step="0.1" min={0} max={50} disabled={dis} value={c.defaultPct} onChange={(e) => setC({ defaultPct: Number(e.target.value) })} /></label>
          <label className="block"><Lbl>ΦΠΑ</Lbl><select className="input py-1.5 text-sm" disabled={dis} value={c.vatRate ?? ''} onChange={(e) => setC({ vatRate: e.target.value === '' ? null : Number(e.target.value) })}><option value="">Προεπιλογή τιμολογίων</option>{vatRates.map((r) => <option key={r} value={r}>{r}%</option>)}</select></label>
          <label className="block"><Lbl>Τιμολογείται σε</Lbl><select className="input py-1.5 text-sm" disabled={dis} value={c.billTo} onChange={(e) => setC({ billTo: e.target.value as any })}><option value="buyer">Τον αγοραστή</option><option value="fixed">Σταθερό πελάτη (π.χ. ο developer)</option></select></label>
        </div>
        {c.billTo === 'fixed' && (
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="input py-1.5 text-sm" disabled={dis} placeholder="Επωνυμία" value={c.fixed.name} onChange={(e) => setC({ fixed: { ...c.fixed, name: e.target.value } })} />
            <input className="input py-1.5 text-sm" disabled={dis} placeholder="ΑΦΜ" value={c.fixed.vatNo} onChange={(e) => setC({ fixed: { ...c.fixed, vatNo: e.target.value } })} />
            <input className="input py-1.5 text-sm" disabled={dis} placeholder="Διεύθυνση" value={c.fixed.address} onChange={(e) => setC({ fixed: { ...c.fixed, address: e.target.value } })} />
            <input className="input py-1.5 text-sm" disabled={dis} placeholder="Email" value={c.fixed.email} onChange={(e) => setC({ fixed: { ...c.fixed, email: e.target.value } })} />
          </div>
        )}
        <p className="text-[11px] text-charcoal-600/60">Η βάση είναι η τιμή του συμβολαίου (ή της μονάδας). Η ειδοποίηση πάει στον υπεύθυνο πωλητή και στους admins/οικονομικό.</p>
      </div>

      {canEdit && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-stone-line bg-white/95 px-4 py-2.5 shadow-sm backdrop-blur">
          {dirty && !msg && <span className="text-sm text-charcoal-600">Αποθήκευση αλλαγών…</span>}
          <button type="button" disabled={pending} onClick={save} className="btn-primary"><Check size={14} /> {pending ? 'Αποθήκευση…' : 'Αποθήκευση'}</button>
          {msg && <span className={`text-sm ${msg.ok ? 'text-signal-success' : 'text-signal-danger'}`}>{msg.text}</span>}
          {msg?.ok && <UndoButton slice="pipelines" />}
        </div>
      )}
    </div>
  );
}
