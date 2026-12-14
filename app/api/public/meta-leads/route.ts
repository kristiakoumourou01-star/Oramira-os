import { NextResponse, type NextRequest } from 'next/server';
import { intakeMetaLead, fixMetaLeadTime } from '@/lib/meta-leads';
import { intakeAuthorized, rateLimit } from '@/lib/public-guard';

/**
 * Leads από τις φόρμες των διαφημίσεων Facebook / Instagram, μέσω Make
 * («Facebook Lead Ads → Watch new leads» → HTTP POST εδώ). Δέχεται JSON ή φόρμα.
 * Κλειδωμένο με INTAKE_SECRET (header x-intake-key, ?key= ή πεδίο key). Στην
 * παραγωγή, χωρίς INTAKE_SECRET απορρίπτεται κάθε κλήση.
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
  const keys = [request.headers.get('x-intake-key'), request.nextUrl.searchParams.get('key'), typeof body?.key === 'string' ? body.key : null];
  if (!intakeAuthorized(keys, { required: true, route: 'meta-leads' })) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  // Ο Make στέλνει από λίγες IP — γενναιόδωρο όριο, απλώς φρένο σε διαρροή κλειδιού.
  if (!(await rateLimit(request, 'meta-leads', 120))) {
    return NextResponse.json({ error: 'Too many requests — please try again later.' }, { status: 429 });
  }
  const items: any[] = Array.isArray(body) ? body : [body];
  const results = [];
  for (const item of items) {
    // Έλεγχος σύνδεσης (κενό δείγμα από το Make): OK χωρίς lead.
    if (!item || Object.keys(item).length === 0) { results.push({ ok: true, test: true }); continue; }
    try { results.push(request.nextUrl.searchParams.get('dates') === '1' ? await fixMetaLeadTime(item) : await intakeMetaLead(item)); } catch (err: any) { console.error('meta-leads intake', err); results.push({ ok: false, error: 'intake failed' }); }
  }
  const failed = results.filter((r: any) => !r.ok && !r.test);
  // Χωρίς contactId / leadId στην απάντηση (δημόσιο endpoint).
  const publicResults = results.map((r: any) => (r.test ? { ok: true, test: true } : r.ok ? { ok: true } : { ok: false, error: r.error ?? 'intake failed' }));
  return NextResponse.json({ ok: failed.length === 0, results: publicResults }, { status: failed.length && failed.length === results.length ? 400 : 200 });
}
