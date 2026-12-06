'use client';

import { useEffect, useRef, useState } from 'react';
import { loadLeaflet, pinIcon, tileLayer } from '@/lib/leaflet-shared';
import { currentLocale } from '@/lib/locale-shared';

export interface MapPin { id: string; lat: number; lng: number; title: string; sub?: string }
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/**
 * Χάρτης με πινέζες συνεργατών. Με `onPick` γίνεται επιλογέας: πατάτε ή σέρνετε
 * την πινέζα για να οριστεί η θέση.
 */
export function BenefitsMap({ pins, onPick, onOpen, height = 'h-[340px]' }: { pins: MapPin[]; onPick?: (lat: number, lng: number) => void; onOpen?: (id: string) => void; height?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const layer = useRef<any>(null);
  const pick = useRef(onPick); pick.current = onPick;
  const open = useRef(onOpen); open.current = onOpen;
  const [err, setErr] = useState<string | null>(null);
  const key = pins.map((p) => `${p.id}:${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');

  useEffect(() => {
    let alive = true;
    loadLeaflet().then((L) => {
      if (!alive || !box.current || map.current) return;
      const m = L.map(box.current, { zoomControl: true, scrollWheelZoom: false }).setView([34.9, 33.2], 9);
      tileLayer(L, currentLocale().lang).addTo(m);
      m.on('click', (e: any) => pick.current?.(e.latlng.lat, e.latlng.lng));
      map.current = m;
      draw(L);
    }).catch((e) => setErr(e.message));
    return () => { alive = false; if (map.current) { map.current.remove(); map.current = null; } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const L = (window as any).L; if (L && map.current) draw(L); }, [key]);

  function draw(L: any) {
    const m = map.current; if (!m) return;
    if (layer.current) layer.current.remove();
    const g = L.layerGroup().addTo(m); layer.current = g;
    const pts: [number, number][] = [];
    for (const p of pins) {
      const mk = L.marker([p.lat, p.lng], { icon: pinIcon(L), draggable: !!pick.current }).addTo(g);
      if (pick.current) mk.on('dragend', () => { const ll = mk.getLatLng(); pick.current?.(ll.lat, ll.lng); });
      else {
        mk.bindPopup(`<b>${esc(p.title)}</b>${p.sub ? `<br>${esc(p.sub)}` : ''}`);
        mk.on('click', () => open.current?.(p.id));
      }
      pts.push([p.lat, p.lng]);
    }
    if (pts.length === 1) m.setView(pts[0], 15);
    else if (pts.length) m.fitBounds(pts, { padding: [40, 40], maxZoom: 14 });
    setTimeout(() => m.invalidateSize(), 50);
  }

  return (
    <div>
      {err && <p className="mb-2 text-sm text-signal-danger">{err}</p>}
      <div ref={box} className={`${height} w-full overflow-hidden rounded-xl border border-stone-line ${onPick ? 'cursor-crosshair' : ''}`} />
    </div>
  );
}
