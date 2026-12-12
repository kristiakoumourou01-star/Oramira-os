/**
 * Δεδομένα που δείχνουν οι εφαρμογές κινητού (Πελατών /app, Ομάδας /team).
 * Client-safe: τα χρησιμοποιεί και η ζωντανή προεπισκόπηση του builder
 * (Ρυθμίσεις → Mobile app) με δείγματα, ώστε ό,τι βλέπετε εκεί να είναι
 * ακριβώς ό,τι βλέπει ο χρήστης στο κινητό.
 */
import type { MobileAppKind } from '@/lib/mobile-app-shared';

export interface AppProject { id: string; name: string; location: string | null; available: number; total: number; fromPrice: number | null; tagline?: string; image?: string | null }

export interface CustomerAppData {
  company: string;
  /** Όνομα του πελάτη (για το καλωσόρισμα). */
  me: string;
  unit: { name: string; status: string; href: string } | null;
  construction: { pct: number; label: string; href: string } | null;
  nextPayment: { amount: number; due: string | null; daysLeft: number | null; href: string } | null;
  documents: { id: string; title: string; href: string }[];
  documentsHref: string;
  maintenanceHref: string | null;
  viewingHref: string | null;
  projects: AppProject[];
  agent: { name: string; role: string; phone: string | null; email: string | null } | null;
  benefits: { id: string; partner: string; discount: string | null; title: string; image: string | null }[];
  benefitsHref: string;
  unread: number;
}

export interface AdminAppData {
  company: string;
  me: string;
  stats: { leadsToday: number; followupsDue: number; pendingLeave: number; openTasks: number; unitsAvailable: number };
  agenda: { id: string; time: string; title: string }[];
  followups: { id: string; time: string; title: string; href: string }[];
  newLeads: { id: string; name: string; source: string | null; phone: string | null; href: string }[];
  tasks: { id: string; title: string; due: string | null }[];
  approvals: { id: string; who: string; days: number }[];
  availability: { id: string; name: string; available: number; total: number }[];
  /** Ενότητες που επιτρέπονται στον ρόλο (Ρυθμίσεις → Mobile app → Ρόλοι). */
  modules: string[];
}

export interface AppTab { key: string; label: string; href: string; icon: 'home' | 'building' | 'file' | 'gift' | 'user' | 'inbox' | 'calendar' | 'tasks' }

/** Κάτω μπάρα της εφαρμογής πελατών. `portal` = /buyer, /homeowner ή /investor. */
export function customerTabs(portal: string): AppTab[] {
  return [
    { key: 'home', label: 'Αρχική', href: '/app', icon: 'home' },
    { key: 'projects', label: 'Ακίνητα', href: '/app/projects', icon: 'building' },
    { key: 'documents', label: 'Έγγραφα', href: portal === '/investor' ? '/investor' : `${portal}/documents`, icon: 'file' },
    { key: 'benefits', label: 'Benefits', href: `${portal}/benefits`, icon: 'gift' },
    { key: 'profile', label: 'Προφίλ', href: '/app/profile', icon: 'user' },
  ];
}

/** Κάτω μπάρα της εφαρμογής ομάδας — μόνο ό,τι επιτρέπεται στον ρόλο. */
export function adminTabs(modules: string[]): AppTab[] {
  const all: (AppTab & { module?: string })[] = [
    { key: 'home', label: 'Αρχική', href: '/team', icon: 'home' },
    { key: 'leads', label: 'Leads', href: '/sales/leads', icon: 'inbox', module: 'leads' },
    { key: 'calendar', label: 'Ημερολόγιο', href: '/calendar', icon: 'calendar', module: 'calendar' },
    { key: 'tasks', label: 'Εργασίες', href: '/tasks', icon: 'tasks', module: 'tasks' },
    { key: 'profile', label: 'Προφίλ', href: '/account', icon: 'user' },
  ];
  return all.filter((t) => !t.module || modules.includes(t.module));
}

/** Σε ποια block της εφαρμογής ομάδας χρειάζεται ποια ενότητα. */
export const ADMIN_BLOCK_MODULE: Record<string, string> = {
  followups: 'followups', new_leads: 'leads', tasks: 'tasks', approvals: 'hr', availability: 'projects', agenda: 'calendar',
};

export const tabsFor = (kind: MobileAppKind, portalOrModules: string | string[]) =>
  kind === 'admin' ? adminTabs(Array.isArray(portalOrModules) ? portalOrModules : []) : customerTabs(typeof portalOrModules === 'string' ? portalOrModules : '/buyer');

/** Δείγματα για την προεπισκόπηση του builder όταν δεν υπάρχουν ακόμη πραγματικά. */
export function sampleCustomerData(company: string, projects: AppProject[]): CustomerAppData {
  const first = projects[0]?.name ?? company;
  return {
    company, me: '',
    unit: { name: first, status: 'Υπό κατασκευή', href: '#' },
    construction: { pct: 62, label: 'Σκελετός', href: '#' },
    nextPayment: { amount: 72150, due: null, daysLeft: 12, href: '#' },
    documents: [{ id: 'a', title: 'Συμβόλαιο αγοράς', href: '#' }, { id: 'b', title: 'Κάτοψη', href: '#' }],
    documentsHref: '#', maintenanceHref: '#', viewingHref: '#',
    projects: projects.length ? projects : [{ id: 'x', name: company, location: '', available: 4, total: 4, fromPrice: 650000 }],
    agent: { name: company, role: 'Σύμβουλος πωλήσεων', phone: '+357', email: null },
    benefits: [{ id: '1', partner: 'Συνεργάτης', discount: '-15%', title: '', image: null }, { id: '2', partner: 'Συνεργάτης', discount: '-10%', title: '', image: null }],
    benefitsHref: '#', unread: 0,
  };
}

/** Δείγμα για την προεπισκόπηση της εφαρμογής ομάδας (με τα πραγματικά νούμερα). */
export function sampleAdminData(company: string, me: string, stats: AdminAppData['stats'], projects: AppProject[]): AdminAppData {
  return {
    company, me, stats,
    agenda: [{ id: 'a', time: '10:00', title: 'Προβολή' }, { id: 'b', time: '13:30', title: 'Υπογραφή συμβολαίου' }],
    followups: [{ id: 'f', time: '11:00', title: 'Κλήση πελάτη', href: '#' }],
    newLeads: [{ id: 'l', name: 'Νέο lead', source: 'Website', phone: null, href: '#' }],
    tasks: [{ id: 't', title: 'Ετοιμασία προσφοράς', due: null }],
    approvals: stats.pendingLeave ? [{ id: 'p', who: 'Άδεια σε αναμονή', days: 2 }] : [],
    availability: projects.map((p) => ({ id: p.id, name: p.name, available: p.available, total: p.total })),
    modules: ['leads', 'followups', 'calendar', 'tasks', 'projects', 'deals', 'maintenance', 'documents', 'financials', 'reports', 'hr'],
  };
}
