import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Το logo της εταιρείας ως εικόνα (για την υπογραφή των email· τα email δεν δείχνουν logo «data:»). */
export async function GET() {
  const db = createSupabaseServiceRoleClient() as any;
  // Πρώτα το logo «για ανοιχτό φόντο» (Ρυθμίσεις → Εμφάνιση), αλλιώς το κύριο.
  const [{ data: s }, { data }] = await Promise.all([db.from('org_settings').select('data').eq('id', 'org').maybeSingle(), db.from('org_branding').select('logo_url').eq('id', 'org').maybeSingle()]);
  const url: string | null = s?.data?.appearance?.logoOnLight || data?.logo_url || null;
  if (!url) return new Response('No logo', { status: 404 });
  if (/^https?:\/\//i.test(url)) return Response.redirect(url, 302);
  const m = /^data:([^;,]+);base64,(.+)$/.exec(url);
  if (!m) return new Response('No logo', { status: 404 });
  const bytes = Uint8Array.from(Buffer.from(m[2], 'base64'));
  return new Response(bytes, { headers: { 'Content-Type': m[1], 'Cache-Control': 'public, max-age=3600' } });
}
