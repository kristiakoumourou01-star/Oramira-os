'use client';

import { FileText, Receipt } from 'lucide-react';
import { DownloadPayslipButton } from '@/components/hr/DownloadPayslipButton';
import { StatusPill } from '@/components/ui/StatusPill';
import { toneFor } from '@/lib/status-tone-shared';
import { PAYSLIP_STATUS } from '@/lib/payslip-shared';
import { DATE_TAG, currentLocale } from '@/lib/locale-shared';
import { formatCurrency } from '@/lib/format';

export interface MyPayslipRow { id: string; period: string; status: string; paymentDate: string | null; gross: number; deductions: number; net: number }

/** Ο λογαριασμός μου → Εκκαθαριστικά: ο υπάλληλος βλέπει και κατεβάζει τα εγκεκριμένα εκκαθαριστικά του. */
export function MyPayslips({ rows }: { rows: MyPayslipRow[] }) {
  const tag = DATE_TAG[currentLocale().lang];
  const month = (p: string) => { const [y, m] = p.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(tag, { month: 'long', year: 'numeric' }); };
  if (!rows.length) return (
    <div className="panel flex flex-col items-start gap-2 p-6">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl icon-tile"><Receipt size={20} /></span>
      <p className="font-semibold text-charcoal">Δεν υπάρχουν ακόμη εκκαθαριστικά</p>
      <p className="text-sm text-charcoal-600">Θα εμφανιστούν εδώ μόλις εγκριθεί η μισθοδοσία του μήνα.</p>
    </div>
  );
  return (
    <div className="overflow-hidden rounded-2xl border border-stone-line bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div className="overflow-x-auto">
        <table className="o-table">
          <thead><tr><th>Μήνας</th><th>Πληρωμή</th><th className="text-right">Μικτά</th><th className="text-right">Αποκοπές</th><th className="text-right">Καθαρά</th><th>Κατάσταση</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td className="o-strong capitalize">{month(r.period)}</td>
              <td className="tabular-nums">{r.paymentDate ? new Date(r.paymentDate).toLocaleDateString(tag) : '—'}</td>
              <td className="text-right tabular-nums">{formatCurrency(r.gross)}</td>
              <td className="text-right tabular-nums">{formatCurrency(r.deductions)}</td>
              <td className="text-right font-semibold tabular-nums">{formatCurrency(r.net)}</td>
              <td><StatusPill tone={toneFor(r.status)} dot>{PAYSLIP_STATUS[r.status] ?? r.status}</StatusPill></td>
              <td className="text-right"><span className="inline-flex items-center gap-1.5">
                <a href={`/payslips/${r.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-stone-line px-2.5 text-[12px] text-charcoal hover:border-forest/40"><FileText size={13} /> Προβολή</a>
                <DownloadPayslipButton payslipId={r.id} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-forest px-2.5 text-[12px] font-medium text-white hover:bg-forest/90" />
              </span></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
