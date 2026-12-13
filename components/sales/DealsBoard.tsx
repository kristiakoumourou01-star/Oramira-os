'use client';

import { PopSelect } from '@/components/ui/PopSelect';
import { useEffect, useMemo, useRef, useState, useTransition, type DragEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Archive, Filter, ChevronRight, ChevronDown, AlertTriangle, X, Trophy, ThumbsDown, ThumbsUp,
  Trash2, ArrowRightLeft, Plus, Search, Phone, Users, CheckSquare, Flag, Mail, Utensils, Home, ArchiveRestore, Clock, Pencil, UserPlus, Megaphone,
} from 'lucide-react';
import { StageEditor } from '@/components/sales/StageEditor';
import type { LeadListItem } from '@/lib/leads-shared';
import { dealTitle, dealValue } from '@/lib/leads-shared';
import { CLOSED, LABEL_CLASS, lateBy, pipelineOf, stageOf, type PipelineSettings, type StageDef } from '@/lib/pipeline-shared';
import { ACTIVITY_TYPES, activityLabel, activityState, type ActivityState } from '@/lib/activity-types';
import { formatCurrency } from '@/lib/format';
import { updateLeadStatus, setLeadPipeline } from '@/app/actions/leads';
import { addFollowUp, completeAndNext, getDealActivities, type DealActivity } from '@/app/actions/follow-ups';
import { setDealsArchived, updateDeal } from '@/app/actions/sales-deals';
import { DeleteLeadDialog } from '@/components/crm/DeleteLeadDialog';
import { LeadManager } from '@/components/crm/LeadManager';
import { LeadDrawer } from '@/components/crm/LeadDrawer';
import { DATE_TAG, currentLocale, tx } from '@/lib/locale-shared';
import { claimLead } from '@/app/actions/lead-claim';
import { BoardLane } from '@/components/ui/BoardLane';

export interface Agent { id: string; full_name: string | null }
type View = 'board' | 'list' | 'forecast' | 'archive';
type Sort = 'activity' | 'value' | 'created' | 'title' | 'close' | 'owner';
interface Cond { label: string; owner: string; activity: '' | ActivityState; rotten: boolean; valueMin: string; valueMax: string; closeFrom: string; closeTo: string; source: string }
const NO_COND: Cond = { label: '', owner: '', activity: '', rotten: false, valueMin: '', valueMax: '', closeFrom: '', closeTo: '', source: '' };

