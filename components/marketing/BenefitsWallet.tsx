'use client';

import { useEffect, useState } from 'react';
import { Gift, MapPin, Phone, ExternalLink, Navigation, Copy, Check, List, X, Ticket } from 'lucide-react';
import { BenefitsMap } from '@/components/marketing/BenefitsMap';
import { trackBenefit } from '@/app/actions/benefits';
import type { PortalBenefit } from '@/lib/benefits-shared';
import { DATE_TAG, currentLocale } from '@/lib/locale-shared';

/**
 * Benefits στην εφαρμογή του πελάτη (όπως στο FitnessCRM): κάρτες συνεργατών με
 * έκπτωση, κωδικό, χάρτη με πινέζες και οδηγίες. Μετρά προβολές και πατήματα.
 */
export function BenefitsWallet({ rows }: { rows: PortalBenefit[] }) {
  const [cat, setCat] = useState('');
  const [mode, setMode] = useState<'list' | 'map'>('list');
  const [open, setOpen] = useState<PortalBenefit | null>(null);
  const cats = Array.from(new Set(rows.map((r) => r.category).filter(Boolean))) as string[];
  const list = rows.filter((r) => !cat || r.category === cat);
  const pinned = list.filter((r) => r.lat != null && r.lng != null);
  useEffect(() => { if (rows.length) void trackBenefit(rows.map((r) => r.id), 'view'); }, [rows]);
  const show = (b: PortalBenefit) => { setOpen(b); void trackBenefit([b.id], 'tap'); };

  if (!rows.length) return (
    <div className="rounded-2xl border border-stone-line bg-white p-8 text-center">
      <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl icon-tile"><Gift size={22} /></span>
      <p className="font-semibold text-charcoal">Δεν υπάρχουν προσφορές αυτή τη στιγμή</p>
      <p className="mt-1 text-sm text-charcoal-600">Οι εκπτώσεις των συνεργατών μας θα εμφανίζονται εδώ.</p>
    </div>
  );

  const chip = (on: boolean) => `inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-[13px] font-medium ${on ? 'border-forest bg-forest text-white' : 'border-stone-line bg-white text-charcoal-600 hover:border-forest/40'}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1">
          <button type="button" className={chip(!cat)} onClick={() => setCat('')}>Όλες</button>
          {cats.map((c) => <button key={c} type="button" className={chip(cat === c)} onClick={() => setCat(c)}>{c}</button>)}
        </div>
        {pinned.length > 0 && <span className="inline-flex rounded-[10px] border border-stone-line bg-white p-0.5">
          {([['list', List, 'Λίστα'], ['map', MapPin, 'Χάρτης']] as const).map(([k, I, l]) => <button key={k} type="button" onClick={() => setMode(k)} className={`inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium ${mode === k ? 'bg-forest text-white' : 'text-charcoal-600'}`}><I size={14} /> {l}</button>)}
        </span>}
      </div>

      {mode === 'map' ? (
        <BenefitsMap height="h-[60vh] min-h-[320px]" pins={pinned.map((b) => ({ id: b.id, lat: b.lat!, lng: b.lng!, title: b.partner, sub: [b.discount, b.title].filter(Boolean).join(' · ') }))} onOpen={(id) => { const b = rows.find((x) => x.id === id); if (b) show(b); }} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((b) => (
            <button key={b.id} type="button" onClick={() => show(b)} className="group overflow-hidden rounded-2xl border border-stone-line bg-white text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-forest/40 hover:shadow-md">
              <div className="relative h-36 bg-gradient-to-br from-forest/[0.10] to-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {b.imageUrl ? <img src={b.imageUrl} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-forest/40"><Gift size={40} /></span>}
                {b.discount && <span className="absolute right-3 top-3 rounded-full bg-forest px-3 py-1 text-[13px] font-bold text-white shadow" data-no-tr>{b.discount}</span>}
              </div>
              <div className="flex items-start gap-3 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {b.logoUrl ? <img src={b.logoUrl} alt="" className="-mt-9 h-12 w-12 shrink-0 rounded-xl border-2 border-white bg-white object-cover shadow" /> : null}
                <span className="min-w-0">
                  <span className="block text-[12px] font-semibold uppercase tracking-wide text-forest" data-no-tr>{b.partner}</span>
                  <span className="block font-semibold text-charcoal" data-no-tr>{b.title}</span>
                  {b.address && <span className="mt-1 flex items-center gap-1 text-[12px] text-charcoal-600" data-no-tr><MapPin size={12} /> <span className="truncate">{b.address}</span></span>}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
      {open && <BenefitSheet b={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function BenefitSheet({ b, onClose }: { b: PortalBenefit; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(b.code ?? ''); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ } };
  const dir = b.lat != null && b.lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${b.lat},${b.lng}` : b.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address)}` : null;
  const btn = 'inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-stone-line px-3 text-[13px] font-medium text-charcoal hover:border-forest/40';
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-charcoal/40 sm:items-center sm:p-4" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-overlay sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="relative h-44 shrink-0 bg-gradient-to-br from-forest/[0.12] to-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {b.imageUrl ? <img src={b.imageUrl} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-forest/40"><Gift size={48} /></span>}
          <button type="button" onClick={onClose} aria-label="Κλείσιμο" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow"><X size={17} /></button>
        </div>
        <div className="space-y-4 overflow-y-auto p-5">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-forest" data-no-tr>{b.partner}</p>
            <h3 className="text-xl font-semibold text-charcoal" data-no-tr>{b.title}</h3>
            {b.validUntil && <p className="mt-0.5 text-[13px] text-charcoal-600"><span>Ισχύει έως</span> {new Date(b.validUntil).toLocaleDateString(DATE_TAG[currentLocale().lang])}</p>}
          </div>
          {(b.discount || b.code) && (
            <div className="rounded-2xl border-2 border-dashed border-forest/40 bg-forest/[0.05] p-4 text-center">
              {b.discount && <p className="text-3xl font-bold text-forest" data-no-tr>{b.discount}</p>}
              {b.code ? <>
                <p className="mt-1 flex items-center justify-center gap-1.5 text-[12px] uppercase tracking-wide text-charcoal-600"><Ticket size={13} /> Κωδικός έκπτωσης</p>
                <button type="button" onClick={copy} className="mt-1 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 font-mono text-lg font-semibold tracking-widest text-charcoal shadow-sm" data-no-tr>{b.code} {copied ? <Check size={16} className="text-forest" /> : <Copy size={16} className="text-charcoal-600" />}</button>
              </> : <p className="mt-1 text-[13px] text-charcoal-600">Δείξτε αυτή την οθόνη στο κατάστημα.</p>}
            </div>
          )}
          {b.description && <p className="whitespace-pre-line text-sm text-charcoal" data-no-tr>{b.description}</p>}
          {b.lat != null && b.lng != null && <BenefitsMap height="h-[180px]" pins={[{ id: b.id, lat: b.lat, lng: b.lng, title: b.partner, sub: b.address ?? '' }]} />}
          {b.address && <p className="flex items-start gap-1.5 text-sm text-charcoal-600" data-no-tr><MapPin size={15} className="mt-0.5 shrink-0 text-forest" /> {b.address}</p>}
          <div className="flex flex-wrap gap-2">
            {dir && <a href={dir} target="_blank" rel="noopener noreferrer" className={btn}><Navigation size={15} /> Οδηγίες</a>}
            {b.phone && <a href={`tel:${b.phone.replace(/\s+/g, '')}`} className={btn}><Phone size={15} /> Κλήση</a>}
            {b.link && <a href={b.link} target="_blank" rel="noopener noreferrer" className={btn}><ExternalLink size={15} /> Ιστοσελίδα</a>}
          </div>
        </div>
      </div>
    </div>
  );
}
