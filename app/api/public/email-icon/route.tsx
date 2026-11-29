import { ImageResponse } from 'next/og';

export const runtime = 'edge';

/** Εικονίδια για την υπογραφή των email (στο χρώμα της εταιρείας). Τα email δεν δέχονται SVG, γι' αυτό PNG. */
const ICONS: Record<string, React.ReactNode> = {
  phone: <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />,
  whatsapp: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
  // Ένα μόνο path ανά εικονίδιο (το PNG renderer δεν δέχεται ομάδες στοιχείων).
  web: <path d="M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M12 2a14.5 14.5 0 0 0 0 20a14.5 14.5 0 0 0 0-20M2 12h20" />,
  mail: <path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 7l-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />,
};

export function GET(req: Request) {
  const u = new URL(req.url);
  const icon = ICONS[u.searchParams.get('i') ?? ''] ?? ICONS.web;
  const c = /^[0-9a-fA-F]{6}$/.test(u.searchParams.get('c') ?? '') ? `#${u.searchParams.get('c')}` : '#2F6F6A';
  return new ImageResponse(
    (
      <div style={{ width: 64, height: 64, borderRadius: 32, background: c, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
      </div>
    ),
    { width: 64, height: 64, headers: { 'Cache-Control': 'public, max-age=604800, immutable' } },
  );
}
