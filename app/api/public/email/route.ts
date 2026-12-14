import { NextResponse, type NextRequest } from 'next/server';
import { updateDeliveryStatus } from '@/lib/inbound-comms';
import { safeEqual, verifySvixSignature, webhookSecret } from '@/lib/public-guard';

/**
 * Email analytics webhook — provider-agnostic. Accepts Resend or Postmark event
 * payloads and updates the matching message's delivery state on the timeline
 * (delivered / opened / clicked / bounced). Keyed by provider_message_id.
 * Public route, authenticated per provider:
 *  - Resend: Svix headers (svix-id / svix-timestamp / svix-signature) signed
 *    with RESEND_WEBHOOK_SECRET ("whsec_…").
 *  - Postmark (or any other): shared secret EMAIL_WEBHOOK_SECRET, sent as the
 *    `x-webhook-secret` header or as the Basic-auth password of the webhook URL.
 * Without the relevant secret: rejected (401) in production, allowed in dev.
 */
function sharedSecretOk(request: NextRequest, secret: string): boolean {
  if (safeEqual(request.headers.get('x-webhook-secret'), secret)) return true;
  const auth = request.headers.get('authorization') ?? '';
  if (auth.toLowerCase().startsWith('basic ')) {
    try {
      const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf8');
      const pass = decoded.slice(decoded.indexOf(':') + 1);
      return safeEqual(pass, secret);
    } catch { return false; }
  }
  return false;
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  const isSvix = request.headers.has('svix-id') || request.headers.has('svix-signature');
  const s = webhookSecret(isSvix ? 'RESEND_WEBHOOK_SECRET' : 'EMAIL_WEBHOOK_SECRET');
  if ('reject' in s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if ('secret' in s) {
    const ok = isSvix ? verifySvixSignature(raw, request.headers, s.secret) : sharedSecretOk(request, s.secret);
    if (!ok) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }
  try {
    const body = JSON.parse(raw);
    // Resend: { type: 'email.delivered'|'email.opened'|'email.clicked'|'email.bounced', data: { email_id } }
    if (typeof body?.type === 'string' && body.type.startsWith('email.')) {
      const event = mapResend(body.type);
      const id = body?.data?.email_id ?? body?.data?.id;
      if (event && id) await updateDeliveryStatus({ providerMessageId: id, event, error: body?.data?.reason });
    }
    // Postmark: { RecordType: 'Delivery'|'Open'|'Click'|'Bounce', MessageID }
    else if (typeof body?.RecordType === 'string') {
      const event = mapPostmark(body.RecordType);
      const id = body?.MessageID;
      if (event && id) await updateDeliveryStatus({ providerMessageId: id, event, error: body?.Description });
    }
  } catch (err) {
    console.error('email webhook error', err);
  }
  return NextResponse.json({ ok: true });
}

function mapResend(type: string): 'delivered' | 'opened' | 'clicked' | 'bounced' | null {
  if (type === 'email.delivered') return 'delivered';
  if (type === 'email.opened') return 'opened';
  if (type === 'email.clicked') return 'clicked';
  if (type === 'email.bounced' || type === 'email.complained') return 'bounced';
  return null;
}

function mapPostmark(rec: string): 'delivered' | 'opened' | 'clicked' | 'bounced' | null {
  if (rec === 'Delivery') return 'delivered';
  if (rec === 'Open') return 'opened';
  if (rec === 'Click') return 'clicked';
  if (rec === 'Bounce' || rec === 'SpamComplaint') return 'bounced';
  return null;
}
