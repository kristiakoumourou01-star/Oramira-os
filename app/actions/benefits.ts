'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { geocodeText } from '@/lib/geocode';

type R = { ok: true } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUD = ['buyer', 'homeowner', 'investor', 'lead', 'employee'];
const url = (v: unknown) => (typeof v === 'string' && /^https:\/\//i.test(v.trim()) ? v.trim().slice(0, 600) : null);
const num = (v: unknown, lim: number) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim ? v : null);
const t = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '') || null;

export interface BenefitInput { partner: string; title: string; description?: string; discount?: string; category?: string; code?: string; link?: string; audience?: string[]; active?: boolean; validUntil?: string; imageUrl?: string; logoUrl?: string; address?: string; phone?: string; lat?: number | null; lng?: number | null }

/** Νέα ή αλλαγή παροχής συνεργάτη (έκπτωση για αγοραστές / ιδιοκτήτες). */
export async function saveBenefit(id: string | null, input: BenefitInput): Promise<R> {
  const me = await requirePermission('marketing', 'edit');
  const partner = t(input.partner, 120), title = t(input.title, 160);
  if (!partner || !title) return { ok: false, error: 'Γράψτε συνεργάτη και τίτλο.' };
  const link = t(input.link, 400);
  if (link && !/^https?:\/\//i.test(link)) return { ok: false, error: 'Ο σύνδεσμος πρέπει να ξεκινά με https://' };
  const row = {
    partner, title, description: t(input.description, 2000), discount: t(input.discount, 60), category: t(input.category, 60), code: t(input.code, 60), link,
    audience: (input.audience ?? []).filter((a) => AUD.includes(a)), active: input.active !== false, valid_until: input.validUntil || null,
    image_url: url(input.imageUrl), logo_url: url(input.logoUrl), address: t(input.address, 240), phone: t(input.phone, 40),
    lat: num(input.lat, 90), lng: num(input.lng, 180),
  } as Record<string, unknown>;
  // Διεύθυνση χωρίς πινέζα → βρίσκουμε τη θέση αυτόματα.
  if (row.address && (row.lat == null || row.lng == null)) { const g = await geocodeText(row.address as string); if (g) { row.lat = g.lat; row.lng = g.lng; } }
  if (!row.address && input.lat == null) { row.lat = null; row.lng = null; }
  const db = (await createSupabaseServerClient()) as any;
  const { error } = id && UUID.test(id) ? await db.from('partner_benefits').update(row).eq('id', id) : await db.from('partner_benefits').insert({ ...row, created_by: me.id });
  if (error) return { ok: false, error: /does not exist|schema cache/i.test(error.message) ? 'Λείπει ενημέρωση της βάσης (0083 / 0119).' : error.message };
  revalidatePath('/benefits');
  return { ok: true };
}

export async function deleteBenefit(id: string): Promise<R> {
  await requirePermission('marketing', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άκυρη παροχή.' };
  const db = (await createSupabaseServerClient()) as any;
  const { error } = await db.from('partner_benefits').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/benefits');
  return { ok: true };
}

/** Από την εφαρμογή του πελάτη: μετρά προβολές (view) ή πατήματα (tap). */
export async function trackBenefit(ids: string[], kind: 'view' | 'tap'): Promise<void> {
  const list = (ids ?? []).filter((i) => UUID.test(i)).slice(0, 100);
  if (!list.length || !['view', 'tap'].includes(kind)) return;
  const db = (await createSupabaseServerClient()) as any;
  await db.rpc('benefit_track', { ids: list, kind });
}
