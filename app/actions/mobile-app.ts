'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { ORG_SETTINGS_TAG } from '@/lib/org-settings';
import { logActivity } from '@/lib/activity';
import { writeOrgSlice } from '@/lib/org-settings-write';
import { mergeMobileApp } from '@/lib/mobile-app-shared';
import { mergeExtra } from '@/lib/settings-extra-shared';

export type MobileSaveResult = { ok: true } | { ok: false; error: string };

/**
 * Admin → Mobile app: save the layout and settings of both apps
 * (org_settings.data.mobileApp). Anyone with "Mobile app · Δημιουργεί & αλλάζει"
 * may save, not only the Owner; the value is validated before it is stored.
 */
export async function saveMobileApp(value: unknown, signInCode?: 'sms' | 'email'): Promise<MobileSaveResult> {
  const me = await requirePermission('mobileapp', 'edit');
  try {
    const clean = mergeMobileApp(value);
    // Ο κωδικός σύνδεσης (SMS / Email) είναι μία ρύθμιση, κοινή με Ρυθμίσεις → Κωδικός σύνδεσης.
    const code = signInCode === 'sms' || signInCode === 'email' ? signInCode : null;
    if (code) {
      clean.loginMethod = code;
      const { data: row, error: readErr } = await (createSupabaseServiceRoleClient() as any).from('org_settings').select('data').eq('id', 'org').maybeSingle();
      if (readErr) return { ok: false, error: readErr.message }; // ποτέ αποθήκευση πάνω σε άγνωστη τρέχουσα τιμή
      const w = await writeOrgSlice('extra', mergeExtra({ ...(row?.data?.extra ?? {}), signInCode: code }), me.id);
      if (!w.ok) return w;
    }
    // Ατομικά: μόνο το data.mobileApp (+ προηγούμενη τιμή για «Αναίρεση»).
    const w = await writeOrgSlice('mobileApp', clean, me.id);
    if (!w.ok) return w;
    revalidateTag(ORG_SETTINGS_TAG);
    await logActivity({ entityType: 'org_settings', entityId: 'org', action: 'settings_updated', metadata: { slice: 'mobileApp' } });
    revalidatePath('/settings/mobile-app');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Αποτυχία αποθήκευσης.' };
  }
}
