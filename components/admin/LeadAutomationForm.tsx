'use client';

import { useState, useTransition } from 'react';
import { LangTabs } from '@/components/marketing/LangTabs';
import { textWithSignature, type MsgLang } from '@/lib/message-format-shared';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Check, Shuffle, MessageCircle, BellRing, ListOrdered, Sun, Plus, Trash2, Palmtree, CalendarCheck, Mail, Phone, Target } from 'lucide-react';
import { saveOrgSlice } from '@/app/actions/org-settings';
import { testLeadEmails } from '@/app/actions/marketing-automations';
import { UndoButton } from '@/components/admin/UndoButton';
import {
  ACTION_EL, APPT_VARS, renderAppt, type ApptChannel, LEAD_SOURCES, SEQUENCE_TEMPLATES, SOURCE_EL, TEMPLATE_EL, pickRoundRobin,
  type LeadAutomationSettings, type RouteTarget, type TeamMember, type SeqAction, type SeqStep, type SourceRule,
} from '@/lib/lead-automation-shared';


const TARGET_EL: Record<RouteTarget, string> = { round_robin: 'Round robin (σειρά)', agent: 'Συγκεκριμένος πωλητής', none: 'Κανένας — ανάθεση με το χέρι' };

/**
 * Ρυθμίσεις → Leads & αυτοματισμοί: ποιος παίρνει κάθε νέο lead, το καλωσόρισμα,
 * τι γίνεται όταν μείνει αναπάντητο, η σειρά follow-up και η πρωινή σύνοψη.
 */
