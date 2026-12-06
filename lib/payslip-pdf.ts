import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { EARNING_LINES, DEDUCTION_LINES, CONTRIBUTION_LINES, type SlipLine } from '@/lib/payroll';
import type { PayslipData } from '@/lib/payslip-shared';

/**
 * Εκκαθαριστικό σε PDF (pdf-lib, A4 οριζόντιο), ίδια διάταξη με την οθόνη:
 * εταιρεία, στοιχεία υπαλλήλου, Earnings / Deductions / Contributions με
 * Period και To Date, σύνολα και Net Salary.
 */
const money = (n: number | undefined) => new Intl.NumberFormat('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n ?? 0));
const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
// Οι βασικές γραμματοσειρές PDF δεν έχουν ελληνικά: μεταγραφή για ονόματα/διευθύνσεις.
const GR: Record<string, string> = { α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o', ά: 'a', έ: 'e', ή: 'i', ί: 'i', ό: 'o', ύ: 'y', ώ: 'o', ϊ: 'i', ϋ: 'y', ΐ: 'i', ΰ: 'y' };
export function latin(s: string): string {
  const pre = (s ?? '').replace(/ΟΥ/g, 'OU').replace(/Ου/g, 'Ou').replace(/ου/g, 'ou').replace(/ού/g, 'ou').replace(/ΟΎ/g, 'OU');
  return Array.from(pre).map((ch) => {
    const lo = ch.toLowerCase(); const t = GR[lo];
    if (t === undefined) return /[\x20-\x7E -ÿ]/.test(ch) ? ch : '';
    return ch === lo ? t : t.charAt(0).toUpperCase() + t.slice(1);
  }).join('');
}

export async function renderPayslipPdf(d: PayslipData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([842, 595]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.12, 0.12), line = rgb(0.35, 0.35, 0.35), band = rgb(0.9, 0.9, 0.9);
  const W = 842, M = 28, R = W - M;
  const t = (p: PDFPage, s: string, x: number, y: number, f: PDFFont = font, size = 8.5) => p.drawText(latin(s), { x, y, size, font: f, color: ink });
  const tr = (s: string, xRight: number, y: number, f: PDFFont = font, size = 8.5) => { const v = latin(s); page.drawText(v, { x: xRight - f.widthOfTextAtSize(v, size), y, size, font: f, color: ink }); };
  const hl = (y: number, x1 = M, x2 = R, th = 0.8) => page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: th, color: line });
  const vl = (x: number, y1: number, y2: number) => page.drawLine({ start: { x, y: y1 }, end: { x, y: y2 }, thickness: 0.6, color: line });
  const { b, ytd, company: c, employee: e } = d;

  const top = 560;
  page.drawRectangle({ x: M, y: 40, width: R - M, height: top - 40, borderColor: line, borderWidth: 1 });
  // Εταιρεία
  t(page, c.name.toUpperCase(), M + 8, top - 18, bold, 10);
  const kv = (rows: [string, string][], x: number, y: number, gap = 70) => { rows.forEach(([k, v], i) => { t(page, k, x, y - i * 12, bold); t(page, v || '-', x + gap, y - i * 12); }); };
  kv([['Address:', c.address.join(', ')], ['Phone:', c.phone], ['S.I.Reg.No:', c.siRegNo], ['Tax Id:', c.taxId]], 440, top - 18);
  let y = top - 70; hl(y);
  page.drawRectangle({ x: M, y: y - 16, width: R - M, height: 16, color: band }); t(page, 'P  A  Y  S  L  I  P', W / 2 - 45, y - 12, bold, 9); y -= 16; hl(y);
  // Υπάλληλος
  t(page, e.name, M + 8, y - 16, bold, 10);
  e.address.split('\n').slice(0, 3).forEach((l, i) => t(page, l, M + 8, y - 32 - i * 11));
  if (e.jobTitle || e.department) t(page, [e.jobTitle, e.department].filter(Boolean).join(' - '), M + 8, y - 70);
  kv([['Employee ID', e.employeeNo], ['Id. Card No', e.idCard], ['Soc. Ins. No', e.siNo], ['Tax Id Code', e.taxId], ['Empl. Date', dmy(e.employmentDate)]], 300, y - 16, 75);
  kv([['Basic Salary', money(b.baseGross)], ['Hourly Rate', e.hourlyRate != null ? money(e.hourlyRate) : ''], ['Payment Date', dmy(d.paymentDate)], ['Payroll Type', 'Monthly'], ['Payroll Month', `${d.period.slice(5, 7)}/${d.period.slice(0, 4)}`], ['Payroll Period', d.periodNo ? `${d.periodNo}/${d.period.slice(0, 4)}` : ''], ['Weekly Hours', e.weeklyHours != null ? String(e.weeklyHours) : ''], ['Currency', d.currency]], 560, y - 16, 80);
  y -= 112; hl(y);
  // Τρεις στήλες
  const colW = (R - M) / 3;
  const col = (title: string, lines: SlipLine[], x: number, always: string[]) => {
    const rows = lines.filter(([k]) => always.includes(k) || Number(b[k] ?? 0) !== 0 || Number(ytd[k] ?? 0) !== 0);
    page.drawRectangle({ x, y: y - 14, width: colW, height: 14, color: band });
    t(page, title, x + 4, y - 10, bold); tr('Period', x + colW - 80, y - 10, bold); tr('To Date', x + colW - 6, y - 10, bold);
    rows.forEach(([k, label], i) => { const yy = y - 26 - i * 12; t(page, label, x + 4, yy); tr(money(b[k]), x + colW - 80, yy); tr(money(ytd[k]), x + colW - 6, yy); });
  };
  col('Earnings', EARNING_LINES, M, ['baseGross']);
  col('Deductions', DEDUCTION_LINES, M + colW, ['socialInsuranceEmployee', 'paye', 'gesyEmployee']);
  col('Contributions', CONTRIBUTION_LINES, M + 2 * colW, ['socialInsuranceEmployer', 'socialCohesion', 'redundancy', 'training', 'gesyEmployer']);
  hl(y - 14, M, R, 0.6);
  const bottom = 130;
  vl(M + colW, y, bottom); vl(M + 2 * colW, y, bottom);
  y = bottom; hl(y);
  page.drawRectangle({ x: M, y: y - 16, width: R - M, height: 16, color: band }); t(page, 'T  O  T  A  L  S', W / 2 - 40, y - 12, bold, 9); y -= 16; hl(y);
  const ded = (x: Record<string, number>) => Number(x.totalDeductions ?? 0) + Number(x.advances ?? 0);
  const totW = (R - M - 170) / 3;
  ([['Earnings', b.grossPay, ytd.grossPay], ['Deductions', ded(b), ded(ytd)], ['Contributions', b.employerContributions, ytd.employerContributions]] as [string, number, number][]).forEach(([l, p, s], i) => {
    const x = M + i * totW; t(page, l, x + 4, y - 22, bold); tr(money(p), x + totW - 80, y - 22, bold); tr(money(s), x + totW - 6, y - 22, bold); if (i) vl(x, y, 40);
  });
  vl(R - 170, y, 40);
  page.drawRectangle({ x: R - 170, y: 40, width: 170, height: y - 40, color: band });
  t(page, 'Net Salary', R - 115, y - 22, bold, 9); tr(money(b.netPayable), R - 50, y - 50, bold, 14);
  if (d.status === 'draft') t(page, 'DRAFT - NOT APPROVED', M + 8, 48, bold, 9);
  t(page, 'Cyprus 2026 rates: SI 8.8% + 8.8% (ceiling EUR 5,742/month), GESY 2.65% / 2.9%, Social Cohesion 2%, Redundancy 1.2%, Ind. Training 0.5%, income tax 2026 bands.', M, 26, font, 6.5);
  return pdf.save();
}
