'use server';

import { requireProfile } from '@/lib/auth';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { notifyUser } from '@/lib/notifications';
import { logActivity } from '@/lib/activity';

/**
 * Εφαρμογή πελατών → Προφίλ → «Διαγραφή λογαριασμού» (το απαιτούν Apple και
 * GDPR). Δεν σβήνει τίποτα αυτόματα: ειδοποιεί τους διαχειριστές, που κάνουν
 * τη διαγραφή από την καρτέλα του πελάτη (GDPR), όπου ελέγχεται αν ο νόμος
 * απαιτεί να κρατηθούν στοιχεία (συμβόλαια, τιμολόγια).
 */
export async function requestAccountDeletion(): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireProfile();
  const svc = createSupabaseServiceRoleClient() as any;
  const { data: admins } = await svc.from('profiles').select('id').eq('role', 'admin').eq('is_active', true);
  const who = me.fullName || 'Πελάτης';
  for (const a of (admins ?? []) as { id: string }[]) {
    try {
      await notifyUser({ userId: a.id, title: `Αίτημα διαγραφής λογαριασμού: ${who}`, body: 'Ο πελάτης ζήτησε από την εφαρμογή να διαγραφεί ο λογαριασμός και τα στοιχεία του. Ανοίξτε την καρτέλα του → GDPR.', link: me.contactId ? `/crm/${me.contactId}` : '/settings/users' });
    } catch { /* μία αποτυχία δεν σταματά τις υπόλοιπες */ }
  }
  await logActivity({ entityType: me.contactId ? 'contact' : 'profile', entityId: me.contactId ?? me.id, action: 'account_deletion_requested', metadata: { via: 'app' } });
  return { ok: true };
}
