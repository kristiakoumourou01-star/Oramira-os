'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { saveEmployeeBenefits } from '@/app/actions/payroll';

export const EMPLOYEE_BENEFITS: [string, string][] = [['health_insurance', 'Ιατρική ασφάλεια'], ['company_car', 'Εταιρικό αυτοκίνητο'], ['fuel_allowance', 'Επίδομα καυσίμων'], ['phone_allowance', 'Επίδομα τηλεφώνου'], ['bonus_eligible', 'Δικαιούται bonus'], ['commission_eligible', 'Δικαιούται προμήθεια'], ['provident_fund', 'Ταμείο Προνοίας'], ['thirteenth_salary', '13ος μισθός']];

/** Παροχές του υπαλλήλου (στο πλήρες προφίλ του). */
export function EmployeeBenefits({ profileId, value, canEdit }: { profileId: string; value: Record<string, boolean>; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(value);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const flip = (k: string) => { const next = { ...v, [k]: !v[k] }; setV(next); start(async () => { const r = await saveEmployeeBenefits(profileId, next); setMsg(r.ok ? 'Αποθηκεύτηκε.' : r.error); router.refresh(); }); };
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {EMPLOYEE_BENEFITS.map(([k, l]) => (
          <button key={k} type="button" disabled={!canEdit || pending} onClick={() => flip(k)} className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-sm ${v[k] ? 'border-forest/40 bg-forest/[0.06] text-charcoal' : 'border-stone-line text-charcoal-600'} disabled:cursor-default`}>
            <span>{l}</span>{v[k] ? <Check size={16} className="text-forest" /> : <span className="h-4 w-4 rounded border border-stone-line" />}
          </button>
        ))}
      </div>
      {msg && <p className="text-[13px] text-forest">{msg}</p>}
    </div>
  );
}
