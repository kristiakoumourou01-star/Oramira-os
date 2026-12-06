import { requireProfile } from '@/lib/auth';
import { MobileNav } from '@/components/layout/MobileNav';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { ImpersonationBanner } from '@/components/layout/ImpersonationBanner';
import { getOrgSettings } from '@/lib/org-settings';
import { logout } from '@/app/actions/auth';
import {
  Home,
  FileText,
  Wrench,
  ShieldCheck,
  Wallet,
  TrendingUp,
  Receipt,
  MessageSquare,
  Building2,
  HardHat,
  KeyRound,
  Bell,
  History,
  CalendarClock,
  LogOut,
  HelpCircle,
  Gift,
} from 'lucide-react';
import { redirect } from 'next/navigation';
import { navLabel, t } from '@/lib/i18n';

/**
 * One shared shell for all four external roles — buyer, homeowner,
 * investor, contractor. Only the nav section differs; this is what keeps
 * the brand identity ("luxury developer OS") consistent across every
 * client-facing surface instead of four visually disconnected portals.
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile();

  const sectionsByRole: Record<string, any[]> = {
    buyer: [
      {
        items: [
          { href: '/buyer', label: 'Overview', icon: Home },
          { href: '/buyer/my-unit', label: 'My Unit', icon: Building2 },
          { href: '/buyer/payments', label: 'Payment Center', icon: Wallet },
          { href: '/buyer/construction', label: 'Construction', icon: HardHat },
          { href: '/buyer/documents', label: 'Documents', icon: FileText },
          { href: '/buyer/messages', label: 'Messages', icon: MessageSquare },
          { href: '/buyer/handover', label: 'Handover', icon: KeyRound },
          { href: '/buyer/benefits', label: 'Benefits', icon: Gift },
          { href: '/help', label: 'Help', icon: HelpCircle },
        ],
      },
    ],
    homeowner: [
      {
        items: [
          { href: '/homeowner', label: 'Overview', icon: Home },
          { href: '/homeowner/project', label: 'My Property', icon: Building2 },
          { href: '/homeowner/maintenance', label: 'Maintenance', icon: Wrench },
          { href: '/homeowner/warranty', label: 'Warranty', icon: ShieldCheck },
          { href: '/homeowner/contractor', label: 'Contractor', icon: HardHat },
          { href: '/homeowner/documents', label: 'Home Documents', icon: FileText },
          { href: '/homeowner/history', label: 'Property History', icon: History },
          { href: '/homeowner/notifications', label: 'Notifications', icon: Bell },
          { href: '/homeowner/benefits', label: 'Benefits', icon: Gift },
          { href: '/help', label: 'Help', icon: HelpCircle },
        ],
      },
    ],
    investor: [
      {
        items: [
          { href: '/investor', label: 'Overview', icon: Home },
          { href: '/investor/benefits', label: 'Benefits', icon: Gift },
          { href: '/help', label: 'Help', icon: HelpCircle },
        ],
      },
    ],
    contractor: [
      {
        items: [
          { href: '/contractor', label: 'Assigned Jobs', icon: Wrench },
          { href: '/contractor/schedule', label: 'Schedule', icon: CalendarClock },
          { href: '/contractor/invoices', label: 'Invoices', icon: Receipt },
          { href: '/contractor/performance', label: 'Performance', icon: TrendingUp },
          { href: '/help', label: 'Help', icon: HelpCircle },
        ],
      },
    ],
  };

  const raw = sectionsByRole[profile.role];
  if (!raw) redirect('/login');
  const sections = raw.map((sct: any) => ({ ...sct, items: sct.items.map((it: any) => ({ ...it, label: navLabel(it.href, it.label) })) }));
  const compact = (await getOrgSettings()).layout.sidebarCompact;

  const footer = (
    <form action={logout}>
      <button type="submit" title={t('signOut')} className={`flex w-full items-center rounded py-2 text-sm text-stone-100/65 hover:bg-white/5 hover:text-stone-100 ${compact ? 'justify-center px-0' : 'gap-3 px-3'}`}>
        <LogOut size={16} strokeWidth={1.75} />
        {!compact && t('signOut')}
      </button>
    </form>
  );
  const footerFull = (
    <form action={logout}>
      <button type="submit" className="flex w-full items-center gap-3 rounded px-3 py-2 text-sm text-stone-100/65 hover:bg-white/5 hover:text-stone-100">
        <LogOut size={16} strokeWidth={1.75} />{t('signOut')}
      </button>
    </form>
  );

  return (
    <div className="flex">
      <Sidebar className="hidden md:flex" sections={sections} compact={compact} footer={footer} />
      <div className="min-w-0 flex-1">
        {profile.impersonator && <ImpersonationBanner name={profile.fullName} role={profile.role} />}
        <TopBar profile={profile} start={<MobileNav><Sidebar sections={sections} compact={false} footer={footerFull} /></MobileNav>} />
        <main className="p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
