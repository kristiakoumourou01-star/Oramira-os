'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Check, UserCog } from 'lucide-react';
import { saveBrandBasics, saveLogo } from '@/app/actions/branding';
import { saveOrgSlice } from '@/app/actions/org-settings';
import type { Lang, NumFmt } from '@/lib/locale-shared'; // props kept for callers
import type { LayoutSettings } from '@/lib/org-settings-shared';
import { onLiveBrand, patchLiveBrand } from '@/lib/brand-live';
import { SettingsBlock, FieldLabel, LogoDrop, ColorField } from '@/components/admin/settings-ui';
import { autoSecondary, glowOf, matchingSecondaries } from '@/lib/branding-shared';
import { Sparkles, Users, CalendarDays, TrendingUp } from 'lucide-react';

const SWATCHES = ['#1E3A2F', '#159947', '#2F6F6A', '#2563EB', '#7C3AED', '#C0396B', '#D9612B'];

/**
 * Settings → Εμφάνιση (επάνω μέρος): πρώτη μέρα εβδομάδας, χρώματα brand με
 * έτοιμες αποχρώσεις, logo — για όλη την εταιρεία. Τα προσωπικά (θέμα,
 * γραμματοσειρά, γλώσσα) είναι στο Ο λογαριασμός μου.
 */
