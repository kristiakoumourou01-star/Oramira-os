import type { Metadata, Viewport } from 'next';
import { getBranding } from '@/lib/branding';
import { AppRefresher } from '@/components/mobile/AppRefresher';

export async function generateMetadata(): Promise<Metadata> {
  const { companyName } = await getBranding();
  return {
    title: companyName,
    manifest: '/app/manifest.webmanifest',
    appleWebApp: { capable: true, title: companyName, statusBarStyle: 'default' },
  };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#F6F4EF' };

/** Εφαρμογή πελατών (κινητό). Η διάταξη έρχεται από Ρυθμίσεις → Mobile app σε κάθε άνοιγμα. */
export default function CustomerAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <AppRefresher />
    </>
  );
}
