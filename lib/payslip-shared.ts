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
}
export const PAYSLIP_STATUS: Record<string, string> = { draft: 'Πρόχειρο', approved: 'Εγκρίθηκε', paid: 'Πληρώθηκε' };
