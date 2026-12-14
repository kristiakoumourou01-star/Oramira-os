/** Δεδομένα εκκαθαριστικού (οθόνη + PDF). Client-safe. */
export interface PayslipData {
  id: string; period: string; periodNo: number | null; paymentDate: string | null; status: string; currency: string;
  company: { name: string; address: string[]; phone: string; fax: string; siRegNo: string; taxId: string; color: string };
  employee: {
    name: string; jobTitle: string; department: string; employmentDate: string | null;
    employeeNo: string; idCard: string; siNo: string; taxId: string; address: string;
    weeklyHours: number | null; hourlyRate: number | null;
    location: string; region: string; localLos: string; employeeType: string;
  };
  /** Ποσά του μήνα (PayrollBreakdown). */
  b: Record<string, number>;
  /** Σύνολα από την αρχή του έτους μέχρι και αυτόν τον μήνα (εγκεκριμένα). */
  ytd: Record<string, number>;
  /** Ώρες / μέρες του μήνα και από αρχή έτους. */
  tx: Record<string, number>; txYtd: Record<string, number>;
  /** Αναλογία βασικού (πρόσληψη / αποχώρηση / αλλαγή μισθού μέσα στον μήνα). */
  proration?: SlipProration | null;
}
export interface SlipProration { worked: number; total: number; parts: { from: string; to: string; gross: number; days: number }[] }
/** Σημείωση εκκαθαριστικού (στα αγγλικά, όπως όλο το έντυπο): «Pro-rata basic: 12/22 working days». */
export function prorationNotes(p: SlipProration | null | undefined, fmt: (n: number) => string): string[] {
  if (!p) return [];
  const out = [`Pro-rata basic: ${p.worked}/${p.total} working days`];
  if (p.parts.length > 1) out.push(p.parts.map((x) => `${fmt(x.gross)} x ${x.days}/${p.total}`).join(' + '));
  return out;
}
export const PAYSLIP_STATUS: Record<string, string> = { draft: 'Πρόχειρο', approved: 'Εγκρίθηκε', paid: 'Πληρώθηκε' };
