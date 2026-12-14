import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';

/**
 * Ατομική αποθήκευση ενός κομματιού (slice) των ρυθμίσεων: αλλάζει μόνο το
 * data->slice (και κρατά την προηγούμενη τιμή για «Αναίρεση»), στη βάση, με
 * μία εντολή. Ποτέ δεν ξαναγράφει όλο το JSON. Server-only: ο καλών έχει ήδη
 * ελέγξει δικαιώματα και έχει καθαρίσει την τιμή.
 */
export async function writeOrgSlice(slice: string, value: unknown, actorId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await (createSupabaseServiceRoleClient() as any).rpc('org_settings_set_slice', { p_slice: slice, p_value: value ?? null, p_actor: actorId });
  if (error) return { ok: false, error: /does not exist|schema cache|Could not find/i.test(error.message) ? 'Λείπει ενημέρωση της βάσης (0130).' : error.message };
  return { ok: true };
}

/** «Αναίρεση» ενός slice, ατομικά. false = δεν υπάρχει αλλαγή για αναίρεση. */
export async function undoOrgSliceWrite(slice: string, actorId: string | null): Promise<{ ok: true; undone: boolean } | { ok: false; error: string }> {
  const { data, error } = await (createSupabaseServiceRoleClient() as any).rpc('org_settings_undo_slice', { p_slice: slice, p_actor: actorId });
  if (error) return { ok: false, error: /does not exist|schema cache|Could not find/i.test(error.message) ? 'Λείπει ενημέρωση της βάσης (0130).' : error.message };
  return { ok: true, undone: data === true };
}
