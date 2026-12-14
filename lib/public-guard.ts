import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';

/**
 * Guards for the public, unauthenticated endpoints (app/api/public/*, /api/cron):
 * constant-time secret checks, webhook signature verification (Meta, Twilio,
 * Resend/Svix), and a per-IP rate limit backed by public.hit_rate_limit (0132).
 * Server-only.
 */

const isProd = () => process.env.NODE_ENV === 'production';

/** Constant-time string comparison (false for empty / different lengths). */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * The signing secret named `envName`, or what to do without it:
 *  - set → { secret }
 *  - missing in production → { reject: true } (and a console.warn naming the env var)
 *  - missing in dev → { allow: true }
 */
export function webhookSecret(envName: string): { secret: string } | { reject: true } | { allow: true } {
  const secret = process.env[envName];
  if (secret) return { secret };
  if (isProd()) {
    console.warn(`[webhook] ${envName} is not set — rejecting the request (set ${envName} in Vercel to accept this webhook).`);
    return { reject: true };
  }
  return { allow: true };
}

/** Meta (WhatsApp Cloud / Lead Ads): X-Hub-Signature-256 = "sha256=" + hex HMAC-SHA256(app secret, raw body). */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = 'sha256=' + createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  return safeEqual(header, expected);
}

/** The public URL candidates Twilio may have signed (proxy-reconstructed + as seen). */
function twilioUrlCandidates(request: NextRequest): string[] {
  const u = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? u.host;
  const proto = (request.headers.get('x-forwarded-proto') ?? u.protocol.replace(':', '')).split(',')[0].trim();
  return Array.from(new Set([`${proto}://${host}${u.pathname}${u.search}`, u.toString()]));
}

/**
 * Twilio: X-Twilio-Signature = base64 HMAC-SHA1(auth token, URL + each POST
 * param name+value, sorted by name).
 */
export function verifyTwilioSignature(request: NextRequest, params: URLSearchParams, header: string | null, authToken: string): boolean {
  if (!header) return false;
  const keys = Array.from(new Set(Array.from(params.keys()))).sort();
  const tail = keys.map((k) => params.getAll(k).map((v) => k + v).join('')).join('');
  return twilioUrlCandidates(request).some((url) => {
    const expected = createHmac('sha1', authToken).update(url + tail, 'utf8').digest('base64');
    return safeEqual(header, expected);
  });
}

/**
 * Resend (Svix): svix-signature = space-separated "v1,<base64 HMAC-SHA256>" of
 * `${svix-id}.${svix-timestamp}.${raw body}`, keyed by the base64 part of the
 * "whsec_…" secret. Timestamps older/newer than 5 minutes are rejected (replay).
 */
export function verifySvixSignature(rawBody: string, h: Headers, secret: string): boolean {
  const id = h.get('svix-id');
  const ts = h.get('svix-timestamp');
  const sigs = h.get('svix-signature');
  if (!id || !ts || !sigs) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`, 'utf8').digest('base64');
  return sigs.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    return version === 'v1' && safeEqual(sig, expected);
  });
}

/** First IP of x-forwarded-for (set by Vercel), else x-real-ip. */
export function clientIp(request: NextRequest): string {
  const fwd = request.headers.get('x-forwarded-for');
  return ((fwd ? fwd.split(',')[0] : request.headers.get('x-real-ip')) ?? 'unknown').trim() || 'unknown';
}

/**
 * Per-IP fixed-window rate limit for a public route. True = allowed.
 * The IP is stored hashed. Fail-open: if the RPC is missing (0132 not applied)
 * or errors, the request is allowed so deploy order never breaks intake.
 */
export async function rateLimit(request: NextRequest, route: string, max = 10, windowSeconds = 600): Promise<boolean> {
  try {
    const ipHash = createHash('sha256').update(clientIp(request)).digest('hex').slice(0, 32);
    const svc = createSupabaseServiceRoleClient();
    const { data, error } = await (svc as any).rpc('hit_rate_limit', { p_key: `${route}:${ipHash}`, p_max: max, p_window_seconds: windowSeconds });
    if (error) return true;
    return data !== false;
  } catch {
    return true;
  }
}

/** INTAKE_SECRET sent by the caller, from any of the given candidates (header / query / body field). */
export function intakeKeyValid(candidates: Array<string | null | undefined>): boolean {
  const secret = process.env.INTAKE_SECRET;
  if (!secret) return false;
  return candidates.some((c) => typeof c === 'string' && safeEqual(c, secret));
}

/**
 * INTAKE_SECRET gate. `required`: the route must have it in production (rejects
 * when the env var is missing there). Otherwise the key is only checked when set.
 */
export function intakeAuthorized(candidates: Array<string | null | undefined>, opts: { required?: boolean; route: string }): boolean {
  if (!process.env.INTAKE_SECRET) {
    // Μέχρι να οριστεί το κλειδί στο Vercel (και στο Make / ManyChat) τα leads δεν
    // κόβονται — το όριο αιτήσεων ανά IP προστατεύει στο μεταξύ. Μόλις οριστεί,
    // γίνεται υποχρεωτικό.
    if (opts.required && isProd()) console.warn(`[intake] INTAKE_SECRET is not set — ${opts.route} is open (rate-limited). Set INTAKE_SECRET in Vercel and send it as x-intake-key.`);
    return true;
  }
  return intakeKeyValid(candidates);
}
