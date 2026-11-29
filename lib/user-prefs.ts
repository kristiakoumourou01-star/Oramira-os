import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { mergeUiPrefs, type UiPrefs } from '@/lib/user-prefs-shared';

/** Οι προσωπικές προτιμήσεις διάταξης / dashboard ενός χρήστη (κενό αν δεν έχει). */
export async function getUiPrefs(profileId: string): Promise<UiPrefs> {
  try {
    const { data } = await (createSupabaseServiceRoleClient() as any).from('profiles').select('ui_prefs').eq('id', profileId).maybeSingle();
    return mergeUiPrefs(data?.ui_prefs);
  } catch {
    return {};
  }
}
