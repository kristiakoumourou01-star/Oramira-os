import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { exchangeCode } from '@/lib/google-calendar';
import { requireProfile } from '@/lib/auth';

const OAUTH_STATE_COOKIE = 'g_oauth_state';

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Google OAuth callback — checks the state cookie, exchanges the code and stores the signed-in user's tokens. */
export async function GET(request: NextRequest) {
  const base = request.nextUrl.origin;
  const params = request.nextUrl.searchParams;
  const code = params.get('code');
  const state = params.get('state') ?? '';
  const fail = () => {
    const r = NextResponse.redirect(`${base}/calendar?calendar=error`);
    r.cookies.set(OAUTH_STATE_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/google', maxAge: 0 });
    return r;
  };

  // The account is the logged-in session's — never anything that came back in the URL.
  const me = await requireProfile();
  const [cookieState, cookieProfile] = (request.cookies.get(OAUTH_STATE_COOKIE)?.value ?? '').split('.');
  if (!code || !state || !cookieState || !same(state, cookieState) || cookieProfile !== me.id || me.impersonator) return fail();

  const tokens = await exchangeCode(code, base);
  if (!tokens) return fail();

  const svc = createSupabaseServiceRoleClient();
  await svc.from('calendar_connections').upsert(
    {
      profile_id: me.id,
      provider: 'google',
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token ?? null,
      token_expiry: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'profile_id,provider' },
  );

  const res = NextResponse.redirect(`${base}/calendar?calendar=connected`);
  res.cookies.set(OAUTH_STATE_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/google', maxAge: 0 });
  return res;
}
