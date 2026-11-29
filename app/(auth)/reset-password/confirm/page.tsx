'use client';

import { useEffect, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import Link from 'next/link';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { Logo } from '@/components/layout/Logo';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { changeOwnPassword } from '@/app/actions/account';

function Submit() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="btn-primary w-full">{pending ? 'Αποθήκευση…' : 'Αποθήκευση νέου κωδικού'}</button>;
}

/**
 * Ο σύνδεσμος του email «Ξέχασα τον κωδικό» ανοίγει εδώ: πρώτα επιβεβαιώνεται
 * ο σύνδεσμος (code / token), μετά ο χρήστης βάζει νέο κωδικό.
 */
export default function ResetPasswordConfirmPage() {
  const [ready, setReady] = useState<'checking' | 'ok' | 'bad'>('checking');
  const [state, action] = useFormState(changeOwnPassword, undefined);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    (async () => {
      try {
        const url = new URL(window.location.href);
        const code = url.searchParams.get('code');
        const tokenHash = url.searchParams.get('token_hash');
        const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else if (tokenHash) {
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
          if (error) throw error;
        } else if (hash.get('access_token') && hash.get('refresh_token')) {
          const { error } = await supabase.auth.setSession({ access_token: hash.get('access_token')!, refresh_token: hash.get('refresh_token')! });
          if (error) throw error;
        }
        const { data } = await supabase.auth.getUser();
        setReady(data.user ? 'ok' : 'bad');
        window.history.replaceState(null, '', url.pathname);
      } catch {
        setReady('bad');
      }
    })();
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <Logo tone="dark" />
          <p className="mt-2 text-sm text-charcoal-600/80">Νέος κωδικός</p>
        </div>
        <div className="panel p-8">
          {ready === 'checking' && <p className="text-sm text-charcoal-600">Έλεγχος συνδέσμου…</p>}
          {ready === 'bad' && (
            <div className="space-y-3 text-sm">
              <p className="text-charcoal">Ο σύνδεσμος έληξε ή έχει ήδη χρησιμοποιηθεί.</p>
              <Link href="/reset-password" className="btn-primary w-full justify-center">Στείλτε νέο σύνδεσμο</Link>
            </div>
          )}
          {ready === 'ok' && (state && 'ok' in state && state.ok ? (
            <div className="space-y-3 text-sm">
              <p className="text-charcoal">Ο κωδικός άλλαξε.</p>
              <Link href="/dashboard" className="btn-primary w-full justify-center">Συνέχεια</Link>
            </div>
          ) : (
            <form action={action} className="space-y-4">
              <div>
                <label className="eyebrow mb-1.5 block">Νέος κωδικός</label>
                <PasswordInput name="password" required autoComplete="new-password" />
              </div>
              <div>
                <label className="eyebrow mb-1.5 block">Επιβεβαίωση κωδικού</label>
                <PasswordInput name="confirm" required autoComplete="new-password" />
              </div>
              {state && 'error' in state && state.error && <p className="text-sm text-signal-danger">{state.error}</p>}
              <Submit />
            </form>
          ))}
        </div>
      </div>
    </div>
  );
}
