import { Fragment } from 'react';
import { EARNING_LINES, DEDUCTION_LINES, CONTRIBUTION_LINES, TRANSACTION_LINES, OPTIONAL_LINES, type SlipLine } from '@/lib/payroll';
import type { PayslipData } from '@/lib/payslip-shared';
import { formatDecimal } from '@/lib/format';

const f = (n: number | undefined) => formatDecimal(Number(n ?? 0));
const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const cell = 'px-1.5 py-[2px]';

/** Μία από τις τέσσερις στήλες (Earnings / Deductions / Contributions / Transactions) με Period και To Date. */
function Col({ title, lines, now, ytd, last }: { title: string; lines: SlipLine[]; now: Record<string, number>; ytd: Record<string, number>; last?: boolean }) {
  const rows = lines.filter(([k]) => !OPTIONAL_LINES.includes(k) || Number(now[k] ?? 0) !== 0 || Number(ytd[k] ?? 0) !== 0);
  return (
    <div className={last ? '' : 'border-r border-charcoal/50'}><table className="w-full border-collapse text-[10.5px]">
      <thead><tr className="border-b border-charcoal/50">
        <th className={`${cell} text-left font-semibold`}>{title}</th><th className={`${cell} w-[64px] text-right font-semibold`}>Period</th><th className={`${cell} w-[72px] text-right font-semibold`}>To Date</th>
      </tr></thead>
      <tbody>{rows.map(([k, label]) => (
        <tr key={k}><td className={cell}>{label}</td><td className={`${cell} text-right tabular-nums`}>{f(now[k])}</td><td className={`${cell} text-right tabular-nums`}>{f(ytd[k])}</td></tr>
      ))}</tbody>
    </table></div>
  );
}

/**
 * Εκκαθαριστικό στη μορφή των κυπριακών συστημάτων μισθοδοσίας (όπως το δείγμα):
 * εταιρεία, στοιχεία υπαλλήλου, Earnings / Deductions / Contributions / Transactions
 * με Period και To Date, σύνολα και Net Salary. Φιλικό για εκτύπωση σε PDF.
 */
export function PayslipDocument({ d }: { d: PayslipData }) {
  const { b, ytd, company: c, employee: e } = d;
  const ded = (x: Record<string, number>) => Number(x.totalDeductions ?? 0) + Number(x.advances ?? 0);
  const dl = (rows: [string, string | null | undefined][]) => (
    <dl className="grid grid-cols-[auto_1fr] content-start gap-x-6 gap-y-[1px] text-[10.5px]">{rows.map(([k, v]) => <Fragment key={k}><dt className="font-semibold">{k}</dt><dd className="tabular-nums">{v || ''}</dd></Fragment>)}</dl>
  );
  return (
    <div className="mx-auto bg-white p-5 text-charcoal sm:p-7" lang="en" data-no-tr>
      <div className="border-2 border-charcoal/80 text-[10.5px]">
        <div className="grid grid-cols-2 gap-4 border-b border-charcoal/70 p-2.5">
          <p className="text-[11px] font-semibold uppercase">{c.name}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-[1px]">
            <dt className="font-semibold">Address:</dt><dd>{c.address.map((a) => <span key={a} className="block">{a}</span>)}</dd>
            <dt className="mt-2 font-semibold">Phone:</dt><dd className="mt-2">{c.phone}</dd>
            <dt className="font-semibold">Fax:</dt><dd>{c.fax}</dd>
            <dt className="mt-2 font-semibold">S.I.Reg.No:</dt><dd className="mt-2">{c.siRegNo}</dd>
            {c.taxId && <><dt className="font-semibold">Tax Id:</dt><dd>{c.taxId}</dd></>}
          </dl>
        </div>
        <p className="border-b border-charcoal/70 bg-stone-200/70 py-[3px] text-center font-semibold tracking-[0.7em]">PAYSLIP</p>
        <div className="grid grid-cols-[1.15fr_1fr_1fr] gap-3 border-b border-charcoal/70 p-2.5 pb-5">
          <div className="pl-6"><p className="text-[11px] font-semibold">{e.name}</p><p className="mt-3 whitespace-pre-line">{e.address}</p></div>
          {dl([['Employee ID', e.employeeNo], ['Id. Card No', e.idCard], ['Soc. Ins. No', e.siNo], ['Tax Id Code', e.taxId], ['Empl. Date', dmy(e.employmentDate)]])}
          {dl([['Basic Salary', f(b.baseGross)], ['Hourly Rate', e.hourlyRate != null ? f(e.hourlyRate) : ''], ['Payment Date', dmy(d.paymentDate)], ['Payroll Type', 'Monthly'], ['Payroll Month', `${d.period.slice(5, 7)}/${d.period.slice(0, 4)}`], ['Payroll Period', d.periodNo ? `${d.periodNo}/${d.period.slice(0, 4)}` : ''], ['Weekly Hours', e.weeklyHours != null ? f(e.weeklyHours) : '']])}
        </div>
        <div className="grid grid-cols-[1.15fr_2fr] gap-3 border-b border-charcoal/70 p-2.5">
          {dl([['Location', e.location], ['Department', e.department || e.jobTitle], ['Region', e.region], ['Local Los', e.localLos]])}
          <div className="flex flex-col justify-center gap-2">{dl([['Employee Type', e.employeeType]])}{dl([['Currency', d.currency]])}</div>
        </div>
        <div className="grid grid-cols-[1fr_1fr_1fr_0.95fr] border-b border-charcoal/70">
          <Col title="Earnings" lines={EARNING_LINES} now={b} ytd={ytd} />
          <Col title="Deductions" lines={DEDUCTION_LINES} now={b} ytd={ytd} />
          <Col title="Contributions" lines={CONTRIBUTION_LINES} now={b} ytd={ytd} />
          <Col title="Transactions" lines={TRANSACTION_LINES} now={d.tx} ytd={d.txYtd} last />
        </div>
        <div className="grid grid-cols-[3fr_0.95fr] border-b border-charcoal/70">
          <p className="border-r border-charcoal/70 bg-stone-200/70 py-[3px] text-center font-semibold tracking-[0.7em]">TOTALS</p>
          <p className="bg-stone-200/70 py-[3px] text-center font-semibold">Net Salary</p>
        </div>
        <div className="grid grid-cols-[1fr_1fr_1fr_0.95fr]">
          {([['Earnings', b.grossPay, ytd.grossPay], ['Deductions', ded(b), ded(ytd)], ['Contributions', b.employerContributions, ytd.employerContributions]] as [string, number, number][]).map(([l, p, t]) => (
            <div key={l} className="grid grid-cols-[1fr_64px_72px] items-center border-r border-charcoal/70 font-semibold"><span className={cell}>{l}</span><span className={`${cell} text-right tabular-nums`}>{f(p)}</span><span className={`${cell} text-right tabular-nums`}>{f(t)}</span></div>
          ))}
          <div className="flex items-center justify-center bg-stone-200/70 py-1.5 text-[13px] font-bold tabular-nums">{f(b.netPayable)}</div>
        </div>
      </div>
      {d.status === 'draft' && <p className="mt-3 text-center text-[11px] font-semibold uppercase tracking-wide text-signal-warning print:hidden">Draft — not approved</p>}
    </div>
  );
}