const ACT_ICON: Record<string, any> = { call: Phone, meeting: Users, task: CheckSquare, deadline: Flag, email: Mail, lunch: Utensils, viewing: Home };
const STATE_STYLE: Record<ActivityState, { cls: string; title: string }> = {
  none: { cls: 'text-amber-500', title: 'Καμία προγραμματισμένη activity' },
  overdue: { cls: 'bg-signal-danger text-white', title: 'Καθυστερημένη activity' },
  today: { cls: 'bg-forest text-white', title: 'Activity σήμερα' },
  planned: { cls: 'bg-charcoal-600/30 text-white', title: 'Προγραμματισμένη activity' },
};
const initials = (n: string | null | undefined) => (n ?? '?').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
const isClosed = (s: string) => s === 'won' || (CLOSED as readonly string[]).includes(s);
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const lastDayOf = (ym: string) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m, 0); return `${y}-${String(m).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const MONTHS = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μάι', 'Ιούν', 'Ιούλ', 'Αύγ', 'Σεπ', 'Οκτ', 'Νοέ', 'Δεκ'];

/**
 * Sales → Deals: ο πίνακας του Pipedrive. Στήλες = στάδια (σύνολο αξίας ·
 * αριθμός), κάρτες με τίτλο, πρόσωπο, αξία, υπεύθυνο και ένδειξη επόμενης
 * activity, «σάπια» deals (πέρασαν το όριο ημερών του σταδίου), drag & drop,
 * κάτω μπάρα Διαγραφή / Lost / Won / Μετακίνηση / Αρχείο, φίλτρα, ταξινόμηση,
 * και προβολές Πίνακας · Λίστα · Forecast · Αρχείο.
 */
/** Απαλό χρώμα ανά στάδιο: από άμμο → φασκόμηλο → πράσινο Oramira (RGB χωρίς κόμματα για rgb(… / a)). */
const STAGE_TONES = ['191 171 136', '201 160 99', '184 146 92', '150 160 110', '110 150 112', '74 134 104', '47 110 84', '17 49 36'];
function stageRgb(st: { color?: string }, i: number, n: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(st.color ?? '');
  return m ? `${parseInt(m[1], 16)} ${parseInt(m[2], 16)} ${parseInt(m[3], 16)}` : stageTone(i, n);
}
function stageTone(i: number, n: number): string {
  if (n <= 1) return STAGE_TONES[STAGE_TONES.length - 1];
  return STAGE_TONES[Math.round((i / (n - 1)) * (STAGE_TONES.length - 1))];
}

export function DealsBoard({ leads: initial, cfg, rawCfg, canEditStages = false, canClaim = false, agents, currentUserId, initialView = 'board' }: { leads: LeadListItem[]; cfg: PipelineSettings; rawCfg?: PipelineSettings; canEditStages?: boolean; canClaim?: boolean; agents: Agent[]; currentUserId: string; initialView?: View }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [leads, setLeads] = useState(initial);
  useEffect(() => setLeads(initial), [initial]);
  const [view, setView] = useState<View>(initialView);
  // Οι κάρτες κορυφής (Pipeline · Λίστα · Πρόβλεψη) αλλάζουν την προβολή μέσω ?view=.
  useEffect(() => setView(initialView), [initialView]);
  const [pipeKey, setPipeKey] = useState(cfg.defaultKey);
  const [owner, setOwner] = useState<string>('everyone');
  const [showClosed, setShowClosed] = useState(false);
  const [sort, setSort] = useState<Sort>('activity');
  const [q, setQ] = useState('');
  const [cond, setCond] = useState<Cond>(NO_COND);
  const [filterOpen, setFilterOpen] = useState(false);
  const [preset, setPreset] = useState<'all' | 'rotten' | 'noact' | 'closepast' | 'old3m' | 'won' | 'lost'>('all');
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [lostFor, setLostFor] = useState<LeadListItem | null>(null);
  const [moveFor, setMoveFor] = useState<LeadListItem | null>(null);
  const [delFor, setDelFor] = useState<LeadListItem | null>(null);
  const [actFor, setActFor] = useState<LeadListItem | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editStages, setEditStages] = useState(false);
  // Ο πίνακας κυλά δεξιά/αριστερά: (α) όσο σέρνετε deal κοντά στην άκρη, (β) σέρνοντας τον κενό χώρο.
  const scrollRef = useRef<HTMLDivElement>(null);
  // Το ταμπλό έχει δικό του κατακόρυφο scroll (για να μένουν σταθεροί οι τίτλοι των σταδίων).
  // Μέχρι να φτάσει το ταμπλό στην κορυφή της οθόνης, η ρόδα του ποντικιού κυλά τη σελίδα.
  useEffect(() => {
    const el = scrollRef.current; if (!el) return;
    const pageScroller = (): HTMLElement => {
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      return (p ?? document.scrollingElement ?? document.documentElement) as HTMLElement;
    };
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const page = pageScroller();
      const top = el.getBoundingClientRect().top;
      const headerH = 72;
      if (e.deltaY > 0 && top > headerH + 1 && page.scrollTop + page.clientHeight < page.scrollHeight - 1) {
        e.preventDefault(); page.scrollTop += Math.min(e.deltaY, top - headerH);
      } else if (e.deltaY < 0 && el.scrollTop <= 0) {
        e.preventDefault(); page.scrollTop += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [view]);
  const edge = useRef<{ v: number; raf: number | null }>({ v: 0, raf: null });
  const stopEdge = () => { edge.current.v = 0; if (edge.current.raf) cancelAnimationFrame(edge.current.raf); edge.current.raf = null; };
  const edgeScroll = (clientX: number) => {
    const el = scrollRef.current; if (!el) return;
    const r = el.getBoundingClientRect(); const Z = 90;
    const v = clientX < r.left + Z ? -Math.ceil((r.left + Z - clientX) / 6) : clientX > r.right - Z ? Math.ceil((clientX - (r.right - Z)) / 6) : 0;
    edge.current.v = Math.max(-24, Math.min(24, v));
    if (edge.current.v && !edge.current.raf) {
      const tick = () => { const e = scrollRef.current; if (!e || !edge.current.v) { edge.current.raf = null; return; } e.scrollLeft += edge.current.v; edge.current.raf = requestAnimationFrame(tick); };
      edge.current.raf = requestAnimationFrame(tick);
    }
  };
  useEffect(() => { if (!drag) stopEdge(); }, [drag]);
  const pan = useRef<{ x: number; left: number; id: number } | null>(null);
  const onPanDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[draggable="true"],button,a,input,select,textarea,label')) return;
    const el = scrollRef.current; if (!el || el.scrollWidth <= el.clientWidth) return;
    pan.current = { x: e.clientX, left: el.scrollLeft, id: e.pointerId };
    el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing';
  };
  const onPanMove = (e: React.PointerEvent<HTMLDivElement>) => { const p = pan.current; const el = scrollRef.current; if (p && el) el.scrollLeft = p.left - (e.clientX - p.x); };
  const onPanUp = () => { const el = scrollRef.current; if (pan.current && el) { try { el.releasePointerCapture(pan.current.id); } catch { /* */ } el.style.cursor = ''; } pan.current = null; };
  const now = Date.now();
  useEffect(() => { try { const v = localStorage.getItem('oramira:deals'); if (v) { const x = JSON.parse(v); if (x.pipeKey && cfg.pipelines.some((p) => p.key === x.pipeKey)) setPipeKey(x.pipeKey); if (x.sort) setSort(x.sort); if (x.owner) setOwner(x.owner); } } catch { /* */ } }, [cfg.pipelines]);
  useEffect(() => { try { localStorage.setItem('oramira:deals', JSON.stringify({ pipeKey, sort, owner })); } catch { /* */ } }, [pipeKey, sort, owner]);

  const pipe = pipelineOf(cfg, pipeKey);
  const columns = pipe.stages.filter((s) => s.status !== 'won');
  const wonStage = pipe.stages.find((s) => s.status === 'won');
  const labelOf = (k: string) => cfg.dealLabels.find((l) => l.key === k);
  const nextOf = (l: LeadListItem) => l.next_follow_up ?? l.next_action_date ?? null;
  const rottenDays = (l: LeadListItem) => (isClosed(l.status) ? null : lateBy(pipe, l.status, l.stage_entered_at, now, l.stage));

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    const vmin = cond.valueMin ? Number(cond.valueMin) : null, vmax = cond.valueMax ? Number(cond.valueMax) : null;
    return leads.filter((l) => {
      if (pipelineOf(cfg, l.pipeline).key !== pipe.key) return false;
      const own = owner === 'me' ? currentUserId : owner;
      if (own !== 'everyone' && (own === 'none' ? l.owner_id : l.owner_id !== own)) return false;
      if (t && ![dealTitle(l), l.full_name, l.email, l.phone].some((x) => (x ?? '').toLowerCase().includes(t))) return false;
      if (cond.label && !(l.labels ?? []).includes(cond.label)) return false;
      if (cond.owner && l.owner_id !== cond.owner) return false;
      if (cond.source && l.source !== cond.source) return false;
      if (cond.activity && activityState(nextOf(l)) !== cond.activity) return false;
      if (cond.rotten && !(rottenDays(l) ?? 0)) return false;
      const v = dealValue(l);
      if (vmin !== null && v < vmin) return false;
      if (vmax !== null && v > vmax) return false;
      if (cond.closeFrom && (!l.expected_close_date || l.expected_close_date < cond.closeFrom)) return false;
      if (cond.closeTo && (!l.expected_close_date || l.expected_close_date > cond.closeTo)) return false;
      if (preset === 'rotten' && !(rottenDays(l) ?? 0)) return false;
      if (preset === 'noact' && (isClosed(l.status) || activityState(nextOf(l)) !== 'none')) return false;
      if (preset === 'closepast' && (isClosed(l.status) || !l.expected_close_date || l.expected_close_date >= new Date().toISOString().slice(0, 10))) return false;
      if (preset === 'old3m' && (isClosed(l.status) || Date.now() - Date.parse(l.created_at) < 90 * 86400000)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads, pipe.key, owner, q, cond, currentUserId, preset]);

  const sorter = (a: LeadListItem, b: LeadListItem) => {
    switch (sort) {
      case 'value': return dealValue(b) - dealValue(a);
      case 'created': return b.created_at.localeCompare(a.created_at);
      case 'title': return dealTitle(a).localeCompare(dealTitle(b), 'el');
      case 'close': return (a.expected_close_date ?? '9999').localeCompare(b.expected_close_date ?? '9999');
      case 'owner': return (a.owner_name ?? '~').localeCompare(b.owner_name ?? '~', 'el');
      default: return (nextOf(a) ?? '9999').localeCompare(nextOf(b) ?? '9999');
    }
  };
  const live = filtered.filter((l) => !l.archived_at);
  const open = live.filter((l) => !isClosed(l.status));
  const byStage = (st: StageDef) => open.filter((l) => stageOf(pipe, l.status, l.stage)?.key === st.key).sort(sorter);
  // Οι στήλες Won / Lost φαίνονται πάντα: τα πρόσφατα (30 μέρες), ή όλα με «Κλειστά deals».
  const allClosed = showClosed || preset === 'won' || preset === 'lost';
  const recent = (iso: string | null | undefined, fallback: string) => Date.now() - Date.parse(iso ?? fallback) < 30 * 86400000;
  const wonAll = live.filter((l) => l.status === 'won');
  const lostAll = live.filter((l) => isClosed(l.status) && l.status !== 'won');
  const won = (allClosed ? wonAll : wonAll.filter((l) => recent(l.won_at, l.created_at))).sort(sorter);
  const lost = (allClosed ? lostAll : lostAll.filter((l) => recent(l.lost_at, l.created_at))).sort(sorter);
  const dropClosed = (kind: 'won' | 'lost') => { const l = leads.find((x) => x.id === drag); setDrag(null); setOver(null); if (!l || isClosed(l.status)) return; if (kind === 'won') markWon(l); else setLostFor(l); };
  const total = open.reduce((s, l) => s + dealValue(l), 0);
  const weighted = open.reduce((s, l) => s + dealValue(l) * ((stageOf(pipe, l.status, l.stage)?.probability ?? 0) / 100), 0);
  const condCount = Object.entries(cond).filter(([, v]) => v !== '' && v !== false).length;

  const patchLocal = (id: string, p: Partial<LeadListItem>) => setLeads((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const moveTo = (l: LeadListItem, st: StageDef) => {
    if (stageOf(pipe, l.status, l.stage)?.key === st.key && !isClosed(l.status)) return;
    patchLocal(l.id, { status: st.status, stage: st.key, stage_entered_at: new Date().toISOString() });
    start(async () => { await updateLeadStatus(l.id, st.status, undefined, undefined, st.key); router.refresh(); });
  };
  const markWon = (l: LeadListItem) => { patchLocal(l.id, { status: 'won', stage: wonStage?.key ?? 'won', won_at: new Date().toISOString() }); start(async () => { await updateLeadStatus(l.id, 'won', undefined, undefined, wonStage?.key ?? null); setMsg(`«${dealTitle(l)}» → Won 🎉`); router.refresh(); }); };
  const archive = (ids: string[], on: boolean) => { ids.forEach((id) => patchLocal(id, { archived_at: on ? new Date().toISOString() : null })); start(async () => { const r = await setDealsArchived(ids, on); setMsg(r.ok ? (on ? 'Μεταφέρθηκε στο αρχείο.' : 'Επανήλθε από το αρχείο.') : r.error); router.refresh(); }); };
  const claim = (l: LeadListItem) => {
    patchLocal(l.id, { owner_id: currentUserId, owner_name: agents.find((a) => a.id === currentUserId)?.full_name ?? null, in_inbox: false });
    start(async () => { const r = await claimLead(l.id); setMsg(r.ok ? `«${dealTitle(l)}» → στα δικά σας.` : r.error); if (!r.ok) patchLocal(l.id, { owner_id: null, owner_name: null }); router.refresh(); });
  };
  const dealOf = (id: string | null) => leads.find((x) => x.id === id) ?? null;

  const onCardDragStart = (e: DragEvent, id: string) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); setDrag(id); };
  const dropZone = (key: string, onDrop: (l: LeadListItem) => void) => ({
    onDragOver: (e: DragEvent) => { if (drag) { e.preventDefault(); setOver(key); } },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => { e.preventDefault(); const l = dealOf(drag); setDrag(null); setOver(null); if (l) onDrop(l); },
  });

  // Συνάρτηση (όχι component), για να μη ξαναφτιάχνεται η κάρτα όσο τη σέρνετε.
  const card = (l: LeadListItem) => {
    const st = activityState(nextOf(l));
    const rot = rottenDays(l);
    const Ic = ACT_ICON[l.next_activity_type ?? ''] ?? ChevronRight;
    return (
      <div key={l.id} draggable={!pending} onDragStart={(e) => onCardDragStart(e, l.id)} onDragEnd={() => { setDrag(null); setOver(null); }} onClick={() => setOpenId(l.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setOpenId(l.id); }}
        className={`group relative rounded-xl border border-stone-line bg-white px-3 py-2.5 text-sm shadow-[0_1px_3px_rgba(17,49,36,0.08)] transition hover:border-forest/40 hover:shadow-[0_4px_16px_-6px_rgba(17,49,36,0.22)] ${rot ? 'shadow-[inset_3px_0_0_0_rgb(251_113_133)]' : ''} ${drag === l.id ? 'opacity-40' : ''} cursor-grab active:cursor-grabbing`}>
        {l.ad_name && <span className="mb-1.5 inline-flex max-w-full items-center gap-1 rounded-md bg-forest/[0.08] px-1.5 py-0.5 text-[11px] font-semibold text-forest" title="Διαφήμιση"><Megaphone size={11} className="shrink-0" /><span className="truncate" data-no-tr>{l.ad_name}</span></span>}
        <p className="block pr-6 font-semibold leading-snug text-charcoal group-hover:text-forest" data-no-tr>{dealTitle(l)}</p>
        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-charcoal-600/80"><Clock size={11} className="shrink-0" /><span>Ήρθε</span> <span className="tabular-nums" data-no-tr>{new Date(l.created_at).toLocaleString(DATE_TAG[currentLocale().lang], { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></p>
        {!isClosed(l.status) && (
          <span className="absolute right-2 top-2 hidden gap-1 group-hover:flex">
            <button type="button" onClick={(e) => { e.stopPropagation(); markWon(l); }} title="Won" aria-label="Won" className="flex h-6 items-center rounded-md border border-forest/25 bg-white px-1.5 text-[11px] font-semibold text-forest hover:bg-forest/[0.06]"><ThumbsUp size={12} /></button>
            <button type="button" onClick={(e) => { e.stopPropagation(); setLostFor(l); }} title="Lost" aria-label="Lost" className="flex h-6 items-center rounded-md border border-rose-300 bg-white px-1.5 text-[11px] font-semibold text-signal-danger hover:bg-rose-50"><ThumbsDown size={12} /></button>
          </span>
        )}
        {l.title && l.full_name && <p className="truncate text-xs text-charcoal-600/70" data-no-tr>{l.full_name}</p>}
        {(l.labels ?? []).length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">{(l.labels ?? []).map((k) => { const lb = labelOf(k); return lb ? <span key={k} className={`rounded-full border px-2 py-px text-[10px] font-semibold ${LABEL_CLASS[lb.color]}`}>{lb.name}</span> : null; })}</div>
        )}
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            {l.owner_id
              ? <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-forest text-[9px] font-semibold text-white" title={l.owner_name ?? ''} data-no-tr>{initials(l.owner_name)}</span>
              : <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-amber-500 text-[10px] font-semibold text-amber-600" title="Χωρίς υπεύθυνο">?</span>}
            <span className="truncate text-xs font-medium text-charcoal-600">{dealValue(l) ? formatCurrency(dealValue(l)) : '€0'}</span>
          </span>
          {l.status === 'won' ? <span className="rounded bg-forest px-1.5 text-[10px] font-semibold uppercase text-white">Won</span>
            : isClosed(l.status) ? <span className="rounded bg-signal-danger px-1.5 text-[10px] font-semibold uppercase text-white">Lost</span>
            : (
              <button type="button" onClick={(e) => { e.stopPropagation(); setActFor(l); }} title={STATE_STYLE[st].title} aria-label={STATE_STYLE[st].title}
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${st === 'none' ? '' : STATE_STYLE[st].cls}`}>
                {st === 'none' ? <AlertTriangle size={15} className={STATE_STYLE.none.cls} /> : <Ic size={11} strokeWidth={2.5} />}
              </button>
            )}
        </div>
        {!l.owner_id && !isClosed(l.status) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-px text-[10px] font-semibold text-amber-800">Χωρίς υπεύθυνο</span>
            {!l.last_contacted_at && <span className="rounded-full border border-stone-line bg-white px-2 py-px text-[10px] font-medium text-charcoal-600">Χωρίς κλήση</span>}
            {canClaim && <button type="button" disabled={pending} onClick={(e) => { e.stopPropagation(); claim(l); }} className="ml-auto inline-flex h-6 items-center gap-1 rounded-md bg-forest px-2 text-[11px] font-semibold text-white hover:bg-forest/90"><UserPlus size={11} /> Ανάληψη</button>}
          </div>
        )}
        {rot ? <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700"><Clock size={11} /> {rot} μ. πάνω από το όριο</p> : null}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Μπάρα εργαλείων — όπως στο Pipedrive */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center">
          <PopSelect ariaLabel="Pipeline" width="min-w-[150px]" value={pipe.key} onChange={setPipeKey} options={cfg.pipelines.map((p) => [p.key, p.name] as [string, string])} />
          {canEditStages && <button type="button" onClick={() => setEditStages(true)} title="Επεξεργασία σταδίων" aria-label="Επεξεργασία σταδίων" className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg border border-stone-line text-charcoal-600 hover:border-forest/30 hover:text-forest"><Pencil size={14} /></button>}
        </div>
        {editStages && <StageEditor cfg={rawCfg ?? cfg} pipelineKey={pipe.key} onClose={() => setEditStages(false)} />}
        {view !== 'list' && <PopSelect searchable ariaLabel="Υπεύθυνος" width="min-w-[140px]" value={owner} onChange={setOwner} options={[['everyone', 'Όλοι'], ['me', 'Τα δικά μου'], ['none', 'Χωρίς υπεύθυνο'], ...agents.map((a) => [a.id, a.full_name ?? '—'] as [string, string])]} />}
        <label className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-charcoal-600/50" />
          <input className="input h-8 w-48 py-1 pl-8 text-[13px]" placeholder="Αναζήτηση deal…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <PopSelect ariaLabel="Αποθηκευμένα φίλτρα" width="min-w-[190px]" value={preset}
          onChange={(v) => { const x = v as typeof preset; setPreset(x); if (x === 'won' || x === 'lost') { setShowClosed(true); setView('board'); } }}
          options={[['all', 'Όλα τα ανοιχτά deals'], ['rotten', '«Σάπια» deals'], ['noact', 'Χωρίς προγραμματισμένη activity'], ['closepast', 'Αναμ. κλείσιμο στο παρελθόν'], ['old3m', 'Πάνω από 3 μήνες'], ['won', 'Won deals'], ['lost', 'Lost deals']]} />
        <div className="relative">
          <button type="button" onClick={() => setFilterOpen((x) => !x)} className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors ${condCount || filterOpen ? 'border-forest bg-forest text-white' : 'border-stone-line text-charcoal hover:border-forest/30'}`}><Filter size={13} /> Φίλτρα{condCount ? ` (${condCount})` : ''}</button>
          {filterOpen && (
            <div className="anim-pop absolute left-0 top-full z-30 mt-1 w-[min(320px,calc(100vw-2rem))] space-y-2 rounded-xl border border-stone-line bg-white p-3 shadow-overlay">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <label className="col-span-2"><span className="text-xs text-charcoal-600/70">Label</span>
                  <PopSelect width="w-full" value={cond.label} onChange={(v) => setCond({ ...cond, label: v })} options={[['', 'Όλα'], ...cfg.dealLabels.map((l) => [l.key, l.name] as [string, string])]} /></label>
                <label className="col-span-2"><span className="text-xs text-charcoal-600/70">Activity</span>
                  <PopSelect width="w-full" value={cond.activity} onChange={(v) => setCond({ ...cond, activity: v as Cond['activity'] })} options={[['', 'Όλες'], ['none', 'Χωρίς activity'], ['overdue', 'Καθυστερημένη'], ['today', 'Σήμερα'], ['planned', 'Προγραμματισμένη']]} /></label>
                <label className="col-span-2"><span className="text-xs text-charcoal-600/70">Πηγή</span>
                  <PopSelect width="w-full" value={cond.source} onChange={(v) => setCond({ ...cond, source: v })} options={[['', 'Όλες'], ...[...new Set(leads.map((l) => l.source).filter(Boolean))].map((x) => [x, x] as [string, string])]} /></label>
                <label><span className="text-xs text-charcoal-600/70">Αξία από €</span><input className="input py-1" inputMode="numeric" value={cond.valueMin} onChange={(e) => setCond({ ...cond, valueMin: e.target.value.replace(/\D/g, '') })} /></label>
                <label><span className="text-xs text-charcoal-600/70">έως €</span><input className="input py-1" inputMode="numeric" value={cond.valueMax} onChange={(e) => setCond({ ...cond, valueMax: e.target.value.replace(/\D/g, '') })} /></label>
                <label><span className="text-xs text-charcoal-600/70">Κλείσιμο από</span><input type="date" className="input py-1" value={cond.closeFrom} onChange={(e) => setCond({ ...cond, closeFrom: e.target.value })} /></label>
                <label><span className="text-xs text-charcoal-600/70">έως</span><input type="date" className="input py-1" value={cond.closeTo} onChange={(e) => setCond({ ...cond, closeTo: e.target.value })} /></label>
                <label className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={cond.rotten} onChange={(e) => setCond({ ...cond, rotten: e.target.checked })} /> Μόνο «σάπια» (πέρασαν το όριο ημερών)</label>
              </div>
              <div className="flex justify-between">
                <button type="button" className="btn-ghost text-xs" onClick={() => setCond(NO_COND)}>Καθαρισμός</button>
                <button type="button" className="btn-primary text-xs" onClick={() => setFilterOpen(false)}>Εφαρμογή</button>
              </div>
            </div>
          )}
        </div>
        {view === 'board' && <label className="flex items-center gap-1.5 text-[13px] text-charcoal-600"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Κλειστά deals</label>}
        <button type="button" onClick={() => setView(view === 'archive' ? initialView === 'archive' ? 'board' : initialView : 'archive')} aria-pressed={view === 'archive'}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors ${view === 'archive' ? 'border-forest bg-forest text-white' : 'border-stone-line text-charcoal hover:border-forest/30'}`}><Archive size={13} /> Αρχείο</button>
        {view !== 'list' && <label className="flex items-center gap-1.5 text-[13px] text-charcoal-600 sm:ml-auto">Ταξινόμηση:
          <PopSelect ariaLabel="Ταξινόμηση" width="min-w-[150px]" value={sort} onChange={(v) => setSort(v as Sort)} options={[['activity', 'Επόμενη activity'], ['value', 'Αξία'], ['created', 'Νεότερα'], ['close', 'Ημ. κλεισίματος'], ['title', 'Τίτλος'], ['owner', 'Υπεύθυνος']]} />
        </label>}
      </div>
      <p className="text-sm text-charcoal-600"><span className="font-semibold text-charcoal">{formatCurrency(total)}</span> · {open.length} deals <span className="text-charcoal-600/60">· σταθμισμένη {formatCurrency(Math.round(weighted))}</span>{msg && <span className="ml-3 text-forest">{msg}</span>}</p>

      {view === 'board' && (
        <div ref={scrollRef} className="-mx-1 max-h-[calc(100vh-80px)] overflow-auto px-1 pb-24"
          onDragOver={(e) => { if (drag) edgeScroll(e.clientX); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) stopEdge(); }} onDrop={stopEdge}
          onPointerDown={onPanDown} onPointerMove={onPanMove} onPointerUp={onPanUp} onPointerCancel={onPanUp}>
          <div className="flex min-h-[calc(100vh-330px)] min-w-max gap-3">
            {preset !== 'won' && preset !== 'lost' && columns.map((st, i) => {
              const items = byStage(st);
              const sum = items.reduce((s, l) => s + dealValue(l), 0);
              const tone = stageRgb(st, i, columns.length);
              return (
                <div key={st.key} {...dropZone(st.key, (l) => moveTo(l, st))}
                  style={{ backgroundColor: `rgb(${tone} / ${over === st.key ? 0.18 : 0.07})`, boxShadow: over === st.key ? `inset 0 0 0 2px rgb(${tone} / 0.6)` : `inset 0 0 0 1px rgb(${tone} / 0.14)` }}
                  className="flex w-[280px] shrink-0 flex-col rounded-2xl transition-colors">
                  <div className="sticky top-0 z-10 rounded-t-2xl bg-white px-3.5 pb-2.5 pt-3" style={{ backgroundImage: `linear-gradient(rgb(${tone} / 0.07), rgb(${tone} / 0.07))` }}>
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: `rgb(${tone})`, boxShadow: `0 0 0 3px rgb(${tone} / 0.18)` }} />
                      <p className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight text-charcoal" data-no-tr>{st.label}</p>
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: `rgb(${tone} / 0.16)`, color: `rgb(${tone})` }}>{items.length}</span>
                    </div>
                    <p className="mt-1 text-xs text-charcoal-600/75"><span className="font-semibold text-charcoal">{formatCurrency(sum)}</span> · {st.probability}%</p>
                    <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full" style={{ backgroundColor: `rgb(${tone} / 0.15)` }}><div className="h-full rounded-full" style={{ width: `${Math.max(3, Math.min(100, st.probability))}%`, backgroundColor: `rgb(${tone})` }} /></div>
                  </div>
                  <div className="flex min-h-[120px] flex-1 flex-col gap-2 px-1.5 pb-2">
                    {items.map((l) => card(l))}
                    {items.length === 0 && !drag && <p className="mx-2 mt-2 rounded-xl border border-dashed py-6 text-center text-xs text-charcoal-600/50" style={{ borderColor: `rgb(${tone} / 0.3)` }}>Κανένα deal</p>}
                  </div>
                </div>
              );
            })}
            {preset !== 'lost' && <div onDragOver={(e) => { if (drag) { e.preventDefault(); setOver('__won'); } }} onDrop={(e) => { e.preventDefault(); dropClosed('won'); }}
              className={`flex w-[280px] shrink-0 flex-col rounded-2xl ring-1 ring-inset transition-colors ${over === '__won' ? 'bg-forest/10 ring-2 ring-forest' : 'bg-forest/[0.05] ring-forest/20'}`}>
              <div className="sticky top-0 z-10 rounded-t-2xl bg-white px-3.5 pb-2.5 pt-3" style={{ backgroundImage: 'linear-gradient(rgb(var(--c-forest) / 0.05), rgb(var(--c-forest) / 0.05))' }}>
                <div className="flex items-center gap-2"><ThumbsUp size={14} className="text-forest" /><p className="flex-1 text-[15px] font-semibold tracking-tight text-forest">Won</p><span className="rounded-full bg-forest/10 px-2 py-0.5 text-[11px] font-semibold text-forest">{won.length}</span></div>
                <p className="mt-1 text-xs text-charcoal-600/75"><span className="font-semibold text-charcoal">{formatCurrency(won.reduce((s, l) => s + dealValue(l), 0))}</span></p>
              </div>
              <div className="flex flex-col gap-2 px-1.5 pb-2">{won.map((l) => card(l))}</div>
              {drag && <p className="mx-3 mb-3 rounded-xl border-2 border-dashed border-forest/25 py-6 text-center text-xs font-medium text-forest">Αφήστε εδώ → Won</p>}
              {!allClosed && wonAll.length > won.length && <button type="button" onClick={() => setShowClosed(true)} className="px-3.5 pb-3 text-left text-xs text-charcoal-600/70 hover:text-forest">+{wonAll.length - won.length} παλαιότερα</button>}
            </div>}
            {preset !== 'won' && <div onDragOver={(e) => { if (drag) { e.preventDefault(); setOver('__lost'); } }} onDrop={(e) => { e.preventDefault(); dropClosed('lost'); }}
              className={`flex w-[280px] shrink-0 flex-col rounded-2xl ring-1 ring-inset transition-colors ${over === '__lost' ? 'bg-rose-100 ring-2 ring-rose-400' : 'bg-rose-50/60 ring-rose-200/70'}`}>
              <div className="sticky top-0 z-10 rounded-t-2xl bg-rose-50 px-3.5 pb-2.5 pt-3">
                <div className="flex items-center gap-2"><ThumbsDown size={14} className="text-signal-danger" /><p className="flex-1 text-[15px] font-semibold tracking-tight text-signal-danger">Lost</p><span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-signal-danger">{lost.length}</span></div>
                <p className="mt-1 text-xs text-charcoal-600/75"><span className="font-semibold text-charcoal">{formatCurrency(lost.reduce((s, l) => s + dealValue(l), 0))}</span></p>
              </div>
              <div className="flex flex-col gap-2 px-1.5 pb-2">{lost.map((l) => card(l))}</div>
              {drag && <p className="mx-3 mb-3 rounded-xl border-2 border-dashed border-rose-300 py-6 text-center text-xs font-medium text-signal-danger">Αφήστε εδώ → Lost</p>}
              {!allClosed && lostAll.length > lost.length && <button type="button" onClick={() => setShowClosed(true)} className="px-3.5 pb-3 text-left text-xs text-charcoal-600/70 hover:text-forest">+{lostAll.length - lost.length} παλαιότερα</button>}
            </div>}
          </div>
        </div>
      )}

      {/* Κάτω μπάρα όσο σέρνετε ένα deal — όπως στο Pipedrive */}
      {drag && view === 'board' && (
        <div className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 gap-2 border-t border-stone-line bg-white/95 p-3 shadow-overlay backdrop-blur md:left-[var(--sidebar-w,0px)]">
          {[
            { k: 'del', label: 'Διαγραφή', icon: Trash2, cls: 'border-stone-line text-charcoal-600', on: (l: LeadListItem) => setDelFor(l) },
            { k: 'lost', label: 'Lost', icon: ThumbsDown, cls: 'border-rose-300 text-signal-danger', on: (l: LeadListItem) => setLostFor(l) },
            { k: 'won', label: 'Won', icon: Trophy, cls: 'border-forest/25 text-forest', on: markWon },
            { k: 'move', label: 'Άλλο pipeline', icon: ArrowRightLeft, cls: 'border-stone-line text-charcoal-600', on: (l: LeadListItem) => setMoveFor(l) },
            { k: 'arch', label: 'Αρχείο', icon: Archive, cls: 'border-stone-line text-charcoal-600', on: (l: LeadListItem) => archive([l.id], true) },
          ].map((z) => (
            <div key={z.k} {...dropZone(`zone:${z.k}`, z.on)}
              className={`flex h-16 items-center justify-center gap-2 rounded-xl border-2 border-dashed text-sm font-semibold uppercase tracking-wide transition ${z.cls} ${over === `zone:${z.k}` ? 'scale-[1.03] bg-stone' : ''}`}>
              <z.icon size={18} /> <span className="hidden sm:inline">{z.label}</span>
            </div>
          ))}
        </div>
      )}

      {view === 'list' && <LeadManager leads={filtered.filter((l) => !l.archived_at)} agents={agents} currentUserId={currentUserId} pipelines={cfg} fixedPipe={pipe.key} />}

      {view === 'forecast' && <Forecast deals={live} pipeName={pipe.name} card={card} onMove={(l, ym) => { const d = ym ? lastDayOf(ym) : null; patchLocal(l.id, { expected_close_date: d }); start(async () => { await updateDeal(l.id, { expectedCloseDate: d }); router.refresh(); }); }} />}

      {view === 'archive' && (
        <div className="anim-fade overflow-x-auto rounded-2xl border border-stone-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <table className="o-table">
            <thead><tr><th>Deal</th><th>Αξία</th><th>Στάδιο</th><th>Υπεύθυνος</th><th>Αρχειοθετήθηκε</th><th className="text-right">Ενέργειες</th></tr></thead>
            <tbody>
              {filtered.filter((l) => l.archived_at).length === 0 && <tr><td colSpan={6} className="py-6 text-center text-sm text-charcoal-600/70">Το αρχείο είναι άδειο.</td></tr>}
              {filtered.filter((l) => l.archived_at).map((l) => (
                <tr key={l.id}>
                  <td className="o-strong"><Link href={`/crm/leads/${l.id}`} className="block max-w-[220px] truncate hover:text-forest" data-no-tr>{dealTitle(l)}</Link></td>
                  <td>{formatCurrency(dealValue(l))}</td>
                  <td data-no-tr>{l.status === 'won' ? 'Won' : isClosed(l.status) ? 'Lost' : stageOf(pipe, l.status, l.stage)?.label ?? '—'}</td>
                  <td>{l.owner_name ?? '—'}</td>
                  <td>{l.archived_at ? new Date(l.archived_at).toLocaleDateString(DATE_TAG[currentLocale().lang]) : ''}</td>
                  <td className="text-right"><button type="button" className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-stone-line px-2.5 text-[12px] text-charcoal hover:border-forest/30" onClick={() => archive([l.id], false)}><ArchiveRestore size={13} /> Επαναφορά</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {lostFor && (
        <Modal title={`Lost: ${dealTitle(lostFor)}`} onClose={() => setLostFor(null)}>
          <LostPicker cfg={cfg} onPick={(r, note) => { const l = lostFor; setLostFor(null); patchLocal(l.id, { status: r.status, lost_reason: r.key }); start(async () => { await updateLeadStatus(l.id, r.status, note || undefined, r.key, null); setMsg(`«${dealTitle(l)}» → ${r.label}`); router.refresh(); }); }} />
        </Modal>
      )}
      {moveFor && (
        <Modal title={`Μετακίνηση: ${dealTitle(moveFor)}`} onClose={() => setMoveFor(null)}>
          <div className="space-y-2">
            {cfg.pipelines.filter((p) => p.key !== pipe.key).map((p) => (
              <button key={p.key} type="button" className="flex w-full items-center justify-between rounded-lg border border-stone-line px-3 py-2 text-left hover:bg-stone" data-no-tr
                onClick={() => { const l = moveFor; setMoveFor(null); patchLocal(l.id, { pipeline: p.key }); start(async () => { await setLeadPipeline(l.id, p.key); router.refresh(); }); }}>
                <span>{p.name}</span><ChevronRight size={15} />
              </button>
            ))}
            {cfg.pipelines.length < 2 && <p className="text-sm text-charcoal-600/70">Υπάρχει μόνο ένα pipeline.</p>}
          </div>
        </Modal>
      )}
      {delFor && <DeleteLeadDialog ids={[delFor.id]} names={[dealTitle(delFor)]} onClose={() => setDelFor(null)} onDeleted={() => { setLeads((xs) => xs.filter((x) => x.id !== delFor.id)); setDelFor(null); }} />}
      {openId && <LeadDrawer leadId={openId} agents={agents} onClose={() => { setOpenId(null); router.refresh(); }} />}
      {actFor && <QuickActivity deal={actFor} agents={agents} currentUserId={currentUserId} onClose={() => setActFor(null)} onSaved={(due, type) => { patchLocal(actFor.id, { next_follow_up: due, next_activity_type: type }); setActFor(null); router.refresh(); }} />}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal/30 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-overlay sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between gap-3"><p className="truncate font-semibold text-charcoal" data-no-tr>{title}</p><button type="button" onClick={onClose} aria-label="Κλείσιμο" className="text-charcoal-600/60 hover:text-charcoal"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

function LostPicker({ cfg, onPick }: { cfg: PipelineSettings; onPick: (r: PipelineSettings['lostReasons'][number], note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <div className="space-y-3">
      <div className="grid gap-1.5">
        {cfg.lostReasons.map((r) => (
          <button key={r.key} type="button" onClick={() => onPick(r, note)} className="rounded-lg border border-stone-line px-3 py-2 text-left text-sm hover:border-rose-300 hover:bg-rose-50" data-no-tr>{r.label}</button>
        ))}
      </div>
      <input className="input text-sm" placeholder="Σημείωση (προαιρετικό)" value={note} onChange={(e) => setNote(e.target.value)} />
    </div>
  );
}

function QuickActivity({ deal, agents, currentUserId, onClose, onSaved }: { deal: LeadListItem; agents: Agent[]; currentUserId: string; onClose: () => void; onSaved: (dueIso: string | null, type: string | null) => void }) {
  // Όπως στο Pipedrive: οι προγραμματισμένες activities του deal (✓ για ολοκλήρωση) και «Προγραμματισμός activity».
  const [list, setList] = useState<DealActivity[] | null>(null);
  const [form, setForm] = useState(false);
  const [type, setType] = useState<string>('call');
  const tomorrow = new Date(Date.now() + 86400000);
  const [date, setDate] = useState(`${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`);
  const [time, setTime] = useState('10:00');
  const [dur, setDur] = useState(30);
  const [note, setNote] = useState('');
  const [who, setWho] = useState<string>(deal.owner_id ?? currentUserId);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = () => getDealActivities(deal.id).then((x) => { setList(x); if (x.length === 0) setForm(true); });
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [deal.id]);
  const label = ACTIVITY_TYPES.find((a) => a.key === type)?.label ?? '';
  const today = new Date().toDateString();
  const when = (iso: string) => { const d = new Date(iso); const tag = DATE_TAG[currentLocale().lang]; return d.toDateString() === today ? `${tx('Σήμερα', 'Today', 'Сегодня')} ${d.toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleString(tag, { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  const nextAfter = (xs: DealActivity[]) => { const n = xs[0]; onSaved(n ? n.dueAt : null, n ? n.type : null); };
  return (
    <Modal title={dealTitle(deal)} onClose={onClose}>
      <div className="space-y-3">
        {list === null ? <p className="text-sm text-charcoal-600/60">…</p> : list.length > 0 && (
          <ul className="divide-y divide-stone-line rounded-lg border border-stone-line">
            {list.map((a) => { const I = ACT_ICON[a.type] ?? CheckSquare; const late = Date.parse(a.dueAt) < Date.now(); return (
              <li key={a.id} className="flex items-start gap-3 px-3 py-2.5">
                <button type="button" disabled={pending} title="Ολοκλήρωση" aria-label="Ολοκλήρωση" onClick={() => start(async () => { const r = await completeAndNext(a.id); if (r.ok) { const rest = list.filter((x) => x.id !== a.id); setList(rest); nextAfter(rest); } })}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 border-stone-300 hover:border-forest hover:bg-forest/[0.06]" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 font-medium text-charcoal"><I size={14} className="shrink-0 text-charcoal-600" /><span className="truncate" data-no-tr>{a.note || activityLabel(a.type)}</span></p>
                  <p className="text-xs"><span className={late ? 'font-medium text-signal-danger' : 'text-forest'}>{when(a.dueAt)}</span><span className="text-charcoal-600/70" data-no-tr> · {a.assigneeName ?? '—'}</span></p>
                </div>
              </li>
            ); })}
          </ul>
        )}
        {!form ? (
          <button type="button" className="btn-primary w-full justify-center" onClick={() => setForm(true)}><Plus size={14} /> Προγραμματισμός activity</button>
        ) : (
          <div className="space-y-3 rounded-lg border border-stone-line p-3">
            <div className="flex flex-wrap gap-1">
              {ACTIVITY_TYPES.map((a) => { const I = ACT_ICON[a.key]; return (
                <button key={a.key} type="button" onClick={() => setType(a.key)} title={a.label} aria-label={a.label} aria-pressed={type === a.key}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border ${type === a.key ? 'border-forest bg-forest/10 text-forest' : 'border-stone-line text-charcoal-600 hover:bg-stone'}`}><I size={16} /></button>
              ); })}
            </div>
            <input autoFocus className="input" placeholder={label} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="grid grid-cols-3 gap-2">
              <input type="date" className="input col-span-1" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Ημερομηνία" />
              <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Ώρα" />
              <select className="input" value={dur} onChange={(e) => setDur(Number(e.target.value))} aria-label="Διάρκεια">{[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m}′</option>)}</select>
            </div>
            <label className="block"><span className="text-xs text-charcoal-600/70">Ανάθεση σε</span>
              <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>{agents.map((a) => <option key={a.id} value={a.id} data-no-tr={a.id === currentUserId ? undefined : ''}>{a.full_name ?? '—'}{a.id === currentUserId ? ' (εγώ)' : ''}</option>)}</select>
            </label>
            <p className="text-xs text-charcoal-600/60">Κλείνεται στο ημερολόγιο του υπεύθυνου (και στο Google Calendar του, αν το έχει συνδέσει).</p>
            {err && <p className="text-sm text-signal-danger">{err}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => (list && list.length ? setForm(false) : onClose())}>Άκυρο</button>
              <button type="button" className="btn-primary" disabled={pending} onClick={() => start(async () => {
                const due = new Date(`${date}T${time || '10:00'}`).toISOString();
                const r = await addFollowUp(deal.id, due, note || label, who || null, { type, durationMin: dur });
                if (!r.ok) { setErr(r.error); return; }
                const x = await getDealActivities(deal.id); setList(x); setForm(false); setNote(''); nextAfter(x);
              })}><Plus size={14} /> Αποθήκευση</button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Forecast({ deals, pipeName, card, onMove }: { deals: LeadListItem[]; pipeName: string; card: (l: LeadListItem) => React.ReactNode; onMove: (l: LeadListItem, ym: string | null) => void }) {
  // Ίδια εμφάνιση με το Pipeline: στήλες-«λωρίδες» (μήνες αντί για στάδια) και οι ίδιες κάρτες.
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [start, setStart] = useState(0);
  const base = new Date(); base.setDate(1);
  const months = Array.from({ length: 4 }, (_, i) => { const d = new Date(base.getFullYear(), base.getMonth() + start + i, 1); return { key: monthKey(d), label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` }; });
  const keyOf = (l: LeadListItem) => (l.status === 'won' && l.won_at ? monthKey(new Date(l.won_at)) : l.expected_close_date ? l.expected_close_date.slice(0, 7) : null);
  const openDeals = deals.filter((l) => l.status === 'won' || !isClosed(l.status));
  const col = (key: string | null) => openDeals.filter((l) => keyOf(l) === key);
  const lanes = [{ key: null as string | null, label: 'Χωρίς ημερομηνία' }, ...months];
  const thisMonth = monthKey(new Date());
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div className="flex rounded-lg bg-stone-100 p-0.5">
          <button type="button" className="inline-flex h-7 items-center rounded-md px-2.5 text-[13px] text-charcoal-600 hover:text-charcoal" onClick={() => setStart((s) => s - 1)} aria-label="Προηγούμενος μήνας">‹</button>
          <button type="button" className={`inline-flex h-7 items-center rounded-md px-2.5 text-[13px] transition-colors ${start === 0 ? 'bg-forest font-medium text-white shadow-sm' : 'text-charcoal-600 hover:text-charcoal'}`} onClick={() => setStart(0)}>Σήμερα</button>
          <button type="button" className="inline-flex h-7 items-center rounded-md px-2.5 text-[13px] text-charcoal-600 hover:text-charcoal" onClick={() => setStart((s) => s + 1)} aria-label="Επόμενος μήνας">›</button>
        </div>
        <span className="text-[13px] text-charcoal-600/70"><span data-no-tr>{pipeName}</span> · <span>σύρετε ένα deal σε άλλον μήνα για να αλλάξει το αναμενόμενο κλείσιμο</span></span>
      </div>
      <div className="-mx-1 overflow-x-auto px-1 pb-6">
        <div className="flex min-h-[calc(100vh-360px)] min-w-max gap-3">
          {lanes.map((m, i) => {
            const items = col(m.key);
            const openSum = items.filter((l) => l.status !== 'won').reduce((s, l) => s + dealValue(l), 0);
            const wonSum = items.filter((l) => l.status === 'won').reduce((s, l) => s + dealValue(l), 0);
            const k = m.key ?? 'none';
            const tone = m.key === null ? '191 171 136' : stageTone(i, lanes.length);
            return (
              <BoardLane key={k} tone={tone} over={over === k} highlight={m.key === thisMonth} count={items.length} empty="Κανένα deal"
                title={m.label}
                meta={<><span className="font-semibold text-charcoal">{formatCurrency(openSum)}</span> <span>ανοιχτά</span>{wonSum ? <> · <span className="font-medium text-forest">{formatCurrency(wonSum)} won</span></> : null}</>}
                onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(k); } }} onDragLeave={() => setOver((o) => (o === k ? null : o))}
                onDrop={(e) => { e.preventDefault(); const l = deals.find((x) => x.id === drag); setDrag(null); setOver(null); if (l && l.status !== 'won') onMove(l, m.key); }}>
                {items.map((l) => (
                  <div key={l.id} draggable={l.status !== 'won'} onDragStart={(e) => { e.dataTransfer.setData('text/plain', l.id); setDrag(l.id); }} onDragEnd={() => { setDrag(null); setOver(null); }} className={drag === l.id ? 'opacity-40' : ''}>
                    {card(l)}
                  </div>
                ))}
              </BoardLane>
            );
          })}
        </div>
      </div>
    </div>
  );
}
