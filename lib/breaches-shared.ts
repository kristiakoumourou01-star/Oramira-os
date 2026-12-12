/**
 * Μητρώο παραβιάσεων δεδομένων (GDPR άρθρα 33–34) — κοινά για server και browser.
 * Ο Επίτροπος Προστασίας Δεδομένων ενημερώνεται μέσα σε 72 ώρες από τη στιγμή
 * που το μάθαμε, εκτός αν δεν υπάρχει κίνδυνος για τα πρόσωπα.
 */

export type BreachRisk = 'unknown' | 'none' | 'risk' | 'high';
export type BreachStatus = 'open' | 'closed';

export interface Breach {
  id: string;
  title: string;
  discovered_at: string;
  occurred_at: string | null;
  description: string | null;
  data_types: string | null;
  people_affected: number | null;
  risk: BreachRisk;
  contained_at: string | null;
  commissioner_notified_at: string | null;
  commissioner_ref: string | null;
  individuals_notified_at: string | null;
  delay_reason: string | null;
  actions: string | null;
  status: BreachStatus;
  created_by_name?: string | null;
}

export const BREACH_RISKS: { key: BreachRisk; label: string; hint: string }[] = [
  { key: 'unknown', label: 'Υπό εκτίμηση', hint: 'Δεν ξέρουμε ακόμη — η προθεσμία των 72 ωρών τρέχει.' },
  { key: 'none', label: 'Χωρίς κίνδυνο', hint: 'Π.χ. κρυπτογραφημένα δεδομένα. Καταγράφεται, δεν χρειάζεται ενημέρωση Επιτρόπου.' },
  { key: 'risk', label: 'Κίνδυνος', hint: 'Ενημέρωση Επιτρόπου μέσα σε 72 ώρες.' },
  { key: 'high', label: 'Υψηλός κίνδυνος', hint: 'Ενημέρωση Επιτρόπου μέσα σε 72 ώρες και ενημέρωση των προσώπων χωρίς καθυστέρηση.' },
];

export const DEADLINE_HOURS = 72;
export const COMMISSIONER_EMAIL = 'commissioner@dataprotection.gov.cy';
export const COMMISSIONER_URL = 'https://www.dataprotection.gov.cy';

/** Χρειάζεται ενημέρωση Επιτρόπου; (ό,τι δεν είναι «Χωρίς κίνδυνο») */
export const needsCommissioner = (b: Pick<Breach, 'risk'>) => b.risk !== 'none';
/** Χρειάζεται ενημέρωση των ίδιων των προσώπων; */
export const needsIndividuals = (b: Pick<Breach, 'risk'>) => b.risk === 'high';

export function deadlineOf(b: Pick<Breach, 'discovered_at'>): Date {
  return new Date(new Date(b.discovered_at).getTime() + DEADLINE_HOURS * 3600_000);
}

export type DeadlineState =
  | { kind: 'not_needed' }
  | { kind: 'done'; late: boolean }
  | { kind: 'running'; hoursLeft: number }
  | { kind: 'overdue'; hoursOver: number };

export function deadlineState(b: { discovered_at: string; risk: BreachRisk; commissioner_notified_at?: string | null }, now = new Date()): DeadlineState {
  const due = deadlineOf(b);
  if (b.commissioner_notified_at) return { kind: 'done', late: new Date(b.commissioner_notified_at) > due };
  if (!needsCommissioner(b)) return { kind: 'not_needed' };
  const ms = due.getTime() - now.getTime();
  return ms >= 0 ? { kind: 'running', hoursLeft: Math.floor(ms / 3600_000) } : { kind: 'overdue', hoursOver: Math.ceil(-ms / 3600_000) };
}

export interface BreachInput {
  id?: string;
  title: string;
  discovered_at: string;
  occurred_at?: string | null;
  description?: string | null;
  data_types?: string | null;
  people_affected?: number | null;
  risk: BreachRisk;
  contained_at?: string | null;
  commissioner_notified_at?: string | null;
  commissioner_ref?: string | null;
  individuals_notified_at?: string | null;
  delay_reason?: string | null;
  actions?: string | null;
  status: BreachStatus;
}

const ts = (v: unknown) => {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const txt = (v: unknown, max = 4000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export function cleanBreach(x: any): { ok: true; value: BreachInput } | { ok: false; error: string } {
  const title = txt(x?.title, 200);
  if (!title) return { ok: false, error: 'Γράψτε τι συνέβη (σύντομος τίτλος).' };
  const discovered = ts(x?.discovered_at);
  if (!discovered) return { ok: false, error: 'Συμπληρώστε πότε το μάθατε.' };
  const risk = (BREACH_RISKS.map((r) => r.key) as string[]).includes(x?.risk) ? (x.risk as BreachRisk) : 'unknown';
  const people = Number(x?.people_affected);
  const value: BreachInput = {
    id: typeof x?.id === 'string' && x.id ? x.id : undefined,
    title,
    discovered_at: discovered,
    occurred_at: ts(x?.occurred_at),
    description: txt(x?.description),
    data_types: txt(x?.data_types, 1000),
    people_affected: Number.isFinite(people) && x?.people_affected !== '' && x?.people_affected != null ? Math.max(0, Math.round(people)) : null,
    risk,
    contained_at: ts(x?.contained_at),
    commissioner_notified_at: ts(x?.commissioner_notified_at),
    commissioner_ref: txt(x?.commissioner_ref, 200),
    individuals_notified_at: ts(x?.individuals_notified_at),
    delay_reason: txt(x?.delay_reason),
    actions: txt(x?.actions),
    status: x?.status === 'closed' ? 'closed' : 'open',
  };
  const st = deadlineState(value);
  if (st.kind === 'done' && st.late && !value.delay_reason) return { ok: false, error: 'Η ενημέρωση έγινε μετά τις 72 ώρες — γράψτε τον λόγο της καθυστέρησης (το ζητά ο νόμος).' };
  return { ok: true, value };
}
