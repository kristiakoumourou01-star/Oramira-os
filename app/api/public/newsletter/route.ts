import { NextResponse, type NextRequest } from 'next/server';
import { intakeNewsletter } from '@/lib/intake';
import { readConsent, recordConsent } from '@/lib/gdpr';
import { intakeAuthorized, rateLimit } from '@/lib/public-guard';

/** Public newsletter signup — syncs into the same `contacts` identity table. */
const CORS = {
  'Access-Control-Allow-Origin': process.env.WEBSITE_ALLOWED_ORIGIN ?? '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-intake-key',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: NextRequest) {
  if (!intakeAuthorized([request.headers.get('x-intake-key')], { route: 'newsletter' })) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: CORS });
  }
  if (!(await rateLimit(request, 'newsletter'))) {
    return NextResponse.json({ error: 'Too many requests — please try again later.' }, { status: 429, headers: CORS });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400, headers: CORS });
  }
  if (!body?.email) {
    return NextResponse.json({ error: 'Email is required' }, { status: 400, headers: CORS });
  }

  const consent = await readConsent(body);
  if (!consent.ok) return NextResponse.json({ error: consent.error }, { status: 400, headers: CORS });

  try {
    const result = await intakeNewsletter({
      email: String(body.email),
      name: body.name,
      source: body.source,
      tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
    });
    // Signing up for the newsletter is itself the marketing opt-in.
    await recordConsent(result.contactId, { ...consent, marketing: true, source: 'Newsletter' });
    return NextResponse.json({ ok: true }, { headers: CORS });
  } catch (err: any) {
    console.error('[newsletter] intake failed', err?.message ?? err);
    return NextResponse.json({ error: 'Intake failed' }, { status: 500, headers: CORS });
  }
}
