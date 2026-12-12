import { redirect } from 'next/navigation';
import { homeRouteForRole, isStaffRole, requireProfile } from '@/lib/auth';
import { isInternalRole } from '@/lib/permissions';
import { getMobileApp } from '@/lib/mobile-app';
import { loadAdminApp } from '@/lib/mobile-app-data';
import { adminTabs } from '@/lib/mobile-app-data-shared';
import { AppHome } from '@/components/mobile/AppHome';

export const dynamic = 'force-dynamic';

/** Εφαρμογή ομάδας — αρχική οθόνη, όπως τη στήνει ο builder, με τα δεδομένα του χρήστη. */
export default async function TeamAppHome() {
  const profile = await requireProfile();
  if (!isInternalRole(profile.role) && !isStaffRole(profile.role)) redirect(homeRouteForRole(profile.role));
  const cfg = await getMobileApp();
  const data = await loadAdminApp(profile, cfg);
  return <AppHome kind="admin" cfg={cfg} admin={data} tabs={adminTabs(data.modules)} active="home" />;
}
