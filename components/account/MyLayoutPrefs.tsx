'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUp, ArrowDown, Eye, EyeOff, RotateCcw, Check } from 'lucide-react';
import { PopSelect } from '@/components/ui/PopSelect';
import { saveMyUiPrefs } from '@/app/actions/account';
import { DASHBOARD_CATALOG, SECTION_INFO, BLOCK_SECTION, type DashBlock } from '@/lib/dashboard-shared';
import type { UiPrefs, SidebarDefault } from '@/lib/user-prefs-shared';

type Msg = { ok: boolean; text: string } | null;

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-line/70 py-3.5 last:border-0">
      <div className="min-w-[14rem] flex-1">
        <p className="text-[14px] font-medium text-charcoal">{title}</p>
        <p className="text-[12.5px] text-charcoal-600/80">{hint}</p>
      </div>
      {children}
    </div>
  );
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <span className="inline-flex rounded-xl border border-stone-line bg-white p-1">
      {options.map(([k, label]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`rounded-lg px-3 py-1 text-[13px] ${value === k ? 'bg-forest text-white' : 'text-charcoal hover:bg-forest/[0.06]'}`}>{label}</button>
      ))}
    </span>
  );
}

function Footer({ pending, msg, onSave, onReset, custom }: { pending: boolean; msg: Msg; onSave: () => void; onReset: () => void; custom: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-4">
      <button type="button" onClick={onSave} disabled={pending} className="btn-primary"><Check size={14} /> Αποθήκευση</button>
      {custom && <button type="button" onClick={onReset} disabled={pending} className="btn-secondary"><RotateCcw size={14} /> Όπως η εταιρεία</button>}
      {msg && <span className={`text-[13px] ${msg.ok ? 'text-forest' : 'text-signal-danger'}`}>{msg.text}</span>}
    </div>
  );
}

/** Ο λογαριασμός μου → Διάταξη: αρχική οθόνη και πλαϊνό μενού, μόνο για μένα. */
export function MyLayoutPrefs({ mine, company, screens }: {
  mine: UiPrefs['layout'];
  company: { startScreen: string; sidebarDefault: SidebarDefault; sidebarAccordion: boolean };
  screens: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [startScreen, setStartScreen] = useState(mine?.startScreen ?? company.startScreen);
  const [sidebar, setSidebar] = useState<SidebarDefault>(mine?.sidebarDefault ?? company.sidebarDefault);
  const [accordion, setAccordion] = useState<'one' | 'many'>((mine?.sidebarAccordion ?? company.sidebarAccordion) ? 'one' : 'many');
  const run = (layout: UiPrefs['layout'] | null) => start(async () => {
    const r = await saveMyUiPrefs({ layout });
    setMsg(r.ok ? { ok: true, text: 'Αποθηκεύτηκε.' } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  });
  return (
    <div className="panel p-5">
      <p className="mb-1 text-[12.5px] text-charcoal-600/80">Ισχύει μόνο για εσάς. Οι υπόλοιποι βλέπουν ό,τι έχει οριστεί στις Ρυθμίσεις της εταιρείας.</p>
      <Row title="Αρχική οθόνη" hint="Η σελίδα που ανοίγει μόλις συνδεθείτε.">
        <PopSelect value={startScreen} onChange={setStartScreen} options={screens.map((s) => [s.value, s.label] as [string, string])} searchable width="min-w-[200px]" ariaLabel="Αρχική οθόνη" />
      </Row>
      <Row title="Πλαϊνό μενού" hint="Πλήρες, μόνο εικονίδια ή να ανοίγει όταν περνάει το ποντίκι.">
        <Seg value={sidebar} onChange={setSidebar} options={[['full', 'Πλήρες'], ['icons', 'Εικονίδια'], ['auto', 'Αυτόματο']]} />
      </Row>
      <Row title="Ενότητες μενού" hint="Να ανοίγει μία ενότητα τη φορά ή πολλές μαζί.">
        <Seg value={accordion} onChange={setAccordion} options={[['one', 'Μία τη φορά'], ['many', 'Πολλές']]} />
      </Row>
      <Footer pending={pending} msg={msg} custom={!!mine}
        onSave={() => run({ startScreen, sidebarDefault: sidebar, sidebarAccordion: accordion === 'one' })}
        onReset={() => { setStartScreen(company.startScreen); setSidebar(company.sidebarDefault); setAccordion(company.sidebarAccordion ? 'one' : 'many'); run(null); }} />
    </div>
  );
}

/** Ο λογαριασμός μου → Dashboard: ποια κουτιά βλέπω και με ποια σειρά. */
export function MyDashboardPrefs({ mine, company, hidden }: { mine: DashBlock[] | undefined; company: DashBlock[]; hidden: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [list, setList] = useState<DashBlock[]>((mine ?? company).filter((b) => !hidden.includes(b.key)));
  const info = (k: string) => DASHBOARD_CATALOG.find((d) => d.key === k);
  const move = (i: number, d: -1 | 1) => setList((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const toggle = (i: number) => setList((l) => l.map((b, k) => (k === i ? { ...b, visible: !b.visible } : b)));
  const run = (dashboard: DashBlock[] | null) => start(async () => {
    const r = await saveMyUiPrefs({ dashboard });
    setMsg(r.ok ? { ok: true, text: 'Αποθηκεύτηκε.' } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  });
  return (
    <div className="panel p-5">
      <p className="mb-3 text-[12.5px] text-charcoal-600/80">Διαλέξτε ποια κουτιά βλέπετε στον Πίνακα και με ποια σειρά. Ισχύει μόνο για εσάς.</p>
      <ul className="divide-y divide-stone-line/70 rounded-xl border border-stone-line">
        {list.map((b, i) => {
          const d = info(b.key);
          const sec = SECTION_INFO[BLOCK_SECTION[b.key] ?? ''];
          return (
            <li key={b.key} className={`flex items-center gap-3 px-4 py-3 ${b.visible ? '' : 'opacity-55'}`}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium text-charcoal">{d?.label ?? b.key}</p>
                <p className="truncate text-[12px] text-charcoal-600/75">{sec ? <span>{sec.title}</span> : null}{sec && d?.hint ? ' · ' : ''}{d?.hint ? <span>{d.hint}</span> : null}</p>
              </div>
              <button type="button" onClick={() => toggle(i)} title={b.visible ? 'Απόκρυψη' : 'Εμφάνιση'} className={`flex h-8 w-8 items-center justify-center rounded-lg border ${b.visible ? 'border-forest/30 text-forest' : 'border-stone-line text-charcoal-600'}`}>{b.visible ? <Eye size={15} /> : <EyeOff size={15} />}</button>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} title="Πάνω" className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-line text-charcoal-600 disabled:opacity-30"><ArrowUp size={15} /></button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === list.length - 1} title="Κάτω" className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-line text-charcoal-600 disabled:opacity-30"><ArrowDown size={15} /></button>
            </li>
          );
        })}
      </ul>
      <Footer pending={pending} msg={msg} custom={!!mine}
        onSave={() => run([...list, ...(mine ?? company).filter((b) => hidden.includes(b.key))])}
        onReset={() => { setList(company.filter((b) => !hidden.includes(b.key))); run(null); }} />
    </div>
  );
}
