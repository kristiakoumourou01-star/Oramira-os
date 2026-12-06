import 'server-only';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { PortalBenefit } from '@/lib/benefits-shared';

/** Ενεργές παροχές που ισχύουν σήμερα για έναν ρόλο πελάτη (buyer / homeowner / investor). */
export async function loadBenefitsFor(role: string): Promise<PortalBenefit[]> {
  const db = (await createSupabaseServerClient()) as any;
  const today = new Date().toISOString().slice(0, 10);
  const { data } = await db.from('partner_benefits').select('*').eq('active', true).order('created_at', { ascending: false });
  const staff = !['buyer', 'homeowner', 'investor', 'lead', 'employee'].includes(role);
  return ((data ?? []) as any[])
    .filter((b) => (!b.valid_until || b.valid_until >= today) && (staff || (b.audience ?? []).includes(role)))
    .map((b) => ({ id: b.id, partner: b.partner, title: b.title, description: b.description, discount: b.discount, category: b.category, code: b.code, link: b.link,
      validUntil: b.valid_until, imageUrl: b.image_url ?? null, logoUrl: b.logo_url ?? null, address: b.address ?? null, phone: b.phone ?? null,
      lat: b.lat != null ? Number(b.lat) : null, lng: b.lng != null ? Number(b.lng) : null }));
}
