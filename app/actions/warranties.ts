'use server';

import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/activity';

type R<T = {}> = ({ ok: true } & T) | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Νέα ή αλλαγή εγγύησης μονάδας (με προαιρετικό έγγραφο από τα Έγγραφα). */
export async function saveWarranty(p: { id?: string; unitId: string; category: string; startsOn?: string | null; endsOn?: string | null; notes?: string; documentId?: string | null }): Promise<R> {
  await requirePermission('property', 'edit');
  if (!UUID.test(p.unitId)) return { ok: false, error: 'Διαλέξτε μονάδα.' };
  const category = (p.category ?? '').trim().slice(0, 120);
  if (!category) return { ok: false, error: 'Γράψτε τι καλύπτει η εγγύηση.' };
  const row: Record<string, unknown> = {
    unit_id: p.unitId, category,
    starts_on: p.startsOn && DAY.test(p.startsOn) ? p.startsOn : null,
    ends_on: p.endsOn && DAY.test(p.endsOn) ? p.endsOn : null,
    notes: (p.notes ?? '').trim().slice(0, 2000) || null,
  };
  if (p.documentId !== undefined) row.document_id = p.documentId && UUID.test(p.documentId) ? p.documentId : null;
  const svc = createSupabaseServiceRoleClient() as any;
  const { error } = p.id && UUID.test(p.id) ? await svc.from('warranties').update(row).eq('id', p.id) : await svc.from('warranties').insert(row);
  if (error) return { ok: false, error: error.message };
  await logActivity({ entityType: 'unit', entityId: p.unitId, action: p.id ? 'warranty_updated' : 'warranty_added', metadata: { category } });
  revalidatePath('/property');
  return { ok: true };
}

export async function deleteWarranty(id: string): Promise<R> {
  await requirePermission('property', 'edit');
  if (!UUID.test(id)) return { ok: false, error: 'Άγνωστη εγγύηση.' };
  const { error } = await (createSupabaseServiceRoleClient() as any).from('warranties').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/property');
  return { ok: true };
}

/** Θέση έργου στον χάρτη (πατώντας πάνω στον χάρτη). */
export async function setProjectLocation(projectId: string, lat: number, lng: number): Promise<R> {
  await requirePermission('property', 'edit');
  if (!UUID.test(projectId) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { ok: false, error: 'Μη έγκυρη θέση.' };
  const { error } = await (createSupabaseServiceRoleClient() as any).from('projects').update({ latitude: lat, longitude: lng }).eq('id', projectId);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/property'); revalidatePath('/map');
  return { ok: true };
}
