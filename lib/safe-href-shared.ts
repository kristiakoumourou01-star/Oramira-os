/**
 * Ασφαλής σύνδεσμος από δεδομένα χρηστών: μόνο http(s), mailto, tel ή εσωτερική
 * διαδρομή (/…). Οτιδήποτε άλλο (π.χ. «javascript:…») γίνεται null, ώστε να μην
 * εκτελεστεί κώδικας όταν κάποιος πατήσει τον σύνδεσμο.
 */
export function safeHref(v: string | null | undefined): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t) return null;
  if (t.startsWith('/') && !t.startsWith('//') && !t.startsWith('/\\')) return t;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(t)) return t;
  return null;
}

/** Εσωτερική διαδρομή για ανακατεύθυνση μετά τη σύνδεση — ποτέ ξένο site (//, /\, κρυφοί χαρακτήρες). */
export function safeNextPath(next: unknown, fallback: string): string {
  if (typeof next !== 'string' || !next.startsWith('/')) return fallback;
  if (next.startsWith('//') || next.includes('\\') || /[\u0000-\u001f\u007f]/.test(next)) return fallback;
  return next;
}
