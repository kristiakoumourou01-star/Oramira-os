import type { CSSProperties, ReactNode } from 'react';
import {
  Bell, Building2, Calendar, ChevronRight, ClipboardCheck, CreditCard, FileText, Gift, Hammer, Home, Inbox,
  LayoutTemplate, ListChecks, Mail, Megaphone, MessageCircle, Phone, Plane, StickyNote, User, UserPlus, Wrench,
} from 'lucide-react';
import { blockTitle, catalogFor, visibleHome, type MobileAppKind, type MobileAppSettings, type MobileBlock } from '@/lib/mobile-app-shared';
import { ADMIN_BLOCK_MODULE, type AdminAppData, type AppTab, type CustomerAppData } from '@/lib/mobile-app-data-shared';
import { formatCurrency } from '@/lib/format';
import { safeHref } from '@/lib/safe-href-shared';

/**
 * Η αρχική οθόνη των εφαρμογών κινητού — ένα κομμάτι για δύο χρήσεις:
 * την πραγματική εφαρμογή (/app, /team) και τη ζωντανή προεπισκόπηση στις
 * Ρυθμίσεις → Mobile app. Έτσι ό,τι αλλάζει ο διαχειριστής (σειρά, blocks,
 * κείμενα, εικόνες, χρώμα) φαίνεται ίδιο και στα δύο.
 */

const TAB_ICONS = { home: Home, building: Building2, file: FileText, gift: Gift, user: User, inbox: Inbox, calendar: Calendar, tasks: ListChecks } as const;
const card = 'rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-black/[0.03]';

/** "#1E3A2F" → "30 58 47" για το --c-forest. */
function hexToRgbVar(hex: string): string | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

