import { redirect } from 'next/navigation';
import { Bell, ChevronRight, HelpCircle, LogOut, Monitor, ScrollText, ShieldCheck } from 'lucide-react';
import { requireProfile } from '@/lib/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getMobileApp } from '@/lib/mobile-app';
import { getOrgSettingsRaw } from '@/lib/org-settings';
import { loadCustomerApp, portalFor } from '@/lib/mobile-app-data';
import { customerTabs } from '@/lib/mobile-app-data-shared';
import { requestLocale } from '@/lib/locale-server';
import { AppHome } from '@/components/mobile/AppHome';
import { LanguagePick } from '@/components/account/LanguagePick';
import { DeleteAccountButton } from '@/components/mobile/DeleteAccountButton';

export const dynamic = 'force-dynamic';

const row = 'flex items-center gap-3 px-4 py-3.5 text-[14.5px]';

/** Εφαρμογή πελατών → Προφίλ: γλώσσα, ειδοποιήσεις, βοήθεια, όροι, απόρρητο, αποσύνδεση, διαγραφή. */
export default async function CustomerAppProfile() {
  const profile = await requireProfile();
  if (profile.role === 'contractor') redirect('/contractor');
  const [cfg, sb, { gdpr }] = await Promise.all([getMobileApp(), createSupabaseServerClient(), getOrgSettingsRaw()]);
  const d = await loadCustomerApp(profile, cfg);
  const { data: auth } = await sb.auth.getUser();
  const portal = portalFor(profile.role);
  const loc = requestLocale();
  const links: { href: string; label: string; icon: typeof Bell; ext?: boolean }[] = [
    ...(portal === '/homeowner' ? [{ href: '/homeowner/notifications', label: 'Ειδοποιήσεις', icon: Bell }] : []),
    { href: '/help', label: 'Βοήθεια', icon: HelpCircle },
    { href: portal, label: 'Πλήρης πύλη πελάτη', icon: Monitor },
    ...(gdpr.privacyUrl ? [{ href: gdpr.privacyUrl, label: 'Πολιτική Απορρήτου', icon: ShieldCheck, ext: true }] : []),
  ];
  return (
    <AppHome kind="customer" cfg={cfg} customer={d} tabs={customerTabs(portal)} active="profile" welcome="Προφίλ">
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/[0.03]">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-forest text-[18px] font-semibold text-white">{(profile.fullName || '?').slice(0, 1)}</span>
          <span className="min-w-0"><p className="truncate text-[16px] font-semibold" data-no-tr>{profile.fullName}</p><p className="truncate text-[13px] text-charcoal-600" data-no-tr>{auth.user?.email}</p></span>
        </div>

        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/[0.03]">
          <p className="mb-2 text-[13px] font-semibold text-charcoal-600">Γλώσσα</p>
          <LanguagePick lang={loc.lang} num={loc.num} />
        </div>

        <div className="divide-y divide-stone-line overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/[0.03]">
          {links.map((l) => (
            <a key={l.href} href={l.href} {...(l.ext ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={row}>
              <l.icon size={18} className="text-forest" /><span className="flex-1">{l.label}</span><ChevronRight size={16} className="text-charcoal-600/50" />
            </a>
          ))}
          {cfg.termsText && (
            <details className="group">
              <summary className={`${row} cursor-pointer list-none`}><ScrollText size={18} className="text-forest" /><span className="flex-1">Όροι χρήσης</span><ChevronRight size={16} className="text-charcoal-600/50 transition-transform group-open:rotate-90" /></summary>
              <p className="whitespace-pre-line px-4 pb-4 text-[13px] text-charcoal-600" data-no-tr>{cfg.termsText}</p>
            </details>
          )}
          <a href="/auth/signout?reason=manual" className={`${row} text-signal-danger`}><LogOut size={18} /><span className="flex-1">Αποσύνδεση</span></a>
        </div>

        {cfg.allowDeletion && <DeleteAccountButton />}
      </div>
    </AppHome>
  );
}