export function LeadAutomationForm({ initial, canEdit, team, part = 'settings', signature = '' }: { initial: LeadAutomationSettings; canEdit: boolean; team: TeamMember[]; part?: 'settings' | 'marketing'; signature?: string }) {
  // Ρυθμίσεις: τα γενικά (ανάθεση, αναπάντητα, σύνοψη). Marketing: τα μηνύματα (καλωσόρισμα, follow-up).
  const showGeneral = part === 'settings';
  const showMessages = part === 'marketing';
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [apLang, setApLang] = useState<Record<'confirm' | 'reminder', MsgLang>>({ confirm: 'el', reminder: 'el' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (f: (x: LeadAutomationSettings) => LeadAutomationSettings) => { setV(f); setMsg(null); };
  const routing = (p: Partial<LeadAutomationSettings['routing']>) => set((x) => ({ ...x, routing: { ...x.routing, ...p } }));
  const save = () => start(async () => {
    const r = await saveOrgSlice('leadAutomation', v);
    if (r.ok) { setMsg({ ok: true, text: 'Αποθηκεύτηκε.' }); router.refresh(); } else setMsg({ ok: false, text: r.error });
  });

  const name = (id: string | null) => team.find((t) => t.id === id)?.name ?? '—';
  const sales = team.filter((t) => t.role === 'sales');
  const poolIds = v.routing.pool.length ? v.routing.pool : sales.map((t) => t.id);
  const last = Object.fromEntries(team.map((t) => [t.id, t.lastAssigned]));
  const away = new Set(team.filter((t) => v.routing.skipOnLeave && t.onLeave).map((t) => t.id));
  const next = pickRoundRobin(poolIds, last, away);

  const ruleFor = (src: string): SourceRule | undefined => v.routing.rules.find((r) => r.source === src);
  const setRule = (src: (typeof LEAD_SOURCES)[number], t: RouteTarget | 'default', agentId?: string | null) => routing({
    rules: t === 'default'
      ? v.routing.rules.filter((r) => r.source !== src)
      : [...v.routing.rules.filter((r) => r.source !== src), { source: src, target: t, agentId: t === 'agent' ? (agentId ?? team[0]?.id ?? null) : null }],
  });
  const steps = v.sequence.steps;
  const setSteps = (s: SeqStep[]) => set((x) => ({ ...x, sequence: { ...x.sequence, steps: s } }));

  const TargetSelect = ({ value, agent, onChange, allowDefault }: { value: RouteTarget | 'default'; agent: string | null; onChange: (t: RouteTarget | 'default', a?: string | null) => void; allowDefault?: boolean }) => (
    <div className="flex flex-wrap gap-2">
      <select className="input w-auto py-1.5 text-sm" disabled={!canEdit} value={value} onChange={(e) => onChange(e.target.value as RouteTarget | 'default', agent)}>
        {allowDefault && <option value="default">Όπως όλα τα άλλα</option>}
        {(Object.keys(TARGET_EL) as RouteTarget[]).map((k) => <option key={k} value={k}>{TARGET_EL[k]}</option>)}
      </select>
      {value === 'agent' && (
        <select className="input w-auto py-1.5 text-sm" disabled={!canEdit} value={agent ?? ''} onChange={(e) => onChange('agent', e.target.value)}>
          {team.map((t) => <option key={t.id} value={t.id}>{t.name}{t.onLeave ? ' (σε άδεια)' : ''}</option>)}
        </select>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {showGeneral && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-line bg-stone/40 px-4 py-3 text-sm">
          <span className="text-charcoal-600">Τα μηνύματα προς τα νέα leads (καλωσόρισμα και follow-up) αλλάζουν στο Marketing.</span>
          <Link href="/marketing?tab=automations" className="text-forest hover:underline">Marketing → Αυτοματισμοί →</Link>
        </div>
      )}
      {showMessages && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-line bg-stone/40 px-4 py-3 text-sm">
          <span className="text-charcoal-600">Ποιος παίρνει κάθε lead, τα αναπάντητα και η πρωινή σύνοψη ρυθμίζονται στις Ρυθμίσεις.</span>
          <Link href="/settings?section=leads" className="text-forest hover:underline">Ρυθμίσεις → Leads & αυτοματισμοί →</Link>
        </div>
      )}
      {/* ── Ανάθεση ── */}
      {showGeneral && (<>
      <div className="panel space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="flex items-center gap-2"><Shuffle size={16} /> Ποιος παίρνει κάθε νέο lead</h4>
            <p className="text-xs text-charcoal-600/60">Ισχύει όταν το lead έρχεται χωρίς υπεύθυνο (φόρμες, Meta, WhatsApp, ή όταν δεν διαλέξετε στη «Νέο lead»).</p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" disabled={!canEdit} checked={v.routing.enabled} onChange={(e) => routing({ enabled: e.target.checked })} /> Αυτόματη ανάθεση
          </label>
        </div>

        <div className={v.routing.enabled ? 'space-y-4' : 'pointer-events-none space-y-4 opacity-50'}>
          <div className="rounded-lg border border-stone-line">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-line bg-sand-50 px-3 py-2">
              <span className="text-sm font-medium">Όλες οι πηγές</span>
              <TargetSelect value={v.routing.defaultTarget} agent={v.routing.defaultAgent} onChange={(t, a) => routing({ defaultTarget: t as RouteTarget, defaultAgent: t === 'agent' ? (a ?? team[0]?.id ?? null) : null })} />
            </div>
            <ul className="divide-y divide-stone-line">
              {LEAD_SOURCES.map((src) => {
                const r = ruleFor(src);
                return (
                  <li key={src} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span className="text-sm">{SOURCE_EL[src]}</span>
                    <TargetSelect allowDefault value={r ? r.target : 'default'} agent={r?.agentId ?? null} onChange={(t, a) => setRule(src, t, a)} />
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <p className="eyebrow mb-1">Ομάδα round robin</p>
            <div className="flex flex-wrap gap-2">
              {team.map((t) => {
                const on = v.routing.pool.includes(t.id);
                return (
                  <button key={t.id} type="button" disabled={!canEdit}
                    onClick={() => routing({ pool: on ? v.routing.pool.filter((x) => x !== t.id) : [...v.routing.pool, t.id] })}
                    className={`badge ${on ? 'badge-forest' : 'badge-neutral'}`}>
                    {on && <Check size={11} className="mr-1" />}{t.name}{t.onLeave && <Palmtree size={11} className="ml-1" />}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-[11px] text-charcoal-600/60">
              {v.routing.pool.length ? '' : 'Κανείς επιλεγμένος = όλοι οι ενεργοί πωλητές. '}
              Παίρνει όποιος πήρε lead πιο παλιά. Επόμενος τώρα: <b>{next ? name(next) : 'κανείς διαθέσιμος'}</b>.
            </p>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={v.routing.skipOnLeave} onChange={(e) => routing({ skipOnLeave: e.target.checked })} />
              <span>Παράλειψη όσων έχουν εγκεκριμένη άδεια σήμερα<span className="block text-[11px] text-charcoal-600/60">Αν λείπει ο υπεύθυνος μιας πηγής, πάει στην ομάδα.</span></span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={v.routing.returningToPrevious} onChange={(e) => routing({ returningToPrevious: e.target.checked })} />
              <span>Επιστρέφων πελάτης → στον πωλητή που του πούλησε<span className="block text-[11px] text-charcoal-600/60">Ισχύει και με την αυτόματη ανάθεση κλειστή.</span></span>
            </label>
          </div>
        </div>
      </div>

      </>)}
      {/* ── Καλωσόρισμα ── */}
      {showMessages && (<>
      <div className="panel space-y-3 p-5">
        <div>
          <h4 className="flex items-center gap-2"><MessageCircle size={16} /> Καλωσόρισμα στη γλώσσα του πελάτη</h4>
          <p className="text-xs text-charcoal-600/60">Στέλνεται αμέσως με το πρότυπο «first_contact» στη γλώσσα της επαφής (αν δεν υπάρχει μετάφραση, στα αγγλικά). <Link href="/settings/templates" className="text-forest hover:underline">Πρότυπα & μεταφράσεις →</Link></p>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={v.welcome.enabled} onChange={(e) => set((x) => ({ ...x, welcome: { ...x.welcome, enabled: e.target.checked } }))} /> Ενεργό</label>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit || !v.welcome.enabled} checked={v.welcome.whatsapp} onChange={(e) => set((x) => ({ ...x, welcome: { ...x.welcome, whatsapp: e.target.checked } }))} /> WhatsApp</label>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit || !v.welcome.enabled} checked={v.welcome.email} onChange={(e) => set((x) => ({ ...x, welcome: { ...x.welcome, email: e.target.checked } }))} /> Email</label>
        </div>
        {canEdit && <EmailTest />}
      </div>

      </>)}
      {/* ── Αναπάντητο ── */}
      {showGeneral && (<>
      <div className="panel space-y-3 p-5">
        <div>
          <h4 className="flex items-center gap-2"><BellRing size={16} /> Αναπάντητο lead</h4>
          <p className="text-xs text-charcoal-600/60">Νέο lead χωρίς πρώτη απάντηση (μήνυμα, κλήση ή αλλαγή σταδίου).</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="eyebrow mb-1 block">Ειδοποίηση μετά από (λεπτά)</span>
            <input className="input" type="number" min={1} max={1440} disabled={!canEdit} value={v.unanswered.minutes}
              onChange={(e) => set((x) => ({ ...x, unanswered: { ...x.unanswered, minutes: Number(e.target.value) } }))} />
          </label>
          <label className="block">
            <span className="eyebrow mb-1 block">Πάει στον επόμενο μετά από (λεπτά)</span>
            <input className="input" type="number" min={5} max={10080} placeholder="ποτέ" disabled={!canEdit} value={v.unanswered.reassignAfterMinutes ?? ''}
              onChange={(e) => set((x) => ({ ...x, unanswered: { ...x.unanswered, reassignAfterMinutes: e.target.value === '' ? null : Number(e.target.value) } }))} />
            <span className="mt-1 block text-[11px] text-charcoal-600/60">Κενό = δεν αλλάζει υπεύθυνο. Μία φορά ανά lead, στον επόμενο του round robin.</span>
          </label>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={v.unanswered.notifyOwner} onChange={(e) => set((x) => ({ ...x, unanswered: { ...x.unanswered, notifyOwner: e.target.checked } }))} /> Στον υπεύθυνο</label>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={v.unanswered.notifyManagers} onChange={(e) => set((x) => ({ ...x, unanswered: { ...x.unanswered, notifyManagers: e.target.checked } }))} /> Στους managers</label>
        </div>
      </div>

      </>)}
      {/* ── Follow-up sequence ── */}
      {showMessages && (<>
      <div className="panel space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="flex items-center gap-2"><ListOrdered size={16} /> Follow-up sequence</h4>
            <p className="text-xs text-charcoal-600/60">Ώρες από τη στιγμή που ήρθε το lead. Τα WhatsApp, η κλήση και το retargeting σταματούν όταν απαντήσει ή προχωρήσει ο πελάτης· τα email «ανάλογα με το στάδιο» φεύγουν σε κάθε ανοιχτό στάδιο.</p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" disabled={!canEdit} checked={v.sequence.enabled} onChange={(e) => set((x) => ({ ...x, sequence: { ...x.sequence, enabled: e.target.checked } }))} /> Ενεργό</label>
        </div>
        {/* Κάθε βήμα ως «widget»: κανάλι, πότε, ποιο μήνυμα. */}
        <ol className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 ${v.sequence.enabled ? '' : 'opacity-50'}`}>
          {steps.map((s, i) => {
            const Icon = s.action === 'email' ? Mail : s.action === 'call_task' ? Phone : s.action === 'retarget' ? Target : MessageCircle;
            const day = s.afterHours % 24 === 0 ? s.afterHours / 24 : null;
            const setStep = (p: Partial<SeqStep>) => setSteps(steps.map((x, j) => (j === i ? { ...x, ...p } : x)));
            return (
              <li key={i} className="box-card relative flex flex-col gap-3 rounded-2xl border border-stone-line bg-white p-4">
                <div className="flex items-start gap-3">
                  <span className="icon-tile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><Icon size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal-600">Βήμα {i + 1}</p>
                    <p className="text-[16px] font-semibold text-charcoal">{day ? <span>Ημέρα {day}</span> : <span>{s.afterHours} ώρες</span>}</p>
                  </div>
                  {canEdit && <button type="button" onClick={() => setSteps(steps.filter((_, j) => j !== i))} className="text-charcoal-600/50 hover:text-signal-danger" aria-label="Αφαίρεση βήματος"><Trash2 size={15} /></button>}
                </div>
                <label className="flex items-center gap-2 text-[13px] text-charcoal-600">
                  <span>Μετά από</span>
                  <input className="input h-8 w-20 py-1 text-sm" type="number" min={1} max={1440} disabled={!canEdit} value={s.afterHours} onChange={(e) => setStep({ afterHours: Number(e.target.value) })} />
                  <span>ώρες</span>
                </label>
                <select className="input h-9 py-1 text-sm" aria-label="Κανάλι" disabled={!canEdit} value={s.action}
                  onChange={(e) => setStep({ action: e.target.value as SeqAction, templateKey: e.target.value === 'call_task' || e.target.value === 'retarget' ? '' : s.templateKey || 'follow_up' })}>
                  {(Object.keys(ACTION_EL) as SeqAction[]).map((a) => <option key={a} value={a}>{ACTION_EL[a]}</option>)}
                </select>
                {s.action !== 'call_task' && s.action !== 'retarget'
                  ? <select className="input h-9 py-1 text-sm" aria-label="Μήνυμα" disabled={!canEdit} value={s.templateKey} onChange={(e) => setStep({ templateKey: e.target.value })}>
                      {SEQUENCE_TEMPLATES.map((k) => <option key={k} value={k}>{TEMPLATE_EL[k]}</option>)}
                    </select>
                  : <p className="text-[12.5px] text-charcoal-600">{s.action === 'call_task' ? 'Εργασία στον υπεύθυνο, στις καλύτερες ώρες κλήσης.' : 'Μπαίνει στο κοινό retargeting των διαφημίσεων.'}</p>}
                {s.templateKey === 'stage' && <p className="text-[12px] text-charcoal-600">Το email αλλάζει ανάλογα με το στάδιο του πελάτη.</p>}
              </li>
            );
          })}
          {canEdit && steps.length < 12 && (
            <li>
              <button type="button" onClick={() => setSteps([...steps, { afterHours: (steps[steps.length - 1]?.afterHours ?? 0) + 24, action: 'whatsapp', templateKey: 'follow_up' }])}
                className="flex h-full min-h-[150px] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-stone-line text-[13px] font-medium text-charcoal-600 transition-colors hover:border-forest/40 hover:text-forest"><Plus size={18} /> Βήμα</button>
            </li>
          )}
        </ol>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={v.sequence.stopOnReply} onChange={(e) => set((x) => ({ ...x, sequence: { ...x.sequence, stopOnReply: e.target.checked } }))} />
          <span>Σταματά μόλις απαντήσει ο πελάτης<span className="block text-[11px] text-charcoal-600/60">Εισερχόμενο μήνυμα (WhatsApp, email, φόρμα) μετά τη δημιουργία του lead.</span></span>
        </label>
      </div>

      </>)}
      {/* ── Σύνοψη ── */}
      {showGeneral && (<>
      <div className="panel space-y-3 p-5">
        <div>
          <h4 className="flex items-center gap-2"><Sun size={16} /> Ημερήσια σύνοψη</h4>
          <p className="text-xs text-charcoal-600/60">Κάθε πρωί: νέα leads, αναπάντητα, καθυστερήσεις σταδίου, follow-ups και ξεναγήσεις της μέρας. Κανάλια: Ρυθμίσεις → Ειδοποιήσεις.</p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={v.digest.enabled} onChange={(e) => set((x) => ({ ...x, digest: { ...x.digest, enabled: e.target.checked } }))} /> Ενεργή</label>
          <label className="flex items-center gap-2">Ώρα
            <select className="input w-auto py-1" disabled={!canEdit} value={v.digest.hour} onChange={(e) => set((x) => ({ ...x, digest: { ...x.digest, hour: Number(e.target.value) } }))}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={v.digest.managers} onChange={(e) => set((x) => ({ ...x, digest: { ...x.digest, managers: e.target.checked } }))} /> Οι managers βλέπουν όλο το γραφείο</label>
        </div>
      </div>

      </>)}
      {showMessages && (() => {
        const ap = v.appointments;
        const setAp = (k: 'confirm' | 'reminder', p: Record<string, unknown>) => set((x) => ({ ...x, appointments: { ...x.appointments, [k]: { ...x.appointments[k], ...p } } }));
        const chOpts: [ApptChannel, string][] = [['whatsapp', 'WhatsApp'], ['sms', 'SMS'], ['email', 'Email']];
        const sample = (t: string) => renderAppt(t, { name: 'Μαρία Γεωργίου', date: '25/11/2026', time: '11:00', place: 'Ora Homes, Λεμεσός', title: 'Ξενάγηση', agent: 'Ελένη' });
        return (
          <div className="panel space-y-4 p-5">
            <div>
              <h4 className="flex items-center gap-2"><CalendarCheck size={16} /> Ραντεβού: επιβεβαίωση και υπενθύμιση</h4>
              <p className="text-xs text-charcoal-600/70">Για κάθε ραντεβού στο Ημερολόγιο που συνδέεται με lead ή πελάτη (ξεναγήσεις, συναντήσεις). Ο πελάτης παίρνει μήνυμα με τις πληροφορίες του ραντεβού.</p>
            </div>
            {([['confirm', 'Επιβεβαίωση', 'Στέλνεται αμέσως μόλις κλειστεί το ραντεβού.'], ['reminder', 'Υπενθύμιση', 'Στέλνεται πριν το ραντεβού, μία φορά.']] as const).map(([k, title, hint]) => (
              <div key={k} className="space-y-3 rounded-xl border border-stone-line p-4">
                <div className="flex items-start justify-between gap-3">
                  <div><p className="text-sm font-medium text-charcoal">{title}</p><p className="text-xs text-charcoal-600/70">{hint}</p></div>
                  <button type="button" role="switch" aria-checked={ap[k].enabled} disabled={!canEdit} onClick={() => setAp(k, { enabled: !ap[k].enabled })}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${ap[k].enabled ? 'bg-forest' : 'bg-stone-line'}`}>
                    <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${ap[k].enabled ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                <div className={`space-y-3 ${ap[k].enabled ? '' : 'pointer-events-none opacity-50'}`}>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex rounded-xl border border-stone-line p-1">
                      {chOpts.map(([c, label]) => <button key={c} type="button" disabled={!canEdit} onClick={() => setAp(k, { channel: c })} className={`rounded-lg px-3 py-1 text-[13px] ${ap[k].channel === c ? 'bg-forest text-white' : 'text-charcoal hover:bg-forest/[0.06]'}`}>{label}</button>)}
                    </span>
                    {k === 'reminder' && (
                      <label className="flex items-center gap-2 text-sm"><input type="number" min={1} max={72} className="input w-20 py-1" disabled={!canEdit} value={ap.reminder.hoursBefore} onChange={(e) => setAp('reminder', { hoursBefore: Number(e.target.value) })} /><span>ώρες πριν</span></label>
                    )}
                  </div>
                  {(() => {
                    const lg = apLang[k];
                    const field = lg === 'en' ? 'textEn' : 'text';
                    const val = ap[k][field];
                    return <>
                      <LangTabs lang={lg} onChange={(l) => setApLang((x) => ({ ...x, [k]: l }))} filled={{ el: !!ap[k].text.trim(), en: !!ap[k].textEn.trim() }} />
                      <textarea className="input min-h-[80px]" disabled={!canEdit} value={val} onChange={(e) => setAp(k, { [field]: e.target.value })} />
                      <div className="flex flex-wrap gap-1">{APPT_VARS.map((x) => <button key={x} type="button" disabled={!canEdit} onClick={() => setAp(k, { [field]: `${val} ${x}` })} className="rounded-md border border-stone-line px-1.5 py-0.5 font-mono text-[11px] text-charcoal-600 hover:border-forest/40" data-no-tr>{x}</button>)}</div>
                      <div className="rounded-xl border border-stone-line bg-stone/40 px-3 py-2 text-xs text-charcoal"><span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-charcoal-600/70">Προεπισκόπηση</span><span className="whitespace-pre-wrap" data-no-tr>{ap[k].channel === 'email' ? `${sample(val)}\n\n${signature}` : textWithSignature(sample(val), signature)}</span></div>
                    </>;
                  })()}
                </div>
              </div>
            ))}
            <p className="text-[11px] text-charcoal-600/70">Μεταβλητές: όνομα, ημερομηνία, ώρα, τοποθεσία, τίτλος ραντεβού, υπεύθυνος. Τα email φεύγουν από το Gmail της εταιρείας· WhatsApp και SMS μόλις συνδεθεί πάροχος.</p>
          </div>
        );
      })()}

      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={pending} onClick={save} className="btn-primary"><Check size={14} /> {pending ? 'Αποθήκευση…' : 'Αποθήκευση'}</button>
          {msg && <span className={`text-sm ${msg.ok ? 'text-signal-success' : 'text-signal-danger'}`}>{msg.text}</span>}
          {msg?.ok && <UndoButton slice="leadAutomation" />}
          <Link href="/crm/duplicates" className="ml-auto text-sm text-forest hover:underline">Διπλές επαφές →</Link>
        </div>
      )}
    </div>
  );
}

/** Δοκιμή: στέλνει όλα τα email της σειράς (καλωσόρισμα + 3η/7η μέρα ανά στάδιο) σε ένα email. */
function EmailTest() {
  const [to, setTo] = useState('info@oramiraltd.com');
  const [lang, setLang] = useState<'el' | 'en' | 'ru'>('el');
  const [which, setWhich] = useState('first_contact');
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-stone-line pt-3 text-sm">
      <span className="text-charcoal-600">Δοκιμή email:</span>
      <input className="input h-8 w-[220px] py-1 text-sm" type="email" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Email δοκιμής" />
      <select className="input h-8 w-[90px] py-1 text-sm" value={lang} onChange={(e) => setLang(e.target.value as any)} aria-label="Γλώσσα"><option value="el">EL</option><option value="en">EN</option><option value="ru">RU</option></select>
      <select className="input h-8 w-[190px] py-1 text-sm" value={which} onChange={(e) => setWhich(e.target.value)} aria-label="Ποιο email"><option value="first_contact">Καλωσόρισμα</option><option value="nurture_market">3η μέρα</option><option value="nurture_objections">7η μέρα</option><option value="">Όλα (11)</option></select>
      <button type="button" disabled={pending} className="btn-secondary h-8 py-1 text-sm" onClick={() => start(async () => {
        const r = await testLeadEmails(to, lang, which || undefined);
        setMsg(r.ok ? { ok: true, text: r.failed ? `Στάλθηκαν ${r.sent} email δοκιμής · ${r.failed} απέτυχαν.` : `Στάλθηκαν ${r.sent} email δοκιμής.` } : { ok: false, text: r.error });
      })}>{pending ? 'Αποστολή…' : 'Αποστολή δοκιμής'}</button>
      {msg && <span className={msg.ok ? 'text-forest' : 'text-signal-danger'}>{msg.text}</span>}
    </div>
  );
}
