import { createSupabaseServerClient, createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { getBuyerUnit } from '@/lib/buyer';
import { loadBenefitsFor } from '@/lib/benefits';
import { getBranding } from '@/lib/branding';
import { currentLocale } from '@/lib/locale-shared';
import { isInternalRole } from '@/lib/permissions';
import { ADMIN_APP_MODULES, type MobileAppSettings } from '@/lib/mobile-app-shared';
import type { AdminAppData, AppProject, CustomerAppData } from '@/lib/mobile-app-data-shared';
import type { CurrentProfile } from '@/lib/auth';

/**
 * Φόρτωση δεδομένων για τις εφαρμογές κινητού. Τρέχει σε κάθε άνοιγμα
 * (καμία προσωρινή μνήμη), οπότε ό,τι αλλάζει στην πλατφόρμα φαίνεται αμέσως.
 */

const TZ = 'Europe/Nicosia';
const hhmm = (iso: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
const dayBounds = () => {
  // Αρχή / τέλος της σημερινής μέρας στην ώρα Κύπρου.
  const now = new Date();
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const offMin = -Math.round((new Date(now.toLocaleString('en-US', { timeZone: 'UTC' })).getTime() - new Date(now.toLocaleString('en-US', { timeZone: TZ })).getTime()) / 60000);
  const sign = offMin >= 0 ? '+' : '-';
  const off = `${sign}${String(Math.floor(Math.abs(offMin) / 60)).padStart(2, '0')}:${String(Math.abs(offMin) % 60).padStart(2, '0')}`;
  return { start: new Date(`${ymd}T00:00:00${off}`).toISOString(), end: new Date(`${ymd}T23:59:59.999${off}`).toISOString() };
};

/** Τα έργα όπως τα δείχνει η εφαρμογή: μόνο όσα είναι ορατά στο Content, με διαθεσιμότητα. */
export async function loadAppProjects(cfg: MobileAppSettings): Promise<AppProject[]> {
  const svc = createSupabaseServiceRoleClient() as any;
  const [{ data: projects }, { data: units }] = await Promise.all([
    svc.from('projects').select('id, name, location, cover_image_url').order('name'),
    svc.from('units').select('project_id, status, price'),
  ]);
  const list: AppProject[] = ((projects ?? []) as any[]).map((p) => {
    const us = ((units ?? []) as any[]).filter((u) => u.project_id === p.id);
    const avail = us.filter((u) => u.status === 'available');
    const prices = avail.map((u) => Number(u.price ?? 0)).filter((n) => n > 0);
    const set = cfg.projects.find((x) => x.id === p.id);
    return { id: p.id, name: p.name, location: p.location ?? null, available: avail.length, total: us.length, fromPrice: prices.length ? Math.min(...prices) : null, tagline: set?.tagline, image: p.cover_image_url ?? null };
  });
  // Αν ο διαχειριστής έχει διαλέξει έργα, ακολουθούμε τη σειρά και την ορατότητά του.
  if (cfg.projects.length) {
    const order = new Map(cfg.projects.map((x, i) => [x.id, i]));
    return list.filter((p) => cfg.projects.find((x) => x.id === p.id)?.shown !== false)
      .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
  }
  return list;
}

const UNIT_STATUS: Record<string, string> = { available: 'Διαθέσιμο', reserved: 'Κρατημένο', sold: 'Αγορασμένο', handed_over: 'Παραδόθηκε', blocked: 'Μη διαθέσιμο' };

/** Ποια πύλη έχει ο πελάτης (/buyer, /homeowner, /investor). Η ομάδα βλέπει την πύλη αγοραστή. */
export function portalFor(role: string): string {
  return role === 'homeowner' || role === 'investor' ? `/${role}` : '/buyer';
}

export async function loadCustomerApp(profile: CurrentProfile, cfg: MobileAppSettings): Promise<CustomerAppData> {
  const portal = portalFor(profile.role);
  const svc = createSupabaseServiceRoleClient() as any;
  const supabase = (await createSupabaseServerClient()) as any;
  const [branding, unit, projects, benefits] = await Promise.all([
    getBranding(),
    profile.contactId ? getBuyerUnit(profile.contactId) : Promise.resolve(null),
    loadAppProjects(cfg),
    loadBenefitsFor(isInternalRole(profile.role) ? 'buyer' : profile.role).catch(() => []),
  ]);

  // Ο σύμβουλος: ο υπεύθυνος της επαφής του πελάτη.
  let agent: CustomerAppData['agent'] = null;
  let agentId: string | null = null;
  if (profile.contactId) {
    const { data: c } = await svc.from('contacts').select('owner_id').eq('id', profile.contactId).maybeSingle();
    agentId = c?.owner_id ?? null;
    if (agentId) {
      const { data: a } = await svc.from('profiles').select('full_name, phone, job_title').eq('id', agentId).maybeSingle();
      if (a) agent = { name: a.full_name || branding.companyName, role: a.job_title || 'Σύμβουλος πωλήσεων', phone: a.phone ?? null, email: null };
    }
  }
  if (!agent && (cfg.supportPhone || cfg.supportEmail)) agent = { name: branding.companyName, role: 'Εξυπηρέτηση πελατών', phone: cfg.supportPhone || null, email: cfg.supportEmail || null };

  let construction: CustomerAppData['construction'] = null;
  let nextPayment: CustomerAppData['nextPayment'] = null;
  let documents: CustomerAppData['documents'] = [];
  if (unit) {
    const filters = [`and(entity_type.eq.unit,entity_id.eq.${unit.id})`, `and(entity_type.eq.project,entity_id.eq.${unit.project_id})`];
    if (unit.contract) filters.push(`and(entity_type.eq.contract,entity_id.eq.${unit.contract.id})`);
    const [{ data: u }, { data: docs }, sched, paid] = await Promise.all([
      supabase.from('units').select('construction_progress').eq('id', unit.id).maybeSingle(),
      supabase.from('documents').select('id, title').or(filters.join(',')).neq('bucket', 'project-media').order('created_at', { ascending: false }).limit(3),
      unit.contract ? supabase.from('payment_schedules').select('installment_number, due_date, amount').eq('contract_id', unit.contract.id).order('installment_number') : Promise.resolve({ data: [] }),
      unit.contract ? supabase.from('payments').select('amount_paid').eq('contract_id', unit.contract.id) : Promise.resolve({ data: [] }),
    ]);
    const pct = Math.max(0, Math.min(100, Math.round(Number(u?.construction_progress ?? 0))));
    construction = { pct, label: pct >= 100 ? 'Ολοκληρώθηκε' : 'Πρόοδος εργασιών', href: portal === '/buyer' ? '/buyer/construction' : `${portal}` };
    documents = ((docs ?? []) as any[]).map((d) => ({ id: d.id, title: d.title || 'Έγγραφο', href: portal === '/investor' ? '/investor' : `${portal}/documents` }));
    // Επόμενη δόση: η πρώτη που δεν καλύπτεται ακόμη από όσα έχουν πληρωθεί.
    let left = ((paid.data ?? []) as any[]).reduce((n, p) => n + Number(p.amount_paid || 0), 0);
    for (const s of (sched.data ?? []) as any[]) {
      const amt = Number(s.amount || 0);
      if (left >= amt) { left -= amt; continue; }
      const due = s.due_date ? new Date(s.due_date) : null;
      nextPayment = { amount: Math.round((amt - left) * 100) / 100, due: s.due_date ?? null, daysLeft: due ? Math.ceil((due.getTime() - Date.now()) / 86400000) : null, href: '/buyer/payments' };
      break;
    }
  }

  const { count: unread } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', profile.id).is('read_at', null);

  return {
    company: branding.companyName,
    me: profile.fullName ?? '',
    unit: unit ? { name: `${unit.project_name ?? ''} · ${unit.unit_number}`.replace(/^ · /, ''), status: UNIT_STATUS[unit.handover_status === 'completed' ? 'handed_over' : unit.status] ?? unit.status, href: portal === '/homeowner' ? '/homeowner/project' : '/buyer/my-unit' } : null,
    construction, nextPayment, documents,
    documentsHref: portal === '/investor' ? '/investor' : `${portal}/documents`,
    maintenanceHref: portal === '/homeowner' ? '/homeowner/maintenance' : null,
    viewingHref: agentId ? `/book/${agentId}` : null,
    projects,
    agent,
    benefits: benefits.map((b) => ({ id: b.id, partner: b.partner, discount: b.discount, title: b.title, image: b.imageUrl ?? b.logoUrl })),
    benefitsHref: `${portal}/benefits`,
    unread: unread ?? 0,
  };
}

/** Ενότητες της εφαρμογής ομάδας για τον ρόλο (ο Admin τα βλέπει όλα). */
export function modulesFor(role: string, cfg: MobileAppSettings): string[] {
  const all = ADMIN_APP_MODULES.map((m) => m.key);
  if (role === 'admin') return all;
  return cfg.adminModules[role] ?? all;
}

export async function loadAdminApp(profile: CurrentProfile, cfg: MobileAppSettings): Promise<AdminAppData> {
  const supabase = (await createSupabaseServerClient()) as any;
  const svc = createSupabaseServiceRoleClient() as any;
  const { start, end } = dayBounds();
  const modules = modulesFor(profile.role, cfg);
  const can = (m: string) => modules.includes(m);
  const none = Promise.resolve({ data: [] as any[], count: 0 });

  const [branding, projects, leadsToday, dueToday, pendingLeave, openTasks, agenda, followups, leads, tasks, approvals] = await Promise.all([
    getBranding(),
    loadAppProjects({ ...cfg, projects: [] }),
    supabase.from('leads').select('id', { count: 'exact', head: true }).gte('created_at', start).is('deleted_at', null),
    supabase.from('follow_up_tasks').select('id', { count: 'exact', head: true }).eq('is_done', false).eq('assigned_to', profile.id).lte('due_at', end),
    can('hr') ? supabase.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending') : none,
    supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('is_done', false).eq('assigned_to', profile.id),
    can('calendar') ? supabase.from('calendar_events').select('id, title, start_at').eq('profile_id', profile.id).gte('start_at', start).lte('start_at', end).order('start_at').limit(8) : none,
    can('followups') ? supabase.from('follow_up_tasks').select('id, due_at, note, contact_id, type, contacts(full_name)').eq('is_done', false).eq('assigned_to', profile.id).lte('due_at', end).order('due_at').limit(8) : none,
    can('leads') ? supabase.from('leads').select('id, source, contact_id, created_at, contacts(full_name, phone)').is('deleted_at', null).order('created_at', { ascending: false }).limit(5) : none,
    can('tasks') ? supabase.from('tasks').select('id, title, due_at').eq('is_done', false).eq('assigned_to', profile.id).order('due_at', { ascending: true, nullsFirst: false }).limit(5) : none,
    can('hr') ? svc.from('leave_requests').select('id, days, profile_id, profiles!leave_requests_profile_id_fkey(full_name)').eq('status', 'pending').order('created_at').limit(5) : none,
  ]);

  const fmtDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', timeZone: TZ }).format(new Date(iso)) : null);
  return {
    company: branding.companyName,
    me: profile.fullName ?? '',
    modules,
    stats: {
      leadsToday: leadsToday.count ?? 0,
      followupsDue: dueToday.count ?? 0,
      pendingLeave: pendingLeave.count ?? 0,
      openTasks: openTasks.error ? 0 : openTasks.count ?? 0,
      unitsAvailable: projects.reduce((n, p) => n + p.available, 0),
    },
    agenda: ((agenda.data ?? []) as any[]).map((e) => ({ id: e.id, time: hhmm(e.start_at), title: e.title || 'Ραντεβού' })),
    followups: ((followups.data ?? []) as any[]).map((f) => ({
      id: f.id, time: f.due_at && f.due_at < start ? (fmtDay(f.due_at) ?? '') : f.due_at ? hhmm(f.due_at) : '',
      title: f.contacts?.full_name || f.note || 'Follow-up', href: f.contact_id ? `/crm/${f.contact_id}` : '/sales/follow-ups',
    })),
    newLeads: ((leads.data ?? []) as any[]).map((l) => ({ id: l.id, name: l.contacts?.full_name || 'Lead', source: l.source ?? null, phone: l.contacts?.phone ?? null, href: l.contact_id ? `/crm/${l.contact_id}` : '/sales/leads' })),
    tasks: ((tasks.data ?? []) as any[]).map((t) => ({ id: t.id, title: t.title, due: fmtDay(t.due_at) })),
    approvals: approvals.error ? [] : ((approvals.data ?? []) as any[]).map((a) => ({ id: a.id, who: a.profiles?.full_name || '—', days: Number(a.days || 0) })),
    availability: projects.map((p) => ({ id: p.id, name: p.name, available: p.available, total: p.total })),
  };
}

/** Το καλωσόρισμα στη γλώσσα του χρήστη. */
export function welcomeFor(cfg: MobileAppSettings): string {
  const lang = currentLocale().lang;
  return lang === 'en' ? cfg.welcomeEn || cfg.welcome : lang === 'ru' ? cfg.welcomeRu || cfg.welcome : cfg.welcome;
}
