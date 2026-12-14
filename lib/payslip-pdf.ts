import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { EARNING_LINES, DEDUCTION_LINES, CONTRIBUTION_LINES, TRANSACTION_LINES, OPTIONAL_LINES, type SlipLine } from '@/lib/payroll';
import { prorationNotes, type PayslipData } from '@/lib/payslip-shared';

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
  const ink = rgb(0.1, 0.1, 0.1), line = rgb(0.3, 0.3, 0.3);
  const hex = /^#?([0-9a-f]{6})$/i.exec(d.company.color ?? '')?.[1] ?? '1F3A30';
  const cr = parseInt(hex.slice(0, 2), 16) / 255, cg = parseInt(hex.slice(2, 4), 16) / 255, cb = parseInt(hex.slice(4, 6), 16) / 255;
  const tint = (a: number) => rgb(1 - (1 - cr) * a, 1 - (1 - cg) * a, 1 - (1 - cb) * a);
  const band = tint(0.22), head = tint(0.16), netBg = tint(0.3);
  const W = 842, M = 28, R = W - M;
  const t = (p: PDFPage, s: string, x: number, y: number, f: PDFFont = font, size = 8.5) => p.drawText(latin(s), { x, y, size, font: f, color: ink });
  const tr = (s: string, xRight: number, y: number, f: PDFFont = font, size = 8.5) => { const v = latin(s); page.drawText(v, { x: xRight - f.widthOfTextAtSize(v, size), y, size, font: f, color: ink }); };
  const hl = (y: number, x1 = M, x2 = R, th = 0.8) => page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: th, color: line });
  const vl = (x: number, y1: number, y2: number) => page.drawLine({ start: { x, y: y1 }, end: { x, y: y2 }, thickness: 0.6, color: line });
  const { b, ytd, company: c, employee: e } = d;

  const top = 565;
  const bottomBox = 40;
  page.drawRectangle({ x: M, y: bottomBox, width: R - M, height: top - bottomBox, borderColor: line, borderWidth: 1.2 });
  const kv = (rows: [string, string][], x: number, y: number, gap = 70, step = 11) => { rows.forEach(([k, v], i) => { t(page, k, x, y - i * step, bold); t(page, v || '', x + gap, y - i * step, bold); }); };
  // Εταιρεία
  t(page, c.name.toUpperCase(), M + 8, top - 16, bold, 9.5);
  t(page, 'Address:', 440, top - 16, bold); c.address.forEach((a, i) => t(page, a, 510, top - 16 - i * 11, bold));
  const ay = top - 16 - Math.max(c.address.length, 1) * 11 - 6;
  kv([['Phone:', c.phone], ['Fax:', c.fax]], 440, ay);
  kv([['S.I.Reg.No:', c.siRegNo], ...(c.taxId ? [['Tax Id:', c.taxId] as [string, string]] : [])], 440, ay - 30);
  let y = top - 92; hl(y);
  page.drawRectangle({ x: M, y: y - 13, width: R - M, height: 13, color: band }); t(page, 'P  A  Y  S  L  I  P', W / 2 - 42, y - 10, bold, 8.5); y -= 13; hl(y);
  // Υπάλληλος
  t(page, e.name, M + 40, y - 16, bold, 9.5);
  e.address.split('\n').slice(0, 3).forEach((l, i) => t(page, l, M + 40, y - 34 - i * 11, bold));
  kv([['Employee ID', e.employeeNo], ['Id. Card No', e.idCard], ['Soc. Ins. No', e.siNo], ['Tax Id Code', e.taxId], ['Empl. Date', dmy(e.employmentDate)]], 330, y - 16, 75);
  kv([['Basic Salary', money(b.baseGross)], ['Hourly Rate', e.hourlyRate != null ? money(e.hourlyRate) : ''], ['Payment Date', dmy(d.paymentDate)], ['Payroll Type', 'Monthly'], ['Payroll Month', `${d.period.slice(5, 7)}/${d.period.slice(0, 4)}`], ['Payroll Period', d.periodNo ? `${d.periodNo}/${d.period.slice(0, 4)}` : ''], ['Weekly Hours', e.weeklyHours != null ? money(e.weeklyHours) : '']], 590, y - 16, 80);
  y -= 96; hl(y);
  kv([['Location', e.location], ['Department', e.department || e.jobTitle], ['Region', e.region], ['Local Los', e.localLos]], M + 6, y - 13, 70);
  kv([['Employee Type', e.employeeType]], 330, y - 24, 80);
  kv([['Currency', d.currency]], 330, y - 42, 80);
  y -= 56; hl(y);
  // Τέσσερις στήλες
  const widths = [0.255, 0.255, 0.255, 0.235].map((x) => x * (R - M));
  const xs = [M, M + widths[0], M + widths[0] + widths[1], M + widths[0] + widths[1] + widths[2]];
  const col = (title: string, lines: SlipLine[], i: number, now: Record<string, number>, ytdv: Record<string, number>) => {
    const x = xs[i], cw = widths[i];
    const rows = lines.filter(([k]) => !OPTIONAL_LINES.includes(k) || Number(now[k] ?? 0) !== 0 || Number(ytdv[k] ?? 0) !== 0);
    page.drawRectangle({ x, y: y - 14, width: cw, height: 14, color: head });
    t(page, title, x + 3, y - 10, bold, 7.5); tr('Period', x + cw - 62, y - 10, bold, 7.5); tr('To Date', x + cw - 4, y - 10, bold, 7.5);
    vl(x + cw - 112, y, 92); vl(x + cw - 59, y, 92);
    rows.forEach(([k, label], j) => { const yy = y - 24 - j * 11; t(page, label, x + 3, yy, bold, 7.5); tr(money(now[k]), x + cw - 62, yy, bold, 7.5); tr(money(ytdv[k]), x + cw - 4, yy, bold, 7.5); });
  };
  col('Earnings', EARNING_LINES, 0, b, ytd);
  col('Deductions', DEDUCTION_LINES, 1, b, ytd);
  col('Contributions', CONTRIBUTION_LINES, 2, b, ytd);
  col('Transactions', TRANSACTION_LINES, 3, d.tx, d.txYtd);
  hl(y - 14, M, R, 0.5);
  const bottom = 92;
  [1, 2, 3].forEach((i) => vl(xs[i], y, bottom));
  y = bottom; hl(y);
  page.drawRectangle({ x: M, y: y - 13, width: xs[3] - M, height: 13, color: band }); t(page, 'T  O  T  A  L  S', (M + xs[3]) / 2 - 35, y - 10, bold, 8.5);
  page.drawRectangle({ x: xs[3], y: y - 13, width: R - xs[3], height: 13, color: band }); t(page, 'Net Salary', xs[3] + widths[3] / 2 - 22, y - 10, bold, 8.5);
  y -= 13; hl(y);
  const ded = (x: Record<string, number>) => Number(x.totalDeductions ?? 0) + Number(x.advances ?? 0);
  ([['Earnings', b.grossPay, ytd.grossPay], ['Deductions', ded(b), ded(ytd)], ['Contributions', b.employerContributions, ytd.employerContributions]] as [string, number, number][]).forEach(([l, p, sm], i) => {
    const x = xs[i], cw = widths[i]; t(page, l, x + 3, y - 22, bold, 8); tr(money(p), x + cw - 62, y - 22, bold, 8); tr(money(sm), x + cw - 4, y - 22, bold, 8); vl(xs[i + 1], y, bottomBox); vl(x + cw - 112, y, bottomBox); vl(x + cw - 59, y, bottomBox);
  });
  page.drawRectangle({ x: xs[3], y: bottomBox, width: R - xs[3], height: y - bottomBox, color: netBg });
  const net = money(b.netPayable); page.drawText(net, { x: xs[3] + widths[3] / 2 - bold.widthOfTextAtSize(net, 13) / 2, y: y - 30, size: 13, font: bold, color: ink });
  if (d.status === 'draft') t(page, 'DRAFT - NOT APPROVED', M, 26, bold, 8);
  // Αναλογία βασικού κάτω από το πλαίσιο (δεν αλλάζει η διάταξη).
  prorationNotes(d.proration, money).forEach((n, i) => t(page, n, M + 160, 26 - i * 10, bold, 7.5));
  return pdf.save();
}
