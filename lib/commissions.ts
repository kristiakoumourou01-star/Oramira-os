import 'server-only';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { addDaysISO, nicosiaDayStartMs } from '@/lib/nicosia-time-shared';

/**
 * Προμήθεια πωλητή σε κάθε κράτηση / πώληση. Ποσοστό: της μονάδας (όπως ορίζεται
 * σε κάθε ακίνητο του έργου), αλλιώς του πωλητή. Πωλητής: ο υπεύθυνος του lead,
 * αλλιώς ο υπεύθυνος πωλητής της μονάδας. Μία προμήθεια ανά κράτηση.
 */
export async function accrueCommission(_db: unknown, p: { reservationId: string; unitId: string; contactId?: string | null; leadId?: string | null }): Promise<void> {
  const db = createSupabaseServiceRoleClient() as any;
  try {
    const { data: exists } = await db.from('commissions').select('id').eq('reservation_id', p.reservationId).limit(1);
    if ((exists ?? []).length) return;
    const { data: unit } = await db.from('units').select('price, commission_pct, responsible_agent_id').eq('id', p.unitId).maybeSingle();
    let agent: string | null = null;
    if (p.leadId) agent = (await db.from('leads').select('assigned_to').eq('id', p.leadId).maybeSingle()).data?.assigned_to ?? null;
    if (!agent && p.contactId) agent = (await db.from('leads').select('assigned_to').eq('contact_id', p.contactId).not('assigned_to', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle()).data?.assigned_to ?? null;
    if (!agent) agent = unit?.responsible_agent_id ?? null;
    if (!agent) return;
    let pct = Number(unit?.commission_pct ?? 0);
    if (!(pct > 0)) pct = Number((await db.from('profiles').select('commission_pct').eq('id', agent).maybeSingle()).data?.commission_pct ?? 0);
    const base = Number(unit?.price ?? 0);
    if (!(pct > 0) || !(base > 0)) return;
    await db.from('commissions').insert({ profile_id: agent, lead_id: p.leadId ?? null, unit_id: p.unitId, reservation_id: p.reservationId, base_value: base, commission_pct: pct, amount: Math.round(base * pct) / 100, status: 'pending' });
  } catch (e) { console.error('accrueCommission', e); }
}

export interface CancelCommissionResult {
  cancelled: number;
  /** Πρόχειρα εκκαθαριστικά που περιείχαν την προμήθεια — χρειάζονται «Ενημέρωση» για να φύγει το ποσό. */
  draftPayslipIds: string[];
  /** Leads που ήταν δεμένα με την προμήθεια (για επιστροφή από «Κράτηση»). */
  leadIds: string[];
}

/**
 * Ακύρωση κράτησης → ακύρωση της προμήθειας που δεν έχει πληρωθεί. Αν η προμήθεια
 * έχει ήδη μπει σε ΠΡΟΧΕΙΡΟ εκκαθαριστικό, ακυρώνεται κι αυτή και αποδεσμεύεται
 * (payslip_id = null)· το πρόχειρο εκκαθαριστικό πρέπει να ξαναϋπολογιστεί.
 * Προμήθειες σε εγκεκριμένα / πληρωμένα εκκαθαριστικά δεν αγγίζονται.
 */
export async function cancelCommission(_db: unknown, reservationId: string): Promise<CancelCommissionResult> {
  const db = createSupabaseServiceRoleClient() as any;
  const out: CancelCommissionResult = { cancelled: 0, draftPayslipIds: [], leadIds: [] };
  try {
    const { data: rows } = await db.from('commissions').select('id, payslip_id, lead_id').eq('reservation_id', reservationId).eq('status', 'pending');
    const list = (rows ?? []) as { id: string; payslip_id: string | null; lead_id: string | null }[];
    if (!list.length) return out;
    const slipIds = Array.from(new Set(list.map((c) => c.payslip_id).filter(Boolean))) as string[];
    let drafts = new Set<string>();
    if (slipIds.length) {
      const { data: slips } = await db.from('payslips').select('id, status').in('id', slipIds);
      drafts = new Set(((slips ?? []) as any[]).filter((s) => s.status === 'draft').map((s) => s.id));
    }
    const ids = list.filter((c) => !c.payslip_id || drafts.has(c.payslip_id)).map((c) => c.id);
    if (!ids.length) return out;
    const { data: done } = await db.from('commissions').update({ status: 'cancelled', payslip_id: null })
      .in('id', ids).eq('status', 'pending').select('id, lead_id');
    out.cancelled = (done ?? []).length;
    out.draftPayslipIds = Array.from(drafts).filter((id) => list.some((c) => c.payslip_id === id && ids.includes(c.id)));
    out.leadIds = Array.from(new Set(((done ?? []) as any[]).map((c) => c.lead_id).filter(Boolean)));
    if (out.draftPayslipIds.length) console.warn('[commissions] cancelled commission was on draft payslip(s) — regenerate:', out.draftPayslipIds.join(', '));
  } catch (e) { console.error('cancelCommission', e); }
  return out;
}

/** Η πώληση έκλεισε σε άλλη τιμή → η εκκρεμής προμήθεια υπολογίζεται στην τιμή του συμβολαίου. */
export async function rebaseCommission(reservationId: string, totalPrice: number): Promise<void> {
  if (!(totalPrice > 0)) return;
  const db = createSupabaseServiceRoleClient() as any;
  try {
    const { data } = await db.from('commissions').select('id, commission_pct, payslip_id').eq('reservation_id', reservationId).eq('status', 'pending');
    for (const c of (data ?? []) as any[]) {
      const pct = Number(c.commission_pct ?? 0);
      if (!(pct > 0)) continue;
      // Αν είναι ήδη σε εκκαθαριστικό, μόνο όταν αυτό είναι πρόχειρο.
      if (c.payslip_id) {
        const { data: slip } = await db.from('payslips').select('status').eq('id', c.payslip_id).maybeSingle();
        if (slip?.status !== 'draft') continue;
      }
      await db.from('commissions').update({ base_value: totalPrice, amount: Math.round(totalPrice * pct) / 100 }).eq('id', c.id).eq('status', 'pending');
    }
  } catch (e) { console.error('rebaseCommission', e); }
}

/**
 * Προμήθειες που πληρώνονται σε έναν μήνα: όσες εκκρεμούν μέχρι το τέλος του μήνα
 * (ώρα Κύπρου — μια κράτηση στις 31/1 23:30 είναι του Ιανουαρίου) και δεν είναι σε άλλο εκκαθαριστικό.
 * Το σύνολο αθροίζεται σε λεπτά (ακέραια) για να μη μαζεύονται σφάλματα στρογγυλέματος.
 */
export async function commissionsForMonth(db: any, profileIds: string[], monthEnd: string, ownSlipIds: string[] = []): Promise<Map<string, { ids: string[]; total: number }>> {
  const out = new Map<string, { ids: string[]; total: number }>();
  if (!profileIds.length) return out;
  // Αρχή της επόμενης μέρας στη Λευκωσία, σε UTC (DST-safe).
  const until = new Date(nicosiaDayStartMs(addDaysISO(monthEnd, 1))).toISOString();
  const { data } = await db.from('commissions').select('id, profile_id, amount, payslip_id, created_at').in('profile_id', profileIds).eq('status', 'pending').lt('created_at', until);
  const cents = new Map<string, number>();
  for (const c of (data ?? []) as any[]) {
    if (c.payslip_id && !ownSlipIds.includes(c.payslip_id)) continue;
    const cur = out.get(c.profile_id) ?? { ids: [], total: 0 };
    cur.ids.push(c.id);
    const t = (cents.get(c.profile_id) ?? 0) + Math.round(Number(c.amount ?? 0) * 100);
    cents.set(c.profile_id, t);
    cur.total = t / 100;
    out.set(c.profile_id, cur);
  }
  return out;
}
