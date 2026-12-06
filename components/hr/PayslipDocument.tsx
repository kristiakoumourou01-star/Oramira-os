import { Fragment } from 'react';
import { EARNING_LINES, DEDUCTION_LINES, CONTRIBUTION_LINES, type SlipLine } from '@/lib/payroll';
import type { PayslipData } from '@/lib/payslip-shared';
import { formatDate, formatDecimal } from '@/lib/format';

const f = (n: number | undefined) => formatDecimal(Number(n ?? 0));

/** Στήλη «Earnings / Deductions / Contributions» με Period και To Date (όπως τα κυπριακά εκκαθαριστικά). */
function Col({ title, lines, d, alwaysShow }: { title: string; lines: SlipLine[]; d: PayslipData; alwaysShow: string[] }) {
  const shown = lines.filter(([k]) => alwaysShow.includes(k) || Number(d.b[k] ?? 0) !== 0 || Number(d.ytd[k] ?? 0) !== 0);
  return (
    <table className="w-full border-collapse text-[11px]">
      <thead><tr className="border-b border-charcoal/40 bg-stone-100/70">
        <th className="px-1.5 py-1 text-left font-semibold">{title}</th><th className="w-[72px] px-1.5 py-1 text-right font-semibold">Period</th><th className="w-[80px] px-1.5 py-1 text-right font-semibold">To Date</th>
      </tr></thead>
      <tbody>{shown.map(([k, label]) => (
        <tr key={k} className="border-b border-stone-line/60">
          <td className="px-1.5 py-[3px]">{label}</td><td className="px-1.5 py-[3px] text-right tabular-nums">{f(d.b[k])}</td><td className="px-1.5 py-[3px] text-right tabular-nums">{f(d.ytd[k])}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

/**
 * Εκκαθαριστικό στη μορφή που χρησιμοποιούν τα κυπριακά συστήματα μισθοδοσίας:
 * εταιρεία, στοιχεία υπαλλήλου, Earnings / Deductions / Contributions (μήνας και
 * από αρχή έτους), σύνολα και Net Salary. Φιλικό για εκτύπωση σε PDF.
 */
export function PayslipDocument({ d }: { d: PayslipData }) {
  const { b, ytd, company: c, employee: e } = d;
  const ded = (x: Record<string, number>) => Number(x.totalDeductions ?? 0) + Number(x.advances ?? 0);
  const info = (rows: [string, string | null | undefined][]) => (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-[11px]">{rows.map(([k, v]) => <Fragment key={k}><dt className="font-semibold">{k}</dt><dd className="tabular-nums">{v || '—'}</dd></Fragment>)}</dl>
  );
  return (
    <div className="mx-auto bg-white p-6 text-charcoal sm:p-8" lang="en" data-no-tr>
      <div className="border border-charcoal/60">
        <div className="grid gap-4 border-b border-charcoal/60 p-3 sm:grid-cols-2">
          <p className="text-[13px] font-semibold uppercase" data-no-tr>{c.name}</p>
          {info([['Address:', c.address.join(', ')], ['Phone:', c.phone], ['S.I. Reg. No:', c.siRegNo], ['Tax Id:', c.taxId]])}
        </div>
        <p className="border-b border-charcoal/60 bg-stone-100 py-1 text-center text-[12px] font-semibold tracking-[0.6em]">PAYSLIP</p>
        <div className="grid gap-4 border-b border-charcoal/60 p-3 sm:grid-cols-3">
          <div><p className="text-[13px] font-semibold" data-no-tr>{e.name}</p><p className="mt-1 whitespace-pre-line text-[11px]" data-no-tr>{e.address}</p>{(e.jobTitle || e.department) && <p className="mt-1 text-[11px] text-charcoal-600" data-no-tr>{[e.jobTitle, e.department].filter(Boolean).join(' · ')}</p>}</div>
          {info([['Employee ID', e.employeeNo], ['Id. Card No', e.idCard], ['Soc. Ins. No', e.siNo], ['Tax Id Code', e.taxId], ['Empl. Date', e.employmentDate ? formatDate(e.employmentDate) : '']])}
          {info([['Basic Salary', f(b.baseGross)], ['Hourly Rate', e.hourlyRate != null ? f(e.hourlyRate) : ''], ['Payment Date', d.paymentDate ? formatDate(d.paymentDate) : ''], ['Payroll Type', 'Monthly'], ['Payroll Month', `${d.period.slice(5, 7)}/${d.period.slice(0, 4)}`], ['Payroll Period', d.periodNo ? `${d.periodNo}/${d.period.slice(0, 4)}` : ''], ['Weekly Hours', e.weeklyHours != null ? String(e.weeklyHours) : ''], ['Currency', d.currency]])}
        </div>
        <div className="grid border-b border-charcoal/60 sm:grid-cols-3 sm:divide-x sm:divide-charcoal/40">
          <Col title="Earnings" lines={EARNING_LINES} d={d} alwaysShow={['baseGross']} />
          <Col title="Deductions" lines={DEDUCTION_LINES} d={d} alwaysShow={['socialInsuranceEmployee', 'paye', 'gesyEmployee']} />
          <Col title="Contributions" lines={CONTRIBUTION_LINES} d={d} alwaysShow={['socialInsuranceEmployer', 'socialCohesion', 'redundancy', 'training', 'gesyEmployer']} />
        </div>
        <p className="border-b border-charcoal/60 bg-stone-100 py-1 text-center text-[11px] font-semibold tracking-[0.6em]">TOTALS</p>
        <div className="grid items-stretch sm:grid-cols-[1fr_1fr_1fr_200px] sm:divide-x sm:divide-charcoal/40">
          {([['Earnings', b.grossPay, ytd.grossPay], ['Deductions', ded(b), ded(ytd)], ['Contributions', b.employerContributions, ytd.employerContributions]] as [string, number, number][]).map(([l, p, t]) => (
            <div key={l} className="grid grid-cols-[1fr_72px_80px] items-center px-1.5 py-1.5 text-[11px] font-semibold"><span>{l}</span><span className="text-right tabular-nums">{f(p)}</span><span className="text-right tabular-nums">{f(t)}</span></div>
          ))}
          <div className="flex flex-col items-center justify-center bg-stone-100 px-3 py-2"><span className="text-[11px] font-semibold">Net Salary</span><span className="text-xl font-bold tabular-nums">{f(b.netPayable)}</span></div>
        </div>
      </div>
      {d.status === 'draft' && <p className="mt-3 text-center text-[12px] font-semibold uppercase tracking-wide text-signal-warning">Draft — not approved</p>}
      <p className="mt-3 text-[10px] text-charcoal-600/70">Cyprus 2026: Social Insurance 8.8% + 8.8% (ceiling €5,742/month), GESY 2.65% / 2.9%, Social Cohesion 2%, Redundancy 1.2%, Industrial Training 0.5%, income tax per the 2026 bands (tax-free €22,000).</p>
    </div>
  );
}
