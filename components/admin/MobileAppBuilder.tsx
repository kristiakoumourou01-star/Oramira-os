'use client';

import { HubCards } from '@/components/ui/HubCards';
import { Modal, ModalBody, ModalFooter } from '@/components/ui/Modal';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  LayoutTemplate, Layers, SlidersHorizontal, GripVertical, Lock, Eye, EyeOff, Pencil, Plus, RotateCcw, Save, Bell, Search, Home, Calendar,
  Wrench, FileText, User, Phone as PhoneIcon, MessageCircle, Hammer, CreditCard, Building2, Megaphone,
  Users, ListChecks, Inbox, Plane, UserPlus, StickyNote, Trash2, ClipboardCheck, HelpCircle, ChevronDown,
  Gift,
} from 'lucide-react';
import { AppImageUpload } from '@/components/admin/AppImageUpload';
import { MobileAppSettingsPanel } from '@/components/admin/MobileAppSettingsPanel';
import { saveMobileApp } from '@/app/actions/mobile-app';
import { useDragSort, moveItem } from '@/components/ui/useDragSort';
import { Switch } from '@/components/admin/PermissionMatrix';
import { formatCurrency } from '@/lib/format';
import { AppHome } from '@/components/mobile/AppHome';
import { adminTabs, customerTabs, sampleAdminData, sampleCustomerData } from '@/lib/mobile-app-data-shared';
import { catalogFor, defaultBlocks, type BlockDef, type MobileAppKind, type MobileAppSettings, type MobileBlock } from '@/lib/mobile-app-shared';

type Tab = 'home' | 'content' | 'settings';
export interface MobileProjectInfo { id: string; name: string; location: string | null; available: number; total: number; fromPrice: number | null }
/** Real numbers for the Admin app preview. */
export interface AdminPreviewStats { leadsToday: number; followupsDue: number; pendingLeave: number; openTasks: number; unitsAvailable: number; me: string }

const KIND_OPTIONS: [MobileAppKind, string][] = [['customer', 'Εφαρμογή πελατών'], ['admin', 'Εφαρμογή ομάδας']];

