import { NextResponse } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { unsubOk } from '@/lib/unsubscribe';

export const dynamic = 'force-dynamic';

const page = (title: string, text: string) => new NextResponse(
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:Arial,Helvetica,sans-serif;background:#f6f7f6;margin:0;padding:48px 16px"><div style="max-width:440px;margin:0 auto;background:#fff;border:1px solid #e3e6e3;border-radius:16px;padding:28px;text-align:center"><h1 style="font-size:20px;color:#1E3A2F;margin:0 0 10px">${title}</h1><p style="color:#444;font-size:14px;line-height:1.6;margin:0">${text}</p></div></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8' } },
);

/** Απεγγραφή με ένα κλικ από τα προωθητικά μηνύματα (email). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const c = u.searchParams.get('c') ?? '';
  const s = u.searchParams.get('s') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(c) || !unsubOk(c, s)) return page('Μη έγκυρος σύνδεσμος', 'Ο σύνδεσμος απεγγραφής δεν είναι έγκυρος. / This unsubscribe link is not valid.');
  const svc = createSupabaseServiceRoleClient() as any;
  const now = new Date().toISOString();
  // Η απεγγραφή σταματά και τα αυτόματα μηνύματα (σειρά follow-up, επαναφορά):
  // μπαίνει η ετικέτα «Χωρίς αυτόματα», που την τηρούν όλοι οι αυτοματισμοί.
  const { data: cur } = await svc.from('contacts').select('tags').eq('id', c).maybeSingle();
  const tags = Array.from(new Set([...(((cur as any)?.tags ?? []) as string[]), 'Χωρίς αυτόματα']));
  await svc.from('contacts').update({ marketing_opt_in: false, receive_email: false, tags } as any).eq('id', c);
  await svc.from('newsletter_subscribers').update({ unsubscribed_at: now }).eq('contact_id', c).is('unsubscribed_at', null);
  await svc.from('activity_log').insert({ entity_type: 'contact', entity_id: c, action: 'marketing_unsubscribed', metadata: { via: 'email_link' } }).then(() => null, () => null);
  return page('Έγινε απεγγραφή', 'Δεν θα λαμβάνετε πλέον προωθητικά email. / You will no longer receive marketing emails.');
}
export const POST = GET;
