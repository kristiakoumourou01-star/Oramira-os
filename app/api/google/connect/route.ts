import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'crypto';
import { requireProfile } from '@/lib/auth';
import { googleAuthUrl, googleConfigured } from '@/lib/google-calendar';

/** Short-lived cookie that ties the Google consent screen to this browser + account (OAuth CSRF guard). */
const OAUTH_STATE_COOKIE = 'g_oauth_state';

/** Start the Google Calendar OAuth flow for the signed-in user (each user connects their own calendar). */
export async function GET(request: NextRequest) {
  const profile = await requireProfile();
  const origin = request.nextUrl.origin;
  if (!googleConfigured()) return NextResponse.redirect(`${origin}/calendar?calendar=not_configured`);
  // Not while an admin is "viewing as" someone: the calendar must be connected by its owner.
  if (profile.impersonator) return NextResponse.redirect(`${origin}/calendar?calendar=error`);
  const state = randomBytes(32).toString('hex');
  const res = NextResponse.redirect(googleAuthUrl(state, origin));
  res.cookies.set(OAUTH_STATE_COOKIE, `${state}.${profile.id}`, {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/api/google', maxAge: 600,
  });
  return res;
}
