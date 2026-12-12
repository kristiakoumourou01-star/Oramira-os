import { redirect } from 'next/navigation';
import { requireProfile } from '@/lib/auth';
import { getMobileApp } from '@/lib/mobile-app';
import { loadCustomerApp, portalFor, welcomeFor } from '@/lib/mobile-app-data';
import { customerTabs } from '@/lib/mobile-app-data-shared';
import { AppHome } from '@/components/mobile/AppHome';

export const dynamic = 'force-dynamic';

/** Εφαρμογή πελατών — αρχική οθόνη, όπως τη στήνει ο builder. */
export default async function CustomerAppHome() {
  const profile = await requireProfile();
  if (profile.role === 'contractor') redirect('/contractor');
  const cfg = await getMobileApp();
  const data = await loadCustomerApp(profile, cfg);
  return <AppHome kind="customer" cfg={cfg} customer={data} tabs={customerTabs(portalFor(profile.role))} active="home" welcome={welcomeFor(cfg)} />;
}
