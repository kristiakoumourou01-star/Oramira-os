/** Φόρτωση Leaflet (χάρτες OpenStreetMap) μία φορά ανά σελίδα. Client-only. */
const VER = '1.9.4';
let p: Promise<any> | null = null;
export function loadLeaflet(): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('ssr'));
  if ((window as any).L) return Promise.resolve((window as any).L);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = `https://unpkg.com/leaflet@${VER}/dist/leaflet.css`; document.head.appendChild(css);
      const s = document.createElement('script'); s.src = `https://unpkg.com/leaflet@${VER}/dist/leaflet.js`; s.async = true;
      s.onload = () => resolve((window as any).L);
      s.onerror = () => { p = null; reject(new Error('Ο χάρτης δεν φόρτωσε (έλεγχος σύνδεσης).')); };
      document.body.appendChild(s);
    });
  }
  return p;
}
/** Χρώμα της εταιρείας ως rgb() για τις πινέζες. */
export function brandColor(): string {
  try { const v = getComputedStyle(document.documentElement).getPropertyValue('--c-forest').trim(); return v ? `rgb(${v.split(/\s+/).join(',')})` : '#1E3A2F'; } catch { return '#1E3A2F'; }
}
/** Πινέζα σε σχήμα σταγόνας με το χρώμα της εταιρείας. */
export function pinIcon(L: any, size = 30) {
  return L.divIcon({ className: '', iconSize: [size, size], iconAnchor: [size / 2, size],
    html: `<div style="width:${size}px;height:${size}px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${brandColor()};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)"></div>` });
}
export function tileLayer(L: any, lang: string) {
  return lang === 'el'
    ? L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' })
    : L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles &copy; Esri' });
}