function Pic({ src, className, fallback = 'bg-forest/15' }: { src?: string | null; className: string; fallback?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" className={`${className} w-full object-cover`} /> : <div className={`${className} ${fallback}`} />;
}

function Section({ title, icon: I, href, children }: { title: string; icon: typeof Home; href?: string | null; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-charcoal"><I size={16} className="text-forest" /><span>{title}</span></h2>
        {href && <a href={href} className="flex items-center text-[13px] font-medium text-forest"><span>Όλα</span><ChevronRight size={14} /></a>}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className={`${card} text-[13px] text-charcoal-600/70`}>{children}</p>;

function Promo({ b, kind, fallback }: { b: MobileBlock; kind: MobileAppKind; fallback: string }) {
  const body = (
    <div className="overflow-hidden rounded-2xl bg-forest text-white shadow-sm">
      {b.image && <Pic src={b.image} className="h-36" />}
      <div className="p-4">
        <p className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-white/75"><Megaphone size={12} /> <span>{blockTitle(b, kind)}</span></p>
        <p className="mt-1 text-[16px] font-semibold leading-snug">{b.text || fallback}</p>
        {b.button && <span className="mt-3 inline-block rounded-full bg-white px-3.5 py-1.5 text-[13px] font-semibold text-forest">{b.button}</span>}
      </div>
    </div>
  );
  const href = safeHref(b.link);
  return href ? <a href={href} className="block">{body}</a> : body;
}

function CustomerBlock({ b, cfg, d }: { b: MobileBlock; cfg: MobileAppSettings; d: CustomerAppData }) {
  const t = blockTitle(b, 'customer');
  switch (b.key) {
    case 'hero': {
      const inner = (
        <div className="relative overflow-hidden rounded-3xl bg-forest text-white shadow-sm">
          <Pic src={b.image} className="h-52" fallback="bg-forest" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-4">
            <p className="text-[18px] font-semibold">{t}</p>
            {b.text && <p className="text-[13px] text-white/85">{b.text}</p>}
            {b.button && <span className="mt-2 inline-block rounded-full bg-white px-3.5 py-1.5 text-[13px] font-semibold text-charcoal">{b.button}</span>}
          </div>
        </div>
      );
      const href = safeHref(b.link);
      return href ? <a href={href} className="block">{inner}</a> : inner;
    }
    case 'banner': return <Promo b={b} kind="customer" fallback="Νέο έργο — δείτε τις πρώτες μονάδες" />;
    case 'notice': return (
      <div className={card}>
        {b.image && <Pic src={b.image} className="mb-3 h-32 rounded-xl" />}
        <p className="flex items-center gap-2 text-[15px] font-semibold"><StickyNote size={16} className="text-forest" /><span>{t}</span></p>
        <p className="mt-1 whitespace-pre-line text-[13.5px] text-charcoal-600">{b.text || 'Το κείμενό σας εδώ.'}</p>
      </div>
    );
    case 'my_unit': return (
      <Section title={t} icon={Home} href={d.unit?.href}>
        {d.unit ? (
          <a href={d.unit.href} className={`block ${card}`}>
            {b.image && <Pic src={b.image} className="mb-3 h-28 rounded-xl" />}
            <p className="text-[15px] font-semibold" data-no-tr>{d.unit.name}</p>
            <p className="text-[13px] text-charcoal-600">{d.unit.status}</p>
          </a>
        ) : <Empty>Μόλις επιβεβαιωθεί η κράτησή σας, το ακίνητό σας θα εμφανιστεί εδώ.</Empty>}
      </Section>
    );
    case 'construction': return d.construction ? (
      <Section title={t} icon={Hammer} href={d.construction.href}>
        <a href={d.construction.href} className={`block ${card}`}>
          {b.image && <Pic src={b.image} className="mb-3 h-28 rounded-xl" />}
          <div className="flex justify-between text-[13.5px]"><span>{d.construction.label}</span><b className="tabular-nums text-forest">{d.construction.pct}%</b></div>
          <div className="mt-2 h-2 rounded-full bg-stone-100"><div className="h-full rounded-full bg-forest" style={{ width: `${d.construction.pct}%` }} /></div>
        </a>
      </Section>
    ) : null;
    case 'payments': return (
      <Section title={t} icon={CreditCard} href={d.nextPayment?.href}>
        {d.nextPayment ? (
          <a href={d.nextPayment.href} className={`flex items-center justify-between ${card}`}>
            <span><p className="text-[13px] text-charcoal-600">Επόμενη δόση</p><p className="text-[17px] font-semibold tabular-nums">{formatCurrency(d.nextPayment.amount)}</p></span>
            {d.nextPayment.daysLeft != null && (
              <span className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${d.nextPayment.daysLeft < 0 ? 'bg-signal-danger/10 text-signal-danger' : 'bg-forest/10 text-forest'}`}>
                {d.nextPayment.daysLeft < 0 ? <span>Εκπρόθεσμη</span> : <><span>σε</span> <span>{d.nextPayment.daysLeft}</span> <span>ημ.</span></>}
              </span>
            )}
          </a>
        ) : <Empty>Δεν υπάρχει επόμενη δόση.</Empty>}
      </Section>
    );
    case 'documents': return (
      <Section title={t} icon={FileText} href={d.documentsHref}>
        {d.documents.length ? (
          <div className="space-y-1.5">{d.documents.slice(0, 3).map((x) => (
            <a key={x.id} href={x.href} className="flex items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-[13.5px] shadow-sm ring-1 ring-black/[0.03]"><FileText size={15} className="shrink-0 text-forest" /><span className="truncate" data-no-tr>{x.title}</span></a>
          ))}</div>
        ) : <Empty>Δεν υπάρχουν έγγραφα ακόμη.</Empty>}
      </Section>
    );
    case 'maintenance': return d.maintenanceHref ? (
      <a href={d.maintenanceHref} className={`flex items-center gap-3 ${card}`}>
        <span className="icon-tile flex h-10 w-10 items-center justify-center rounded-xl"><Wrench size={18} /></span>
        <span className="flex-1"><p className="text-[15px] font-semibold">{t}</p><p className="text-[12.5px] text-charcoal-600">Δηλώστε βλάβη με φωτογραφία</p></span>
        <ChevronRight size={16} className="text-charcoal-600/50" />
      </a>
    ) : null;
    case 'projects': return (
      <Section title={t} icon={Building2} href="/app/projects">
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">{d.projects.slice(0, 6).map((p) => (
          <a key={p.id} href="/app/projects" className="w-44 shrink-0 snap-start overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/[0.03]">
            <Pic src={p.image ?? b.image} className="h-24" fallback="bg-forest/20" />
            <div className="p-2.5">
              <p className="truncate text-[13.5px] font-semibold" data-no-tr>{p.name}</p>
              <p className="truncate text-[12px] text-charcoal-600" data-no-tr>{p.tagline || p.location || ''}</p>
              {(cfg.showAvailability || cfg.showPrices) && (
                <p className="mt-1 flex flex-wrap gap-x-1.5 text-[12px] text-forest">
                  {cfg.showAvailability && <span><span>{p.available}</span> <span>διαθέσιμες</span></span>}
                  {cfg.showPrices && p.fromPrice ? <span><span>από</span> <span>{formatCurrency(p.fromPrice)}</span></span> : null}
                </p>
              )}
            </div>
          </a>
        ))}</div>
      </Section>
    );
    case 'viewings': return d.viewingHref ? (
      <a href={d.viewingHref} className="flex items-center gap-3 rounded-2xl bg-forest p-4 text-white shadow-sm">
        <Calendar size={18} /><span className="flex-1 text-[15px] font-semibold">{t}</span><ChevronRight size={16} />
      </a>
    ) : null;
    case 'agent': return d.agent ? (
      <Section title={t} icon={User}>
        <div className={`flex items-center gap-3 ${card}`}>
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-forest text-[15px] font-semibold text-white">{d.agent.name.slice(0, 1)}</span>
          <span className="min-w-0 flex-1"><p className="truncate text-[15px] font-semibold" data-no-tr>{d.agent.name}</p><p className="text-[12.5px] text-charcoal-600">{d.agent.role}</p></span>
          {d.agent.phone && <a href={`tel:${d.agent.phone.replace(/\s/g, '')}`} aria-label="Κλήση" className="icon-tile flex h-10 w-10 items-center justify-center rounded-full"><Phone size={16} /></a>}
          {d.agent.phone && <a href={`https://wa.me/${d.agent.phone.replace(/\D/g, '')}`} aria-label="WhatsApp" className="icon-tile flex h-10 w-10 items-center justify-center rounded-full"><MessageCircle size={16} /></a>}
          {!d.agent.phone && d.agent.email && <a href={`mailto:${d.agent.email}`} aria-label="Email" className="icon-tile flex h-10 w-10 items-center justify-center rounded-full"><Mail size={16} /></a>}
        </div>
      </Section>
    ) : null;
    case 'benefits': return (
      <Section title={t} icon={Gift} href={d.benefitsHref}>
        {d.benefits.length ? (
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">{d.benefits.slice(0, 8).map((x) => (
            <a key={x.id} href={d.benefitsHref} className="w-40 shrink-0 snap-start overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/[0.03]">
              <Pic src={x.image ?? b.image} className="h-20" />
              <div className="p-2.5"><p className="text-[15px] font-semibold text-forest" data-no-tr>{x.discount || x.title}</p><p className="truncate text-[12px] text-charcoal-600" data-no-tr>{x.partner}</p></div>
            </a>
          ))}</div>
        ) : <Empty>Σύντομα εκπτώσεις από συνεργάτες μας.</Empty>}
      </Section>
    );
    default: return null;
  }
}

function AdminBlock({ b, d }: { b: MobileBlock; d: AdminAppData }) {
  const t = blockTitle(b, 'admin');
  const need = ADMIN_BLOCK_MODULE[b.key];
  if (need && !d.modules.includes(need)) return null;
  const kpi = (n: number, l: string) => <div className="rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-black/[0.03]"><p className="text-[22px] font-semibold tabular-nums text-charcoal">{n}</p><p className="text-[11.5px] leading-tight text-charcoal-600">{l}</p></div>;
  const row = (key: string, left: ReactNode, right?: ReactNode, href?: string) => {
    const inner = <><span className="min-w-0 flex-1 truncate">{left}</span>{right}</>;
    const cls = 'flex items-center gap-3 rounded-xl bg-white px-3.5 py-2.5 text-[13.5px] shadow-sm ring-1 ring-black/[0.03]';
    return href ? <a key={key} href={href} className={cls}>{inner}</a> : <div key={key} className={cls}>{inner}</div>;
  };
  switch (b.key) {
    case 'kpis': return (
      <Section title={t} icon={LayoutTemplate}>
        <div className="grid grid-cols-3 gap-2">{kpi(d.stats.leadsToday, 'νέα leads')}{kpi(d.stats.followupsDue, 'follow-ups')}{kpi(d.stats.unitsAvailable, 'διαθέσιμες')}</div>
      </Section>
    );
    case 'quick_actions': {
      const acts: [typeof Home, string, string, string | null][] = [
        [UserPlus, 'Lead', '/sales/new', 'leads'], [Calendar, 'Ραντεβού', '/calendar', 'calendar'], [ListChecks, 'Εργασία', '/tasks', 'tasks'], [Inbox, 'Leads', '/sales/leads', 'leads'],
      ];
      return (
        <div className="grid grid-cols-4 gap-2">{acts.filter(([, , , m]) => !m || d.modules.includes(m)).map(([I, l, href]) => (
          <a key={l} href={href} className="flex flex-col items-center gap-1.5 rounded-2xl bg-white py-3 text-[12px] text-charcoal shadow-sm ring-1 ring-black/[0.03]">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-forest text-white"><I size={16} /></span><span>{l}</span>
          </a>
        ))}</div>
      );
    }
    case 'agenda': return (
      <Section title={t} icon={Calendar} href="/calendar">
        {d.agenda.length ? <div className="space-y-1.5">{d.agenda.slice(0, 5).map((x) => row(x.id, <><b className="mr-2 tabular-nums text-forest">{x.time}</b><span data-no-tr>{x.title}</span></>, undefined, '/calendar'))}</div> : <Empty>Κανένα ραντεβού σήμερα.</Empty>}
      </Section>
    );
    case 'followups': return (
      <Section title={t} icon={ListChecks} href="/sales/follow-ups">
        {d.followups.length ? <div className="space-y-1.5">{d.followups.slice(0, 5).map((x) => row(x.id, <span data-no-tr>{x.title}</span>, <span className="text-[12px] tabular-nums text-charcoal-600">{x.time}</span>, x.href))}</div> : <Empty>Κανένα follow-up για σήμερα.</Empty>}
      </Section>
    );
    case 'new_leads': return (
      <Section title={t} icon={Inbox} href="/sales/leads">
        {d.newLeads.length ? <div className="space-y-1.5">{d.newLeads.slice(0, 5).map((x) => row(x.id, <><span className="font-medium" data-no-tr>{x.name}</span>{x.source && <span className="ml-1.5 text-[12px] text-charcoal-600" data-no-tr>{x.source}</span>}</>,
          x.phone ? <span className="icon-tile flex h-8 w-8 items-center justify-center rounded-full"><Phone size={14} /></span> : undefined, x.phone ? `tel:${x.phone.replace(/\s/g, '')}` : x.href))}</div> : <Empty>Κανένα νέο lead.</Empty>}
      </Section>
    );
    case 'tasks': return (
      <Section title={t} icon={ClipboardCheck} href="/tasks">
        {d.tasks.length ? <div className="space-y-1.5">{d.tasks.slice(0, 5).map((x) => row(x.id, <span data-no-tr>{x.title}</span>, x.due ? <span className="text-[12px] tabular-nums text-charcoal-600">{x.due}</span> : undefined, '/tasks'))}</div> : <Empty>Καμία ανοιχτή εργασία.</Empty>}
      </Section>
    );
    case 'approvals': return (
      <Section title={t} icon={Plane} href="/hr?tab=leave">
        {d.approvals.length ? <div className="space-y-1.5">{d.approvals.slice(0, 5).map((x) => row(x.id, <span data-no-tr>{x.who}</span>, <span className="text-[12px] text-charcoal-600"><span>{x.days}</span> <span>ημέρες</span></span>, '/hr?tab=leave'))}</div> : <Empty>Τίποτα σε αναμονή.</Empty>}
      </Section>
    );
    case 'availability': return (
      <Section title={t} icon={Building2} href="/projects">
        {d.availability.length ? <div className="space-y-1.5">{d.availability.slice(0, 6).map((x) => row(x.id, <span data-no-tr>{x.name}</span>, <b className="tabular-nums text-forest">{x.available}/{x.total}</b>, '/projects'))}</div> : <Empty>Δεν υπάρχουν έργα.</Empty>}
      </Section>
    );
    case 'announcement': return <Promo b={b} kind="admin" fallback="Μήνυμα της διοίκησης προς την ομάδα." />;
    default: return null;
  }
}

export function AppHome({ kind, cfg, customer, admin, tabs, active = 'home', welcome, preview = false, children }: {
  kind: MobileAppKind; cfg: MobileAppSettings; customer?: CustomerAppData; admin?: AdminAppData;
  tabs: AppTab[]; active?: string; welcome?: string; preview?: boolean;
  /** Άλλη σελίδα της εφαρμογής (π.χ. Ακίνητα) αντί για τα blocks της αρχικής. */
  children?: ReactNode;
}) {
  const enabled = kind === 'admin' ? cfg.adminEnabled : cfg.appEnabled;
  const company = (kind === 'admin' ? admin?.company : customer?.company) ?? '';
  const me = (kind === 'admin' ? admin?.me : customer?.me) ?? '';
  // Στην προεπισκόπηση φαίνονται και τα κρυμμένα blocks με βάση τη ρύθμιση, όπως στην εφαρμογή.
  const blocks = visibleHome(cfg, kind).filter((b) => b.key !== 'header' && b.key !== 'footer');
  const primary = hexToRgbVar(cfg.colorPrimary);
  const style = (primary ? { ['--c-forest' as any]: primary } : {}) as CSSProperties;
  const hello = welcome ?? (kind === 'admin' ? cfg.adminWelcome : cfg.welcome) ?? '';
  const socials = kind === 'customer' ? [cfg.website, cfg.instagram, cfg.facebook, cfg.tiktok, cfg.youtube].filter(Boolean) : [];

  return (
    <div style={style} className={`force-light relative flex flex-col bg-stone-50 text-charcoal ${preview ? 'h-full [&_a]:pointer-events-none' : 'min-h-[100dvh]'}`}>
      <div className={`flex-1 space-y-5 px-4 pb-28 ${preview ? 'overflow-y-auto pt-2' : 'pt-[max(env(safe-area-inset-top),16px)]'}`}>
        <header className="flex items-center justify-between gap-3 pt-1">
          <div className="min-w-0">
            <p className="truncate text-[12.5px] text-charcoal-600" data-no-tr>{me || company}</p>
            <h1 className="truncate text-[21px] font-semibold leading-tight">{hello || 'Καλώς ήρθατε'}</h1>
          </div>
          <a href={kind === 'admin' ? '/dashboard' : '/app/profile'} aria-label="Ειδοποιήσεις" className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-black/[0.03]">
            <Bell size={17} />
            {(customer?.unread ?? 0) > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-signal-danger" />}
          </a>
        </header>

        {!enabled && <p className={`${card} text-[13px] text-charcoal-600`}>Η εφαρμογή είναι προσωρινά απενεργοποιημένη.</p>}

        {enabled && (children ?? blocks.map((b) => (
          <div key={b.key}>{kind === 'admin' ? (admin ? <AdminBlock b={b} d={admin} /> : null) : (customer ? <CustomerBlock b={b} cfg={cfg} d={customer} /> : null)}</div>
        )))}

        <footer className="space-y-1 pt-2 text-center text-[11.5px] text-charcoal-600/70">
          {kind === 'customer' && (cfg.supportPhone || cfg.supportEmail) && (
            <p className="flex flex-wrap justify-center gap-x-3">
              {cfg.supportPhone && <a href={`tel:${cfg.supportPhone.replace(/\s/g, '')}`} data-no-tr>{cfg.supportPhone}</a>}
              {cfg.supportEmail && <a href={`mailto:${cfg.supportEmail}`} data-no-tr>{cfg.supportEmail}</a>}
            </p>
          )}
          {socials.length > 0 && <p className="flex flex-wrap justify-center gap-x-3">{socials.map((u) => <a key={u} href={safeHref(u) ?? '#'} target="_blank" rel="noopener noreferrer" className="underline" data-no-tr>{u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>)}</p>}
          <p data-no-tr>{company}</p>
        </footer>
      </div>

      <nav className={`${preview ? 'absolute' : 'fixed'} inset-x-0 bottom-0 z-20 flex justify-around border-t border-stone-line bg-white/95 px-2 pt-2 backdrop-blur ${preview ? 'pb-4' : 'pb-[max(env(safe-area-inset-bottom),10px)]'}`}>
        {tabs.map((tb) => {
          const I = TAB_ICONS[tb.icon];
          const on = tb.key === active;
          return (
            <a key={tb.key} href={tb.href} className={`flex min-w-[56px] flex-col items-center gap-0.5 text-[11px] ${on ? 'font-semibold text-forest' : 'text-charcoal-600'}`}>
              <I size={20} strokeWidth={on ? 2.2 : 1.8} /><span>{tb.label}</span>
            </a>
          );
        })}
      </nav>
    </div>
  );
}

/** Ποιο block λείπει από τον κατάλογο (για ασφάλεια σε παλιές ρυθμίσεις). */
export const knownBlock = (kind: MobileAppKind, key: string) => catalogFor(kind).some((c) => c.key === key);
