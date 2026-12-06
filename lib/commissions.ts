import 'server-only';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';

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

/** Ακύρωση κράτησης → ακύρωση της προμήθειας που δεν έχει πληρωθεί. */
export async function cancelCommission(_db: unknown, reservationId: string): Promise<void> {
  const db = createSupabaseServiceRoleClient() as any;
  try { await db.from('commissions').update({ status: 'cancelled' }).eq('reservation_id', reservationId).eq('status', 'pending').is('payslip_id', null); } catch { /* */ }
}

/** Προμήθειες που πληρώνονται σε έναν μήνα: όσες εκκρεμούν μέχρι το τέλος του μήνα και δεν είναι σε άλλο εκκαθαριστικό. */
export async function commissionsForMonth(db: any, profileIds: string[], monthEnd: string, ownSlipIds: string[] = []): Promise<Map<string, { ids: string[]; total: number }>> {
  const out = new Map<string, { ids: string[]; total: number }>();
  if (!profileIds.length) return out;
  const { data } = await db.from('commissions').select('id, profile_id, amount, payslip_id, created_at').in('profile_id', profileIds).eq('status', 'pending').lte('created_at', `${monthEnd}T23:59:59.999Z`);
  for (const c of (data ?? []) as any[]) {
    if (c.payslip_id && !ownSlipIds.includes(c.payslip_id)) continue;
    const cur = out.get(c.profile_id) ?? { ids: [], total: 0 };
    cur.ids.push(c.id); cur.total = Math.round((cur.total + Number(c.amount ?? 0)) * 100) / 100;
    out.set(c.profile_id, cur);
  }
  return out;
}
