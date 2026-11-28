import { NextResponse, type NextRequest } from 'next/server';
import { intakeMetaLead, fixMetaLeadTime } from '@/lib/meta-leads';

/**
 * Leads από τις φόρμες των διαφημίσεων Facebook / Instagram, μέσω Make
 * («Facebook Lead Ads → Watch new leads» → HTTP POST εδώ). Δέχεται JSON ή φόρμα.
 * Προαιρετικά κλειδωμένο με INTAKE_SECRET (header x-intake-key ή ?key=).
 */
export async function POST(request: NextRequest) {
  let body: any;
  const type = request.headers.get('content-type') ?? '';
  try {
    if (type.includes('json')) body = await request.json();
    else if (type.includes('form')) { const fd = await request.formData(); body = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string')); }
    else { const t = await request.text(); try { body = JSON.parse(t); } catch { body = Object.fromEntries(new URLSearchParams(t)); } }
  } catch {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
  }
  const secret = process.env.INTAKE_SECRET;
  if (secret && request.headers.get('x-intake-key') !== secret && request.nextUrl.searchParams.get('key') !== secret && body?.key !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const items: any[] = Array.isArray(body) ? body : [body];
  const results = [];
  for (const item of items) {
    // Έλεγχος σύνδεσης (κενό δείγμα από το Make): OK χωρίς lead.
    if (!item || Object.keys(item).length === 0) { results.push({ ok: true, test: true }); continue; }
    try { results.push(request.nextUrl.searchParams.get('dates') === '1' ? await fixMetaLeadTime(item) : await intakeMetaLead(item)); } catch (err: any) { console.error('meta-leads intake', err); results.push({ ok: false, error: 'intake failed' }); }
  }
  const failed = results.filter((r: any) => !r.ok && !r.test);
  return NextResponse.json({ ok: failed.length === 0, results }, { status: failed.length && failed.length === results.length ? 400 : 200 });
}
