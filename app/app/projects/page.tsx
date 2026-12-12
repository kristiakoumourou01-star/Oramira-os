import { redirect } from 'next/navigation';
import { Building2, Calendar, MapPin } from 'lucide-react';
import { requireProfile } from '@/lib/auth';
import { getMobileApp } from '@/lib/mobile-app';
import { loadCustomerApp, portalFor } from '@/lib/mobile-app-data';
import { customerTabs } from '@/lib/mobile-app-data-shared';
import { AppHome } from '@/components/mobile/AppHome';
import { formatCurrency } from '@/lib/format';

export const dynamic = 'force-dynamic';

/** Εφαρμογή πελατών → Ακίνητα: τα έργα που δείχνει το Content του builder. */
export default async function CustomerAppProjects() {
  const profile = await requireProfile();
  if (profile.role === 'contractor') redirect('/contractor');
  const cfg = await getMobileApp();
  const d = await loadCustomerApp(profile, cfg);
  const projects = cfg.availableOnly ? d.projects.filter((p) => p.available > 0) : d.projects;
  return (
    <AppHome kind="customer" cfg={cfg} customer={d} tabs={customerTabs(portalFor(profile.role))} active="projects" welcome="Ακίνητα">
      <div className="space-y-4">
        {projects.length === 0 && <p className="rounded-2xl bg-white p-4 text-[13.5px] text-charcoal-600 shadow-sm">Δεν υπάρχουν διαθέσιμα έργα αυτή τη στιγμή.</p>}
        {projects.map((p) => (
          <article key={p.id} className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/[0.03]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.image ? <img src={p.image} alt="" className="h-48 w-full object-cover" /> : <div className="flex h-32 items-center justify-center bg-forest/15 text-forest"><Building2 size={28} /></div>}
            <div className="space-y-2 p-4">
              <h2 className="text-[17px] font-semibold" data-no-tr>{p.name}</h2>
              {p.tagline && <p className="text-[13.5px] text-charcoal-600" data-no-tr>{p.tagline}</p>}
              {p.location && <p className="flex items-center gap-1.5 text-[13px] text-charcoal-600"><MapPin size={14} className="text-forest" /><span data-no-tr>{p.location}</span></p>}
              {(cfg.showAvailability || cfg.showPrices) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {cfg.showAvailability && <span className="rounded-full bg-forest/10 px-3 py-1 text-[12.5px] font-medium text-forest"><span>{p.available}</span> <span>διαθέσιμες</span></span>}
                  {cfg.showPrices && p.fromPrice ? <span className="rounded-full bg-stone-100 px-3 py-1 text-[12.5px] font-medium"><span>από</span> <span>{formatCurrency(p.fromPrice)}</span></span> : null}
                </div>
              )}
              {cfg.allowViewings && d.viewingHref && (
                <a href={d.viewingHref} className="mt-2 flex items-center justify-center gap-2 rounded-full bg-forest py-2.5 text-[14px] font-semibold text-white"><Calendar size={16} /> Κλείστε προβολή</a>
              )}
            </div>
          </article>
        ))}
      </div>
    </AppHome>
  );
}