/** Admin → Mobile app (όπως στο FitnessCRM): Home builder με ζωντανή προεπισκόπηση, Content, Settings — για την εφαρμογή πελατών και της ομάδας. */
export function MobileAppBuilder({ initial, projects, installUrl, company, stats, canEdit = true, signInCode: initialCode = 'sms' }: {
  initial: MobileAppSettings; projects: MobileProjectInfo[]; installUrl: string; company: string; stats: AdminPreviewStats; canEdit?: boolean; signInCode?: 'sms' | 'email';
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('home');
  const [kind, setKind] = useState<MobileAppKind>('customer');
  const [cfg, setCfg] = useState<MobileAppSettings>(initial);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [code, setCode] = useState<'sms' | 'email'>(initialCode);
  const [savedCode, setSavedCode] = useState<'sms' | 'email'>(initialCode);
  const set = (p: Partial<MobileAppSettings>) => { if (!canEdit) return; setCfg((c) => ({ ...c, ...p })); setDirty(true); setMsg(null); };
  // Προειδοποίηση όταν φεύγετε με μη αποθηκευμένες αλλαγές (κλείσιμο καρτέλας ή κλικ σε άλλη σελίδα της εφαρμογής).
  useEffect(() => {
    if (!dirty) return;
    const LEAVE = 'Έχετε μη αποθηκευμένες αλλαγές. Να φύγετε χωρίς αποθήκευση;';
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      if (!window.confirm(LEAVE)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', onClick, true); };
  }, [dirty]);
  const setSignIn = (v: 'sms' | 'email') => { if (!canEdit) return; setCode(v); setDirty(true); setMsg(null); };
  const save = () => start(async () => {
    const r = await saveMobileApp(cfg, code !== savedCode ? code : undefined);
    if (r.ok) { setDirty(false); setSavedCode(code); setMsg({ ok: true, text: 'Αποθηκεύτηκε. Οι αλλαγές φαίνονται στην επόμενη ανανέωση της εφαρμογής.' }); router.refresh(); }
    else setMsg({ ok: false, text: r.error });
  });

  const catalog = catalogFor(kind);
  const DEF = Object.fromEntries(catalog.map((b) => [b.key, b])) as Record<string, BlockDef>;
  const blocks = kind === 'admin' ? cfg.adminBlocks : cfg.blocks;
  const head = blocks.find((b) => b.key === 'header') ?? { key: 'header', on: true };
  const foot = blocks.find((b) => b.key === 'footer') ?? { key: 'footer', on: true };
  const mid = blocks.filter((b) => b.key !== 'header' && b.key !== 'footer');
  const setMid = (m: MobileBlock[]) => {
    const next = [head, ...m, foot];
    set(kind === 'admin' ? { adminBlocks: next } : { blocks: next });
  };
  const dnd = useDragSort((a, b) => setMid(moveItem(mid, a, b)), canEdit, `mblocks-${kind}`);
  const missing = catalog.filter((b) => !b.locked && !blocks.some((x) => x.key === b.key));
  const projList = (() => {
    const order = cfg.projects.map((p) => p.id);
    return [...projects].sort((a, b) => { const ia = order.indexOf(a.id), ib = order.indexOf(b.id); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib); });
  })();
  const projCfg = (id: string) => cfg.projects.find((p) => p.id === id) ?? { id, shown: true };
  const setProj = (id: string, p: Partial<{ shown: boolean; tagline: string }>) => {
    const base = projList.map((x) => projCfg(x.id));
    set({ projects: base.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  };
  const pdnd = useDragSort((a, b) => set({ projects: moveItem(projList.map((x) => projCfg(x.id)), a, b) }), canEdit, 'mprojects');

  const visibleCount = cfg.blocks.filter((b) => b.on).length + cfg.adminBlocks.filter((b) => b.on).length;
  const cards: { k: Tab; icon: any; title: string; sub: string; n?: number }[] = [
    { k: 'home', icon: LayoutTemplate, title: 'Home', sub: 'Μπλοκ στην αρχική οθόνη', n: visibleCount },
    { k: 'content', icon: Layers, title: 'Content', sub: 'Έργα και ακίνητα που εμφανίζονται', n: projList.filter((p) => projCfg(p.id).shown).length },
    { k: 'settings', icon: SlidersHorizontal, title: 'Settings', sub: 'Εμφάνιση, πρόσβαση, υποστήριξη' },
  ];
  const btn = 'inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-stone-line bg-white px-3.5 text-[14px] text-charcoal hover:border-forest/30 disabled:opacity-40';
  const editBlock = editing ? mid.find((b) => b.key === editing) ?? null : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-semibold text-charcoal">Mobile App</h1>
        <p className="text-[14px] text-charcoal-600">Τι βλέπουν οι πελάτες σας και η ομάδα σας στο κινητό: αρχική οθόνη, περιεχόμενο και ρυθμίσεις.</p>
      </div>
      <HubCards cols={3} active={tab} onSelect={(k) => setTab(k as Tab)} cards={cards.map((c) => ({ key: c.k, icon: c.icon, title: c.title, value: c.n, sub: c.sub }))} />

      <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-[14px] border border-stone-line bg-white/95 px-4 py-2.5 backdrop-blur">
        <p className="text-[17px] font-semibold text-charcoal">{tab === 'home' ? 'Home Builder' : tab === 'content' ? 'Content' : 'Settings'}</p>
        {!canEdit && <span className="inline-flex items-center gap-1 rounded-full border border-stone-line px-2.5 py-0.5 text-[12px] text-charcoal-600"><Lock size={12} /> Μόνο προβολή</span>}
        {dirty && <span className="rounded-full border border-forest/30 px-2.5 py-0.5 text-[12px] font-medium text-forest">Μη αποθηκευμένες αλλαγές</span>}
        {msg && <span className={`text-[13px] ${msg.ok ? 'text-forest' : 'text-signal-danger'}`}>{msg.text}</span>}
        {canEdit && (
          <span className="ml-auto flex flex-wrap gap-2">
            {tab === 'home' && <button type="button" className={btn} onClick={() => { if (window.confirm('Επαναφορά της αρχικής οθόνης στην προεπιλογή; Οι αλλαγές σας στη διάταξη χάνονται.')) set(kind === 'admin' ? { adminBlocks: defaultBlocks('admin') } : { blocks: defaultBlocks('customer') }); }}><RotateCcw size={14} /> Επαναφορά προεπιλογής</button>}
            {tab === 'home' && <button type="button" className={btn} onClick={() => setAdding(true)} disabled={!missing.length}><Plus size={14} /> Προσθήκη μπλοκ</button>}
            {tab !== 'settings' && <button type="button" onClick={save} disabled={!dirty || pending} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-forest px-4 text-[14px] font-medium text-white hover:bg-forest/90 disabled:opacity-40"><Save size={14} /> {pending ? 'Αποθήκευση…' : tab === 'home' ? 'Αποθήκευση διάταξης' : 'Αποθήκευση'}</button>}
          </span>
        )}
      </div>

      {tab === 'settings' ? (
        <MobileAppSettingsPanel cfg={cfg} set={set} canEdit={canEdit} signInCode={code} setSignInCode={setSignIn} installUrl={installUrl} company={company}
          save={save} pending={pending} dirty={dirty} msg={msg} />
      ) : (
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {tab === 'home' && (
            <>
              <HowItWorks />
              <div className="flex flex-wrap items-baseline gap-x-2">
                <p className="text-[14px] font-semibold text-charcoal">{kind === 'admin' ? 'Εφαρμογή ομάδας' : 'Εφαρμογή πελατών'}</p>
                <p className="text-[13px] text-charcoal-600">{kind === 'admin' ? 'Η αρχική οθόνη της ομάδας σας στο κινητό.' : 'Η αρχική οθόνη που βλέπουν ιδιοκτήτες, αγοραστές και επενδυτές.'}</p>
              </div>
              <ul className="space-y-2">
                <LockedRow label={head.title ?? DEF.header.label} hint={DEF.header.hint} />
                {mid.map((b, i) => (
                  <li key={b.key} {...dnd.item(i)} className={`flex items-center gap-3 rounded-xl border bg-white px-3 py-2.5 transition ${b.on ? 'border-stone-line' : 'border-dashed border-stone-line opacity-60'} ${dnd.cls(i)}`}>
                    <GripVertical size={16} className={`${canEdit ? 'cursor-grab' : ''} shrink-0 text-charcoal-600/50`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-charcoal">{b.title ?? DEF[b.key]?.label}</span>
                      <span className="block truncate text-[12.5px] text-charcoal-600">{b.text || DEF[b.key]?.hint}</span>
                    </span>
                    {canEdit && <>
                      <button type="button" title="Επεξεργασία μπλοκ" aria-label="Επεξεργασία μπλοκ" onClick={() => setEditing(b.key)} className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-stone-100 hover:text-charcoal"><Pencil size={14} /></button>
                      <button type="button" title={b.on ? 'Απόκρυψη' : 'Εμφάνιση'} aria-label={b.on ? 'Απόκρυψη' : 'Εμφάνιση'} onClick={() => setMid(mid.map((x) => (x.key === b.key ? { ...x, on: !x.on } : x)))} className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-stone-100 hover:text-charcoal">{b.on ? <Eye size={15} /> : <EyeOff size={15} />}</button>
                    </>}
                  </li>
                ))}
                <LockedRow label={foot.title ?? DEF.footer.label} hint={DEF.footer.hint} />
              </ul>
              <p className="text-[12.5px] text-charcoal-600">Σύρετε από τη λαβή για να αλλάξετε σειρά. Τίποτα δεν φτάνει στο κινητό μέχρι να πατήσετε «Αποθήκευση διάταξης».</p>
            </>
          )}

          {tab === 'content' && (
            <div className="space-y-3">
              <p className="text-[14px] text-charcoal-600">Ποια έργα εμφανίζονται στην εφαρμογή πελατών, με ποια σειρά (σύρσιμο) και με ποια σύντομη περιγραφή.</p>
              {projList.length === 0 && <p className="rounded-[14px] border border-dashed border-stone-line p-6 text-center text-[14px] text-charcoal-600">Δεν υπάρχουν ακόμη έργα.</p>}
              <ul className="space-y-2">
                {projList.map((p, i) => {
                  const pc = projCfg(p.id);
                  return (
                    <li key={p.id} {...pdnd.item(i)} className={`flex flex-wrap items-center gap-3 rounded-xl border border-stone-line bg-white px-3 py-2.5 ${pdnd.cls(i)} ${pc.shown ? '' : 'opacity-60'}`}>
                      <GripVertical size={16} className="cursor-grab text-charcoal-600/50" />
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg icon-tile"><Building2 size={16} /></span>
                      <span className="min-w-[160px] flex-1">
                        <span className="block text-[14px] font-semibold text-charcoal" data-no-tr>{p.name}</span>
                        <span className="flex flex-wrap gap-x-1.5 text-[12.5px] text-charcoal-600">
                          {p.location && <span data-no-tr>{p.location}</span>}
                          <span><span className="tabular-nums">{p.available}/{p.total}</span> <span>διαθέσιμες</span></span>
                          {p.fromPrice ? <span><span>από</span> <span className="tabular-nums">{formatCurrency(p.fromPrice)}</span></span> : null}
                        </span>
                      </span>
                      <input className="input h-8 w-full py-1 text-[13px] sm:w-64" disabled={!canEdit} placeholder="Σύντομη περιγραφή στην εφαρμογή" value={pc.tagline ?? ''} onChange={(e) => setProj(p.id, { tagline: e.target.value })} />
                      <button type="button" disabled={!canEdit} onClick={() => setProj(p.id, { shown: !pc.shown })} className={`rounded-full px-3 py-1 text-[12px] font-semibold ${pc.shown ? 'bg-forest text-white' : 'border border-stone-line text-charcoal-600'}`}>{pc.shown ? 'Εμφανίζεται' : 'Κρυφό'}</button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

        </div>

        <div className="xl:sticky xl:top-32">
          <div className="mb-3 flex justify-center"><KindSwitch kind={kind} onChange={setKind} /></div>
          <Phone kind={kind} cfg={cfg} company={company} stats={stats}
            projects={projList.filter((p) => projCfg(p.id).shown).map((p) => ({ ...p, tagline: projCfg(p.id).tagline }))} />
        </div>
      </div>
      )}

      {adding && (
        <Modal open onClose={() => setAdding(false)} size="lg" title="Προσθήκη μπλοκ" description={kind === 'admin' ? 'Εφαρμογή ομάδας' : 'Εφαρμογή πελατών'}>
          <ModalBody>
            {missing.length === 0 ? <p className="text-[14px] text-charcoal-600">Όλα τα μπλοκ είναι ήδη στην οθόνη.</p> : (
              <div className="grid gap-2 sm:grid-cols-2">
                {missing.map((b) => (
                  <button key={b.key} type="button" onClick={() => { setMid([...mid, { key: b.key, on: true }]); setAdding(false); }} className="rounded-xl border border-stone-line bg-white p-3 text-left hover:border-forest/40">
                    <p className="text-[14px] font-semibold text-charcoal">{b.label}</p><p className="text-[12.5px] text-charcoal-600">{b.hint}</p>
                  </button>
                ))}
              </div>
            )}
          </ModalBody>
        </Modal>
      )}
      {editBlock && (
        <BlockDialog block={editBlock} def={DEF[editBlock.key]} onClose={() => setEditing(null)}
          onSave={(nb) => { setMid(mid.map((x) => (x.key === nb.key ? nb : x))); setEditing(null); }}
          onRemove={() => { setMid(mid.filter((x) => x.key !== editBlock.key)); setEditing(null); }} />
      )}
    </div>
  );
}

function KindSwitch({ kind, onChange }: { kind: MobileAppKind; onChange: (k: MobileAppKind) => void }) {
  return (
    <span className="inline-flex gap-1 rounded-xl border border-stone-line bg-white p-1" role="tablist">
      {KIND_OPTIONS.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => onChange(k)}
          className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-medium transition-colors ${kind === k ? 'bg-forest text-white' : 'text-charcoal-600 hover:bg-stone-100'}`}>
          {k === 'admin' ? <Users size={13} /> : <User size={13} />} {l}
        </button>
      ))}
    </span>
  );
}

function BlockDialog({ block, def, onClose, onSave, onRemove }: { block: MobileBlock; def: BlockDef; onClose: () => void; onSave: (b: MobileBlock) => void; onRemove: () => void }) {
  const [title, setTitle] = useState(block.title ?? '');
  const [text, setText] = useState(block.text ?? '');
  const [on, setOn] = useState(block.on);
  const [image, setImage] = useState(block.image ?? '');
  const [button, setButton] = useState(block.button ?? '');
  const [link, setLink] = useState(block.link ?? '');
  const lbl = 'mb-1 block text-[12px] font-semibold uppercase tracking-wide text-charcoal-600';
  return (
    <Modal open onClose={onClose} size="lg" title="Επεξεργασία μπλοκ" description={def.hint}>
      <ModalBody className="space-y-4">
        <label className="block"><span className={lbl}>Τίτλος</span>
          <input className="input text-sm" value={title} placeholder={def.label} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {def.text && (
          <label className="block"><span className={lbl}>Κείμενο</span>
            <textarea rows={3} className="input text-sm" value={text} maxLength={400} onChange={(e) => setText(e.target.value)} placeholder="Το μήνυμα που θα δουν" />
          </label>
        )}
        {def.image && (
          <div><span className={lbl}>Εικόνα</span>
            <AppImageUpload value={image} onChange={setImage} folder={`blocks/${block.key}`} />
          </div>
        )}
        {def.button && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className={lbl}>Ετικέτα κουμπιού</span>
              <input className="input text-sm" value={button} maxLength={40} onChange={(e) => setButton(e.target.value)} placeholder="π.χ. Δείτε περισσότερα" />
            </label>
            <label className="block"><span className={lbl}>Σύνδεσμος</span>
              <input className="input text-sm" value={link} maxLength={300} onChange={(e) => setLink(e.target.value)} placeholder="https://…" data-no-tr />
            </label>
          </div>
        )}
        <div className="flex items-center gap-3 rounded-xl border border-stone-line px-4 py-3">
          <span className="flex-1"><span className="block text-[14px] font-medium text-charcoal">Εμφανίζεται</span><span className="block text-[12.5px] text-charcoal-600">Κρυμμένο μπλοκ μένει στη λίστα αλλά δεν φαίνεται στο κινητό.</span></span>
          <Switch on={on} onChange={setOn} label="Εμφανίζεται" />
        </div>
      </ModalBody>
      <ModalFooter className="items-center">
        <button type="button" onClick={onRemove} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[14px] text-signal-danger hover:bg-signal-danger/10"><Trash2 size={14} /> Αφαίρεση</button>
        <span className="ml-auto flex gap-2">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-[10px] border border-stone-line px-4 text-[14px] text-charcoal hover:border-forest/30">Άκυρο</button>
          <button type="button" onClick={() => onSave({ key: block.key, on, ...(title.trim() ? { title: title.trim() } : {}), ...(text.trim() ? { text: text.trim() } : {}), ...(image ? { image } : {}), ...(button.trim() ? { button: button.trim() } : {}), ...(link.trim() ? { link: link.trim() } : {}) })} className="inline-flex h-9 items-center rounded-[10px] bg-forest px-4 text-[14px] font-medium text-white hover:bg-forest/90">Εφαρμογή</button>
        </span>
      </ModalFooter>
    </Modal>
  );
}

function LockedRow({ label, hint }: { label: string; hint: string }) {
  return <li className="flex items-center gap-3 rounded-xl border border-stone-line bg-stone-50 px-3 py-2.5"><Lock size={15} className="shrink-0 text-charcoal-600/60" /><span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold text-charcoal-600">{label}</span><span className="block truncate text-[12.5px] text-charcoal-600/80">{hint}</span></span></li>;
}
/** Αναδιπλούμενη εξήγηση, όπως το «How the home screen builder works». */
function HowItWorks() {
  return (
    <details className="group rounded-xl border border-stone-line bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[14px] font-medium text-charcoal [&::-webkit-details-marker]:hidden">
        <HelpCircle size={15} className="text-forest" /><span className="flex-1">Πώς λειτουργεί η αρχική οθόνη</span>
        <ChevronDown size={15} className="text-charcoal-600 transition-transform group-open:rotate-180" />
      </summary>
      <ul className="list-disc space-y-1.5 border-t border-stone-line px-4 py-3 pl-8 text-[13px] text-charcoal-600">
        <li>Τα μπλοκ εμφανίζονται στο κινητό με τη σειρά της λίστας, από πάνω προς τα κάτω.</li>
        <li>Σύρετε ένα μπλοκ από τη λαβή για να αλλάξετε τη σειρά του. Η κεφαλίδα και το υποσέλιδο είναι κλειδωμένα.</li>
        <li>Με το μολύβι αλλάζετε τίτλο, κείμενο, εικόνα και κουμπί· με το μάτι κρύβετε ένα μπλοκ χωρίς να το σβήσετε.</li>
        <li>Ο διακόπτης πάνω από το κινητό αλλάζει ανάμεσα στην εφαρμογή πελατών και την εφαρμογή ομάδας.</li>
        <li>Τίποτα δεν φτάνει στο κινητό μέχρι να πατήσετε «Αποθήκευση διάταξης». Αν φύγετε από τη σελίδα χωρίς αποθήκευση, θα σας ζητηθεί επιβεβαίωση.</li>
        <li>Ένα μπλοκ χωρίς περιεχόμενο (π.χ. χωρίς πληρωμές) δεν εμφανίζεται στον πελάτη.</li>
      </ul>
    </details>
  );
}

/** Ζωντανή προεπισκόπηση της αρχικής οθόνης σε κινητό (πελάτες ή ομάδα). */
function Phone({ kind, cfg, projects, company, stats }: { kind: MobileAppKind; cfg: MobileAppSettings; projects: (MobileProjectInfo & { tagline?: string })[]; company: string; stats: AdminPreviewStats }) {
  // Η ίδια οθόνη με την πραγματική εφαρμογή (/app, /team), σε κλίμακα 80%.
  const shown = cfg.projects.length ? projects.filter((p) => cfg.projects.find((x) => x.id === p.id)?.shown !== false) : projects;
  const withTag = shown.map((p) => ({ ...p, tagline: cfg.projects.find((x) => x.id === p.id)?.tagline ?? p.tagline }));
  const tabs = kind === 'admin' ? adminTabs(sampleAdminData(company, stats.me, stats, withTag).modules) : customerTabs('/buyer');
  return (
    <div>
      <div className="mx-auto w-[300px] max-w-full rounded-[42px] bg-[#2b2a27] p-2.5 shadow-overlay">
        <div className="relative h-[600px] overflow-hidden rounded-[34px] bg-stone-50">
          <div className="origin-top-left" style={{ width: 350, height: 750, transform: 'scale(0.8)' }}>
            <div className="flex items-center justify-between bg-stone-50 px-6 pb-1 pt-3 text-[12px] font-semibold text-charcoal"><span>9:41</span><span className="h-5 w-24 rounded-full bg-charcoal" /><span>●●●</span></div>
            <div className="h-[calc(100%-32px)]">
              <AppHome kind={kind} cfg={cfg} preview tabs={tabs}
                customer={kind === 'customer' ? sampleCustomerData(company, withTag) : undefined}
                admin={kind === 'admin' ? sampleAdminData(company, stats.me, stats, withTag) : undefined} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
