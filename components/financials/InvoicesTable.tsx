'use client';

import { useState } from 'react';
import Link from 'next/link';
import { KIND_LABEL, STATUS_LABEL, money, type InvoiceDoc } from '@/lib/invoices-shared';
import { formatDate } from '@/lib/format';
import { PopSelect } from '@/components/ui/PopSelect';
import { Pager } from '@/components/ui/SidePanel';
import { StatusPill, type Tone } from '@/components/ui/StatusPill';

const STATUS_TONE: Record<string, Tone> = {
  issued: 'blue', partially_paid: 'amber', paid: 'green',
  partially_credited: 'neutral', credited: 'neutral',
};

/** Πίνακας παραστατικών με σελιδοποίηση (10/25/50/100). Τα υπόλοιπα έρχονται έτοιμα από τη σελίδα. */
export function InvoicesTable({ rows, balances, refunds = {}, today }: { rows: InvoiceDoc[]; balances: Record<string, number>; refunds?: Record<string, number>; today: string }) {
  const [per, setPer] = useState(25);
  const [pg, setPg] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const page = Math.min(pg, pages - 1);
  const shown = rows.slice(page * per, page * per + per);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 p-4 text-[14px] text-charcoal-600">
        <span>Προβάλλονται</span>
        <PopSelect ariaLabel="Εγγραφές ανά σελίδα" width="w-[72px]" value={String(per)} onChange={(v) => { setPer(Number(v)); setPg(0); }} options={[['10', '10'], ['25', '25'], ['50', '50'], ['100', '100']]} />
        <span>εγγραφές</span>
      </div>
      <div className="overflow-x-auto border-t border-stone-line">
        <table className="o-table">
          <thead>
            <tr><th>Αριθμός</th><th>Είδος</th><th>Ημερομηνία</th><th>Πελάτης</th><th className="text-right">Καθαρό</th><th className="text-right">ΦΠΑ</th><th className="text-right">Σύνολο</th><th className="text-right">Υπόλοιπο</th><th>Κατάσταση</th></tr>
          </thead>
          <tbody>
            {shown.map((d) => {
              const isInv = d.kind === 'invoice';
              const bal = isInv ? balances[d.id] ?? 0 : null;
              const refund = isInv ? refunds[d.id] ?? 0 : 0;
              const late = isInv && !!d.due_date && d.due_date < today && (bal ?? 0) > 0;
              const sign = d.kind === 'credit_note' ? '−' : '';
              return (
                <tr key={d.id}>
                  <td><Link href={`/financials/invoices/${d.id}`} className="font-mono font-medium text-forest hover:underline" data-no-tr>{d.number}</Link></td>
                  <td>{KIND_LABEL[d.kind]}</td>
                  <td>{formatDate(d.issue_date)}</td>
                  <td className="o-strong" data-no-tr>{d.customer_name}</td>
                  <td className="figure text-right text-charcoal-600">{sign}{money(d.net_total)}</td>
                  <td className="figure text-right text-charcoal-600">{sign}{money(d.vat_total)}</td>
                  <td className="figure text-right">{sign}{money(d.total)}</td>
                  <td className={`figure text-right ${late ? 'text-signal-danger' : 'text-charcoal-600'}`}>{bal == null ? '' : refund > 0 ? <span className="whitespace-nowrap font-medium text-signal-warning"><span>Οφείλεται επιστροφή</span> <span>{money(refund)}</span></span> : money(bal)}</td>
                  <td>{isInv ? <StatusPill tone={late ? 'red' : STATUS_TONE[d.status] ?? 'neutral'} dot>{late ? 'Ληξιπρόθεσμο' : STATUS_LABEL[d.status]}</StatusPill> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager from={rows.length ? page * per + 1 : 0} to={Math.min(rows.length, page * per + per)} total={rows.length} page={page} pages={pages} onPage={setPg} />
    </>
  );
}