export function AppearanceBasics({ primary, secondary, logoUrl, layout, canEdit }: {
  primary: string; secondary: string; logoUrl: string | null; layout: LayoutSettings; lang: Lang; num: NumFmt; canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [week, setWeek] = useState(layout.weekStart);
  const [c1, setC1] = useState(primary);
  const [c2, setC2] = useState(secondary);
  const [logo, setLogo] = useState<string | null>(logoUrl);
  // Το δεύτερο χρώμα ακολουθεί αυτόματα το κύριο (ταιριαστή απαλή απόχρωση), εκτός αν διαλέξετε δικό σας.
  const [follow, setFollow] = useState(() => !secondary || secondary.toUpperCase() === autoSecondary(primary).toUpperCase());
  useEffect(() => { if (follow && /^#[0-9a-fA-F]{6}$/.test(c1)) setC2(autoSecondary(c1)); }, [c1, follow]);
  const valid1 = /^#[0-9a-fA-F]{6}$/.test(c1) ? c1 : primary;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => onLiveBrand((d) => { setC1((x) => (x.toUpperCase() === d.colorPrimary ? x : d.colorPrimary)); setC2((x) => (x.toUpperCase() === d.colorSecondary ? x : d.colorSecondary)); }), []);
  // Ζωντανά σε όλη την οθόνη (και στην προεπισκόπηση) πριν την αποθήκευση.
  useEffect(() => { if (/^#[0-9a-fA-F]{6}$/.test(c1)) patchLiveBrand({ colorPrimary: c1.toUpperCase() }); }, [c1]);
  useEffect(() => { if (/^#[0-9a-fA-F]{6}$/.test(c2)) patchLiveBrand({ colorSecondary: c2.toUpperCase() }); }, [c2]);

  const saveColors = () => start(async () => {
    const r = await saveBrandBasics({ colorPrimary: c1, ...(c2 ? { colorSecondary: c2 } : {}) });
    setMsg(r.ok ? { ok: true, text: 'Τα χρώματα εφαρμόστηκαν για όλους.' } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  });

  return (
    <div className="space-y-6">
      <Link href="/account?tab=display" className="flex items-center gap-3 rounded-xl border border-stone-line bg-white p-4 hover:border-forest/40">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg icon-tile"><UserCog size={17} /></span>
        <span className="min-w-0 flex-1"><span className="block font-medium text-charcoal">Θέμα, μέγεθος γραμματοσειράς και γλώσσα</span><span className="text-sm text-charcoal-600/70">Είναι προσωπικά — τα αλλάζετε στο «Ο λογαριασμός μου → Εμφάνιση».</span></span>
      </Link>

      <SettingsBlock title="Ημερολόγιο">
        <label className="block max-w-xs">
          <FieldLabel>Η εβδομάδα ξεκινά (για όλους)</FieldLabel>
          <select className="input" disabled={!canEdit} value={week} onChange={(e) => {
            const w = e.target.value as LayoutSettings['weekStart']; setWeek(w);
            start(async () => { const r = await saveOrgSlice('layout', { ...layout, weekStart: w }); setMsg(r.ok ? { ok: true, text: 'Αποθηκεύτηκε.' } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
          }}>
            <option value="monday">Δευτέρα</option><option value="sunday">Κυριακή</option><option value="saturday">Σάββατο</option>
          </select>
        </label>
      </SettingsBlock>

      <section className="space-y-2">
        <h3 className="flex flex-wrap items-baseline gap-3 font-display text-xl text-charcoal">Χρώμα brand · κύριο <span className="font-sans text-[11px] font-semibold uppercase tracking-wide text-charcoal-600/70">Για όλους</span></h3>
        <p className="text-sm text-charcoal-600/75">Το χρώμα ισχύει σε όλη την εταιρεία και φαίνεται στην οθόνη κάθε συνεργάτη.</p>
        <div className="panel space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-3">
            {SWATCHES.map((c) => (
              <button key={c} type="button" disabled={!canEdit} onClick={() => setC1(c)} aria-label={`Χρώμα ${c}`}
                className={`h-14 w-14 rounded-2xl transition-transform hover:scale-105 ${c1.toUpperCase() === c ? 'ring-4 ring-offset-2' : ''}`} style={{ background: c, ['--tw-ring-color' as any]: `${c}66` }} />
            ))}
            <input type="color" disabled={!canEdit} value={/^#[0-9a-fA-F]{6}$/.test(c1) ? c1 : '#1E3A2F'} onChange={(e) => setC1(e.target.value.toUpperCase())} className="h-10 w-14 cursor-pointer rounded border border-stone-line" aria-label="Δικό σας χρώμα" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><FieldLabel>Χρώμα brand · κύριο</FieldLabel><ColorField value={c1} disabled={!canEdit} onChange={setC1} /></label>
            <label className="block"><FieldLabel>Χρώμα brand · δεύτερο</FieldLabel><ColorField value={c2} disabled={!canEdit} placeholder="#2563EB" onChange={(v) => { setFollow(false); setC2(v); }} />
              <span className="mt-1 block text-xs text-charcoal-600/60">Δευτερεύουσες επιφάνειες: καρτέλες, αναζήτηση, μπάρες.</span></label>
          </div>
          <div className="space-y-2 rounded-xl border border-stone-line p-3">
            <label className="flex items-center gap-2 text-sm text-charcoal"><input type="checkbox" disabled={!canEdit} checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Το δεύτερο χρώμα ταιριάζει αυτόματα με το κύριο</label>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-charcoal-600">Ταιριαστά με το κύριο:</span>
              {matchingSecondaries(valid1).map((c, i) => (
                <button key={c} type="button" disabled={!canEdit} onClick={() => { setFollow(i === 0); setC2(c); }} aria-label={`Χρώμα ${c}`} title={c}
                  className={`h-8 w-8 rounded-lg border border-stone-line transition-transform hover:scale-110 ${c2.toUpperCase() === c ? 'ring-2 ring-forest ring-offset-2' : ''}`} style={{ background: c }} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <span className="text-xs text-charcoal-600">Έτσι φαίνονται:</span>
              {[Users, CalendarDays, TrendingUp, Sparkles].map((I, i) => <span key={i} className="flex h-9 w-9 items-center justify-center rounded-lg icon-tile"><I size={17} /></span>)}
              <span className="rounded-full bg-forest px-3 py-1 text-xs font-medium text-white">Επιλεγμένο</span>
              <span className="rounded-full border border-forest/30 bg-forest/[0.08] px-3 py-1 text-xs font-medium text-forest">Ετικέτα</span>
              <span className="rounded-lg px-3 py-1 text-xs text-charcoal" style={{ background: c2 }}>Δεύτερο χρώμα</span>
              <span className="h-3 w-3 rounded-full" style={{ background: glowOf(valid1) }} title="Φωτεινή εκδοχή του κύριου" />
            </div>
          </div>
          {canEdit && <button type="button" disabled={pending || (c1 === primary && c2 === secondary)} onClick={saveColors} className="btn-primary"><Check size={15} /> {pending ? 'Αποθήκευση…' : 'Εφαρμογή χρωμάτων'}</button>}
          <div>
            <FieldLabel>Logo</FieldLabel>
            <LogoDrop value={logo} disabled={!canEdit} onChange={async (v) => { const r = await saveLogo(v); if (r.ok) { setLogo(v); router.refresh(); } else setMsg({ ok: false, text: r.error }); }} />
          </div>
          {msg && <p className={`text-sm ${msg.ok ? 'text-forest' : 'text-signal-danger'}`}>{msg.text}</p>}
        </div>
      </section>
    </div>
  );
}
