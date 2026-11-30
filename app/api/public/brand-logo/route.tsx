import { ImageResponse } from 'next/og';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Το logo της εταιρείας ως εικόνα (για την υπογραφή των email· τα email δεν δείχνουν logo «data:»). */
export async function GET() {
  const db = createSupabaseServiceRoleClient() as any;
  // Πρώτα το logo «για ανοιχτό φόντο» (Ρυθμίσεις → Εμφάνιση), αλλιώς το κύριο.
  const [{ data: s }, { data }] = await Promise.all([db.from('org_settings').select('data').eq('id', 'org').maybeSingle(), db.from('org_branding').select('logo_url').eq('id', 'org').maybeSingle()]);
  const url: string | null = s?.data?.appearance?.logoOnLight || data?.logo_url || null;
  if (!url) return new Response('No logo', { status: 404 });
  // Σε λευκό κύκλο, ώστε να φαίνεται και όταν ο πελάτης έχει σκούρο θέμα (dark mode) στο email.
  return new ImageResponse(
    (
      <div style={{ width: 112, height: 112, borderRadius: 56, background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} width={100} height={100} alt="" style={{ objectFit: 'contain' }} />
      </div>
    ),
    { width: 112, height: 112, headers: { 'Cache-Control': 'public, max-age=3600' } },
  );
}
