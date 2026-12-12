'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Όταν ο χρήστης ξανανοίγει την εφαρμογή (επιστρέφει σε αυτή), φέρνει ξανά
 * τη διάταξη και τα δεδομένα από την πλατφόρμα — έτσι κάθε αλλαγή στον
 * builder (blocks, σειρά, κείμενα) φαίνεται χωρίς νέα εγκατάσταση.
 */
export function AppRefresher() {
  const router = useRouter();
  const last = useRef(Date.now());
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - last.current < 15_000) return;
      last.current = Date.now();
      router.refresh();
    };
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) router.refresh(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', onShow);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', onShow);
    };
  }, [router]);
  return null;
}
