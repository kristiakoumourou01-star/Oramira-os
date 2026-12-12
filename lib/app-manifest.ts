import { getBranding } from '@/lib/branding';
import { getPublicAppearance } from '@/lib/org-settings';
import { getMobileApp } from '@/lib/mobile-app';
import type { MobileAppKind } from '@/lib/mobile-app-shared';

/**
 * Το manifest κάθε εφαρμογής κινητού: «Προσθήκη στην αρχική οθόνη» ανοίγει
 * κατευθείαν την εφαρμογή (/app ή /team), με το όνομα, το χρώμα και το
 * εικονίδιο της εταιρείας.
 */
export async function appManifest(kind: MobileAppKind): Promise<Response> {
  const [branding, appearance, cfg] = await Promise.all([getBranding(), getPublicAppearance(), getMobileApp()]);
  const name = kind === 'admin' ? `${branding.companyName} Team` : branding.companyName;
  const color = cfg.colorPrimary || branding.colorPrimary || '#1E3A2F';
  const icon = cfg.appleWallet.logo || appearance.favicon || branding.logoUrl || '/icon.svg';
  const type = /\.svg(\?|$)/i.test(icon) ? 'image/svg+xml' : /\.png(\?|$)/i.test(icon) ? 'image/png' : undefined;
  const body = {
    name,
    short_name: name.slice(0, 20),
    id: kind === 'admin' ? '/team' : '/app',
    start_url: kind === 'admin' ? '/team' : '/app',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F6F4EF',
    theme_color: color,
    icons: [{ src: icon, sizes: 'any', ...(type ? { type } : {}), purpose: 'any' }],
  };
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=300' } });
}
