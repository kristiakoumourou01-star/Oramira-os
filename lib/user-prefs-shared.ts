/**
 * Ο λογαριασμός μου → Διάταξη / Dashboard: προσωπικές προτιμήσεις κάθε χρήστη.
 * Ό,τι λείπει ακολουθεί τις ρυθμίσεις της εταιρείας. Client-safe.
 */
import { normalizeLayout, type DashBlock } from '@/lib/dashboard-shared';

export type SidebarDefault = 'full' | 'icons' | 'auto';

export interface UiPrefs {
  layout?: { startScreen?: string; sidebarDefault?: SidebarDefault; sidebarAccordion?: boolean };
  /** Τα κουτιά του Πίνακα με τη δική μου σειρά / ορατότητα. Κενό = της εταιρείας. */
  dashboard?: DashBlock[];
}

export function mergeUiPrefs(raw: any): UiPrefs {
  const out: UiPrefs = {};
  const l = raw?.layout;
  if (l && typeof l === 'object') {
    const layout: NonNullable<UiPrefs['layout']> = {};
    if (typeof l.startScreen === 'string' && l.startScreen.startsWith('/')) layout.startScreen = l.startScreen;
    if (['full', 'icons', 'auto'].includes(l.sidebarDefault)) layout.sidebarDefault = l.sidebarDefault;
    if (typeof l.sidebarAccordion === 'boolean') layout.sidebarAccordion = l.sidebarAccordion;
    if (Object.keys(layout).length) out.layout = layout;
  }
  if (Array.isArray(raw?.dashboard) && raw.dashboard.length) out.dashboard = normalizeLayout(raw.dashboard);
  return out;
}
