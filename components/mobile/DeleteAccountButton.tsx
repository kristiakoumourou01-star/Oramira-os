'use client';

import { useState, useTransition } from 'react';
import { Trash2 } from 'lucide-react';
import { requestAccountDeletion } from '@/app/actions/app-account';

/** Προφίλ → Διαγραφή λογαριασμού: στέλνει αίτημα στην εταιρεία. */
export function DeleteAccountButton() {
  const [ask, setAsk] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (done) return <p className="rounded-2xl bg-white p-4 text-[13.5px] text-charcoal-600 shadow-sm">Το αίτημά σας στάλθηκε. Θα επικοινωνήσουμε μαζί σας για την ολοκλήρωση.</p>;
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/[0.03]">
      {!ask ? (
        <button type="button" onClick={() => setAsk(true)} className="flex w-full items-center gap-2 text-[14px] font-medium text-signal-danger"><Trash2 size={16} /> Διαγραφή λογαριασμού</button>
      ) : (
        <div className="space-y-3">
          <p className="text-[13.5px] text-charcoal-600">Θα στείλουμε αίτημα διαγραφής του λογαριασμού και των στοιχείων σας. Στοιχεία που ο νόμος μάς υποχρεώνει να κρατήσουμε (π.χ. συμβόλαια, τιμολόγια) διατηρούνται μέχρι να λήξει η υποχρέωση.</p>
          {err && <p className="text-[13px] text-signal-danger">{err}</p>}
          <div className="flex gap-2">
            <button type="button" className="flex-1 rounded-full border border-stone-line py-2 text-[14px]" onClick={() => setAsk(false)}>Άκυρο</button>
            <button type="button" disabled={pending} className="flex-1 rounded-full bg-signal-danger py-2 text-[14px] font-semibold text-white" onClick={() => start(async () => { const r = await requestAccountDeletion(); if (r.ok) setDone(true); else setErr(r.error); })}>
              {pending ? 'Αποστολή…' : 'Αποστολή αιτήματος'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
