'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { MapPin, Crosshair } from 'lucide-react';
import { setProjectLocation } from '@/app/actions/warranties';
import { currentLocale } from '@/lib/locale-shared';

export interface MapProjectPin { id: string; name: string; location: string | null; lat: number | null; lng: number | null; units: number; open: number }

const LEAFLET_VER = '1.9.4';
let leafletPromise: Promise<any> | null = null;
function loadLeaflet(): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('ssr'));
  if ((window as any).L) return Promise.resolve((window as any).L);
  if (!leafletPromise) {
    leafletPromise = new Promise((resolve, reject) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = `https://unpkg.com/leaflet@${LEAFLET_VER}/dist/leaflet.css`; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = `https://unpkg.com/leaflet@${LEAFLET_VER}/dist/leaflet.js`; s.async = true;
      s.onload = () => resolve((window as any).L);
      s.onerror = () => { leafletPromise = null; reject(new Error('Ο χάρτης δεν φόρτωσε (έλεγχος σύνδεσης).')); };
      document.body.appendChild(s);
    });
  }
  return leafletPromise;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const brand = () => { try { const v = getComputedStyle(document.documentElement).getPropertyValue('--c-forest').trim(); return v ? `rgb(${v.split(/\s+/).join(',')})` : '#1E3A2F'; } catch { return '#1E3A2F'; } };

/**
 * Χάρτης με όλα τα έργα (πινέζες): πού βρίσκεται το κάθε έργο, πόσες μονάδες
 * και ανοιχτά αιτήματα έχει. Με «Ορισμός θέσης» πατάτε στον χάρτη για να
 * μπει / διορθωθεί η θέση του επιλεγμένου έργου.
 */
export function ProjectsMap({ projects, selectedId, canEdit }: { projects: MapProjectPin[]; selectedId: string; canEdit: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const layer = useRef<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [pending, start] = useTransition();
  const placingRef = useRef(false);
  placingRef.current = placing;
  const selected = projects.find((p) => p.id === selectedId);
  const unplaced = projects.filter((p) => p.lat == null || p.lng == null);

  useEffect(() => {
    let alive = true;
    loadLeaflet().then((L) => {
      if (!alive || !box.current || mapRef.current) return;
      const m = L.map(box.current, { zoomControl: true, scrollWheelZoom: false }).setView([34.9, 33.2], 9);
      if (currentLocale().lang === 'el') L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(m);
      else L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles &copy; Esri' }).addTo(m);
      m.on('click', (e: any) => {
        if (!placingRef.current) return;
        setPlacing(false);
        start(async () => { const r = await setProjectLocation(selectedId, e.latlng.lat, e.latlng.lng); if (!r.ok) setErr(r.error); router.refresh(); });
      });
      mapRef.current = m;
      draw(L);
    }).catch((e) => setErr(e.message));
    return () => { alive = false; if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if ((window as any).L && mapRef.current) draw((window as any).L); }); // νέα δεδομένα μετά την αποθήκευση

  function draw(L: any) {
    const m = mapRef.current; if (!m) return;
    if (layer.current) layer.current.remove();
    const g = L.layerGroup().addTo(m); layer.current = g;
    const c = brand(); const pts: [number, number][] = [];
    for (const p of projects) {
      if (p.lat == null || p.lng == null) continue;
      const on = p.id === selectedId;
      const size = on ? 34 : 26;
      const icon = L.divIcon({ className: '', iconSize: [size, size], iconAnchor: [size / 2, size],
        html: `<div style="width:${size}px;height:${size}px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${c};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);${on ? '' : 'opacity:.85'}"></div>` });
      const href = `/property?dev=${p.id}&tab=map`;
      L.marker([p.lat, p.lng], { icon }).addTo(g).bindPopup(`<b>${esc(p.name)}</b><br>${esc(p.location ?? '')}<br>${p.units} μονάδες${p.open ? ` · ${p.open} ανοιχτά αιτήματα` : ''}<br><a href="${href}" style="color:${c}">Άνοιγμα έργου →</a>`);
      pts.push([p.lat, p.lng]);
    }
    if (selected?.lat != null && selected?.lng != null) m.setView([selected.lat, selected.lng], pts.length > 1 ? 11 : 13);
    else if (pts.length) m.fitBounds(pts, { padding: [40, 40], maxZoom: 13 });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-charcoal"><MapPin size={16} className="text-forest" /> Πού βρίσκονται τα έργα</p>
        {canEdit && selected && (
          <button type="button" disabled={pending} onClick={() => setPlacing((x) => !x)}
            className={`ml-auto inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-3 text-[13px] font-medium ${placing ? 'border-forest bg-forest text-white' : 'border-stone-line text-charcoal hover:border-forest/40'}`}>
            <Crosshair size={14} /> {placing ? <span>Πατήστε στον χάρτη…</span> : <span>Ορισμός θέσης «<span data-no-tr>{selected.name}</span>»</span>}
          </button>
        )}
      </div>
      {err && <p className="text-sm text-signal-danger">{err}</p>}
      <div ref={box} className={`h-[340px] w-full overflow-hidden rounded-xl border border-stone-line sm:h-[420px] ${placing ? 'cursor-crosshair' : ''}`} />
      {unplaced.length > 0 && (
        <p className="text-[13px] text-charcoal-600">
          <span>Χωρίς θέση στον χάρτη:</span> <span data-no-tr>{unplaced.map((p) => p.name).join(', ')}</span>. <span>Διαλέξτε το έργο και πατήστε «Ορισμός θέσης».</span>
        </p>
      )}
    </div>
  );
}
