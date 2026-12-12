import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';

/** Υπογεγραμμένος σύνδεσμος απεγγραφής από marketing (GDPR / ν. 112(I)/2004). */
const key = () => `unsub:${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''}`;
export const unsubSig = (contactId: string) => createHmac('sha256', key()).update(contactId).digest('base64url').slice(0, 32);
export function unsubOk(contactId: string, sig: string): boolean {
  const a = Buffer.from(unsubSig(contactId)); const b = Buffer.from(sig ?? '');
  return a.length === b.length && timingSafeEqual(a, b);
}
export function unsubscribeUrl(contactId: string | null | undefined): string | undefined {
  if (!contactId) return undefined;
  const base = process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
  return base ? `${base.replace(/\/$/, '')}/api/public/unsubscribe?c=${encodeURIComponent(contactId)}&s=${unsubSig(contactId)}` : undefined;
}
