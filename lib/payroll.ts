import { countLeaveDays } from '@/lib/cy-holidays-shared';

/**
 * Oramira OS — Cyprus payroll engine (pure, deterministic, server + client safe).
 *
 * Computes the full gross→net→employer-cost breakdown from a monthly gross, and
 * grosses up a net-agreed salary. Rates below are Cyprus 2026 values (tax reform 1/1/2026,
 * SI ceiling €5,742/month)
 * and are centralised here — verify against current legislation before payroll
 * is used for real disbursement. Currency: EUR, monthly basis.
 */

/**
 * Κανόνες μισθοδοσίας / νομοθεσίας (Ρυθμίσεις → Μισθοδοσία & νομοθεσία).
 * Αλλάζουν χωρίς κώδικα όταν αλλάξει ο νόμος. Προεπιλογές: Κύπρος 2026.
 */
export interface PayrollRules {
  year: number;
  siEmployee: number; siEmployer: number; siMonthlyCap: number;   // %, %, €/μήνα
  gesyEmployee: number; gesyEmployer: number; gesyAnnualCap: number;
  cohesion: number; redundancy: number; training: number;         // %
  holidayFundExempt: boolean; holidayFund: number;                // Ταμείο Αδειών (8% αν δεν υπάρχει εξαίρεση)
  taxBands: { upTo: number | null; rate: number }[];             // ετήσια κλίμακα (null = χωρίς όριο), rate %
  reliefCapFraction: number;                                      // όριο εκπτώσεων ΚΑ/ΓεΣΥ/Ταμείων (1/5 = 20%)
  childDeductions: [number, number, number];                      // 1ο, 2ο, 3ο+ παιδί (ανά γονέα)
  housingCap: number; greenCap: number;                           // ενοίκιο/τόκοι, πράσινα
  minWageStart: number; minWageAfter6: number;                    // κατώτατος μισθός (40 ώρες)
  leaveDays5: number; leaveDays6: number;                         // ετήσια άδεια
  weeklyHours: number; overtimeMultiplier: number;
  payDay: number;                                                 // 0 = τελευταία μέρα του μήνα
  thirteenthMonth: number;                                        // μήνας πληρωμής 13ου (12 = Δεκέμβριος)
  /** Το επίδομα τηλεφώνου φορολογείται (φόρος + ΓεΣΥ, όχι Κοινωνικές Ασφαλίσεις). */
  phoneTaxable: boolean;
  /** Οι κοινωφελείς λογαριασμοί (utilities) φορολογούνται (φόρος + ΓεΣΥ, όχι Κοινωνικές Ασφαλίσεις). */
  utilitiesTaxable: boolean;
}
export const DEFAULT_PAYROLL_RULES: PayrollRules = {
  year: 2026,
  siEmployee: 8.8, siEmployer: 8.8, siMonthlyCap: 5742,
  gesyEmployee: 2.65, gesyEmployer: 2.9, gesyAnnualCap: 180000,
  cohesion: 2, redundancy: 1.2, training: 0.5,
  holidayFundExempt: false, holidayFund: 8,
  taxBands: [{ upTo: 22000, rate: 0 }, { upTo: 32000, rate: 20 }, { upTo: 42000, rate: 25 }, { upTo: 72000, rate: 30 }, { upTo: null, rate: 35 }],
  reliefCapFraction: 20,
  childDeductions: [1000, 1250, 1500], housingCap: 2000, greenCap: 1000,
  minWageStart: 979, minWageAfter6: 1088,
  leaveDays5: 20, leaveDays6: 24,
  weeklyHours: 40, overtimeMultiplier: 1.5,
  payDay: 0, thirteenthMonth: 12,
  phoneTaxable: true, utilitiesTaxable: true,
};
/** Συμπλήρωση / καθάρισμα κανόνων από τις ρυθμίσεις. */
export function mergeRules(x: unknown): PayrollRules {
  const d = DEFAULT_PAYROLL_RULES; const o = (x && typeof x === 'object' ? x : {}) as Record<string, any>;
  const num = (v: unknown, def: number) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : def);
  const bands = Array.isArray(o.taxBands) && o.taxBands.length ? o.taxBands.map((b: any) => ({ upTo: b?.upTo === null || b?.upTo === '' || b?.upTo === undefined ? null : num(b.upTo, 0), rate: num(b?.rate, 0) })) : d.taxBands;
  const cd = Array.isArray(o.childDeductions) ? o.childDeductions : d.childDeductions;
  return {
    year: num(o.year, d.year), siEmployee: num(o.siEmployee, d.siEmployee), siEmployer: num(o.siEmployer, d.siEmployer), siMonthlyCap: num(o.siMonthlyCap, d.siMonthlyCap),
    gesyEmployee: num(o.gesyEmployee, d.gesyEmployee), gesyEmployer: num(o.gesyEmployer, d.gesyEmployer), gesyAnnualCap: num(o.gesyAnnualCap, d.gesyAnnualCap),
    cohesion: num(o.cohesion, d.cohesion), redundancy: num(o.redundancy, d.redundancy), training: num(o.training, d.training),
    holidayFundExempt: typeof o.holidayFundExempt === 'boolean' ? o.holidayFundExempt : d.holidayFundExempt, holidayFund: num(o.holidayFund, d.holidayFund),
    taxBands: bands, reliefCapFraction: num(o.reliefCapFraction, d.reliefCapFraction),
    childDeductions: [num(cd[0], d.childDeductions[0]), num(cd[1], d.childDeductions[1]), num(cd[2], d.childDeductions[2])],
    housingCap: num(o.housingCap, d.housingCap), greenCap: num(o.greenCap, d.greenCap),
    minWageStart: num(o.minWageStart, d.minWageStart), minWageAfter6: num(o.minWageAfter6, d.minWageAfter6),
    leaveDays5: num(o.leaveDays5, d.leaveDays5), leaveDays6: num(o.leaveDays6, d.leaveDays6),
    weeklyHours: num(o.weeklyHours, d.weeklyHours), overtimeMultiplier: num(o.overtimeMultiplier, d.overtimeMultiplier),
    payDay: num(o.payDay, d.payDay), thirteenthMonth: num(o.thirteenthMonth, d.thirteenthMonth),
    phoneTaxable: typeof o.phoneTaxable === 'boolean' ? o.phoneTaxable : d.phoneTaxable,
    utilitiesTaxable: typeof o.utilitiesTaxable === 'boolean' ? o.utilitiesTaxable : d.utilitiesTaxable,
  };
}

function annualTax(annualTaxable: number, rules: PayrollRules): number {
  let tax = 0;
  let lower = 0;
  for (const band of rules.taxBands) {
    const upTo = band.upTo ?? Infinity;
    if (annualTaxable <= lower) break;
    tax += (Math.min(annualTaxable, upTo) - lower) * band.rate / 100;
    lower = upTo;
  }
  return tax;
}

function marginalRate(annualTaxable: number, rules: PayrollRules): number {
  for (const band of rules.taxBands) if (annualTaxable <= (band.upTo ?? Infinity)) return band.rate / 100;
  return (rules.taxBands[rules.taxBands.length - 1]?.rate ?? 0) / 100;
}

/** Ετήσιες φορολογικές εκπτώσεις του υπαλλήλου (νόμος 2026): παιδιά, ενοίκιο/τόκοι, πράσινες, ασφάλιστρα. */
export function annualTaxReliefs(d: { children?: number; childIncomeEligible?: boolean; housingRelief?: number; greenRelief?: number; lifeInsurance?: number }, rules: PayrollRules = DEFAULT_PAYROLL_RULES): number {
  const kids = Math.max(0, Math.floor(Number(d.children ?? 0)));
  let child = 0;
  if (kids && d.childIncomeEligible !== false) for (let i = 1; i <= kids; i++) child += rules.childDeductions[Math.min(i, 3) - 1];
  return child + Math.min(Number(d.housingRelief ?? 0), rules.housingCap) + Math.min(Number(d.greenRelief ?? 0), rules.greenCap) + Math.max(0, Number(d.lifeInsurance ?? 0));
}

export interface PayrollExtras {
  bonus?: number;
  commission?: number;
  advances?: number;
  otherDeductions?: number;
  /** Ποσό 13ου μισθού που πληρώνεται αυτόν τον μήνα (συνήθως Δεκέμβριο). */
  thirteenthSalary?: number;
  /** Επίδομα τηλεφώνου: χωρίς Κοινωνικές Ασφαλίσεις· φόρος + ΓεΣΥ αν το ορίζουν οι κανόνες (phoneTaxable). */
  allowances?: number;
  /** Ταμείο Προνοίας: % του βασικού (υπάλληλος / εργοδότης). */
  providentEmployeePct?: number;
  providentEmployerPct?: number;
  /** Ιατρικό σχέδιο: σταθερό ποσό τον μήνα (υπάλληλος / εργοδότης). */
  medicalEmployee?: number;
  medicalEmployer?: number;
  /** Ο υπάλληλος παίρνει 13ο μισθό: φόρος σε 13 δόσεις και μηνιαία πρόβλεψη 13ου για τον εργοδότη. */
  hasThirteenth?: boolean;
  /** Επιπλέον γραμμές εκκαθαριστικού (όπως στα κυπριακά συστήματα). */
  thirteenthAdjustment?: number; otherEarnings?: number; basicArrears?: number; annualHoliday?: number;
  /** Κοινωφελείς λογαριασμοί: χωρίς Κοινωνικές Ασφαλίσεις· φόρος + ΓεΣΥ αν το ορίζουν οι κανόνες (utilitiesTaxable). */
  utilities?: number;
  /** Επίδομα καυσίμων (μετρητά) — ασφαλιστέο και φορολογητέο. */
  fuelAllowance?: number;
  /** Ωφέλημα σε είδος (αυτοκίνητο): φορολογείται και έχει ΓεΣΥ, όχι ΚΑ· δεν πληρώνεται σε μετρητά. */
  bikCar?: number;
  /** Αποκοπές: δάνειο, ενοίκιο. */
  loan?: number; rent?: number;
  /** Εργοδότης: ασφάλεια ατυχημάτων (σταθερό ποσό). */
  generalAccident?: number;
  /** Χειροκίνητος φόρος (αντικαθιστά τον υπολογισμό). */
  taxOverride?: number | null;
  /** Ετήσιες φορολογικές εκπτώσεις (παιδιά, ενοίκιο, πράσινες, ασφάλιστρα). */
  annualReliefs?: number;
  /** Υπερωρίες: ποσό του μήνα (ώρες × ωρομίσθιο × συντελεστής). */
  overtimePay?: number;
}

export interface PayrollBreakdown {
  baseGross: number;
  bonus: number;
  commission: number;
  thirteenthSalary: number;
  allowances: number;
  thirteenthAdjustment: number; otherEarnings: number; basicArrears: number; annualHoliday: number; utilities: number; bikCar: number; fuelAllowance: number; overtimePay: number;
  grossPay: number;
  insurable: number;
  // employee deductions
  socialInsuranceEmployee: number;
  gesyEmployee: number;
  providentEmployee: number;
  medicalEmployee: number;
  paye: number;
  otherDeductions: number;
  loan: number; rent: number; tax2: number;
  statutoryDeductions: number; // SI + GESY + PAYE
  totalDeductions: number;     // όλες οι αποκοπές (χωρίς προκαταβολές)
  advances: number;
  netPayable: number;
  // employer side
  socialInsuranceEmployer: number;
  gesyEmployer: number;
  providentEmployer: number;
  medicalEmployer: number;
  socialCohesion: number;
  redundancy: number;
  training: number;
  thirteenthProvision: number;
  generalAccident: number; cohesionNoSI: number; holidayFund: number;
  employerContributions: number;
  employerCost: number;        // grossPay + employer contributions
}

export function computePayroll(baseGross: number, extras: PayrollExtras = {}, rules: PayrollRules = DEFAULT_PAYROLL_RULES): PayrollBreakdown {
  const n = (v?: number | null) => (Number.isFinite(v) ? Number(v) : 0);
  const bonus = n(extras.bonus), commission = n(extras.commission), otherDeductions = n(extras.otherDeductions), advances = n(extras.advances);
  const thirteenthSalary = n(extras.thirteenthSalary), allowances = n(extras.allowances);
  const thirteenthAdjustment = n(extras.thirteenthAdjustment), otherEarnings = n(extras.otherEarnings), basicArrears = n(extras.basicArrears), annualHoliday = n(extras.annualHoliday);
  const fuelAllowance = n(extras.fuelAllowance), overtimePay = n(extras.overtimePay);
  const utilities = n(extras.utilities), bikCar = n(extras.bikCar), loan = n(extras.loan), rent = n(extras.rent), generalAccident = n(extras.generalAccident);
  const variable = bonus + commission + thirteenthSalary + thirteenthAdjustment + otherEarnings + basicArrears + annualHoliday + fuelAllowance + overtimePay;
  const grossPay = baseGross + variable + allowances + utilities + bikCar;
  const insurableRaw = baseGross + variable;
  // Τηλέφωνο / κοινωφελείς: ποτέ ΚΑ· φόρος και ΓεΣΥ όταν οι κανόνες τα ορίζουν φορολογητέα.
  const taxableCash = (rules.phoneTaxable ? allowances : 0) + (rules.utilitiesTaxable ? utilities : 0);
  const gesyBase = insurableRaw + bikCar + taxableCash;
  // Όπως στα κυπριακά συστήματα μισθοδοσίας: ασφαλιστέες αποδοχές σε ακέραια ευρώ,
  // εισφορές ΚΑ στρογγυλεμένες στο λεπτό, ΓεΣΥ / Ταμεία με αποκοπή (όχι στρογγύλεμα).
  const cut = (x: number) => Math.floor(x * 100 + 1e-6) / 100;
  const pct = (x: number) => x / 100;
  const insurable = Math.min(Math.round(insurableRaw), rules.siMonthlyCap);
  const socialInsuranceEmployee = Math.round(insurable * pct(rules.siEmployee) * 100) / 100;
  const socialInsuranceEmployer = Math.round(insurable * pct(rules.siEmployer) * 100) / 100;
  const gesyCapped = Math.min(gesyBase, rules.gesyAnnualCap / 12);
  const gesyEmployee = cut(gesyCapped * pct(rules.gesyEmployee));
  const gesyEmployer = cut(gesyCapped * pct(rules.gesyEmployer));
  const providentEmployee = baseGross * n(extras.providentEmployeePct) / 100;
  const providentEmployer = baseGross * n(extras.providentEmployerPct) / 100;
  const medicalEmployee = n(extras.medicalEmployee), medicalEmployer = n(extras.medicalEmployer);

  // PAYE: ετήσιο φορολογητέο = μισθοί έτους − ΚΑ − ΓεΣΥ − Ταμείο Προνοίας (εκπίπτουν),
  // μοιρασμένο σε 12 ή 13 δόσεις· τα έκτακτα φορολογούνται με τον οριακό συντελεστή.
  const periods = extras.hasThirteenth ? 13 : 12;
  const annualGross = baseGross * periods;
  // ΚΑ + Ταμείο Προνοίας + ασφάλιστρα εκπίπτουν μέχρι το 1/5 του εισοδήματος· το ΓεΣΥ εκπίπτει ολόκληρο.
  // Οι εισφορές που εκπίπτουν είναι όσες πραγματικά παρακρατούνται: ΚΑ μέχρι το
  // ανώτατο όριο, ΓεΣΥ μέχρι το ετήσιο όριο (όχι στο σύνολο του μισθού).
  const annualSi = Math.min(baseGross, rules.siMonthlyCap) * periods * pct(rules.siEmployee);
  const annualGesy = Math.min(annualGross, rules.gesyAnnualCap) * pct(rules.gesyEmployee);
  const contribRelief = Math.min(annualSi + providentEmployee * periods, annualGross * pct(rules.reliefCapFraction));
  const annualRelief = contribRelief + annualGesy + n(extras.annualReliefs);
  const annualTaxable = Math.max(0, annualGross - annualRelief);
  const payeBase = annualTax(annualTaxable, rules) / periods;
  const computedPaye = payeBase + (bonus + commission + thirteenthAdjustment + otherEarnings + basicArrears + annualHoliday + fuelAllowance + overtimePay + bikCar + taxableCash) * marginalRate(annualTaxable, rules) + (thirteenthSalary > 0 ? payeBase * (thirteenthSalary / Math.max(baseGross, 1)) : 0);
  const paye = extras.taxOverride != null && Number.isFinite(extras.taxOverride) ? Math.max(0, Number(extras.taxOverride)) : computedPaye;

  const socialCohesion = cut(insurableRaw * pct(rules.cohesion));
  const redundancy = cut(Math.min(insurableRaw, rules.siMonthlyCap) * pct(rules.redundancy));
  const training = cut(Math.min(insurableRaw, rules.siMonthlyCap) * pct(rules.training));
  // Κεντρικό Ταμείο Αδειών: 8% στις ασφαλιστέες αποδοχές, εκτός αν η εταιρεία έχει εξαίρεση.
  const holidayFund = rules.holidayFundExempt ? 0 : cut(Math.min(insurableRaw, rules.siMonthlyCap) * pct(rules.holidayFund));
  // Πρόβλεψη 13ου κάθε μήνα — όχι τον μήνα που πληρώνεται ο ίδιος ο 13ος (αλλιώς μετριέται δύο φορές).
  const thirteenthProvision = extras.hasThirteenth && thirteenthSalary <= 0 ? baseGross / 12 : 0;

  const statutoryDeductions = socialInsuranceEmployee + gesyEmployee + paye;
  const totalDeductions = statutoryDeductions + providentEmployee + medicalEmployee + otherDeductions + loan + rent;
  const netPayable = grossPay - bikCar - totalDeductions - advances; // το ωφέλημα σε είδος δεν πληρώνεται σε μετρητά
  const employerContributions = socialInsuranceEmployer + gesyEmployer + providentEmployer + medicalEmployer + socialCohesion + redundancy + training + thirteenthProvision + generalAccident + holidayFund;

  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    baseGross: r(baseGross), bonus: r(bonus), commission: r(commission), thirteenthSalary: r(thirteenthSalary), allowances: r(allowances), grossPay: r(grossPay), insurable: r(insurable),
    thirteenthAdjustment: r(thirteenthAdjustment), otherEarnings: r(otherEarnings), basicArrears: r(basicArrears), annualHoliday: r(annualHoliday), utilities: r(utilities), bikCar: r(bikCar), fuelAllowance: r(fuelAllowance), overtimePay: r(overtimePay), holidayFund: r(holidayFund),
    loan: r(loan), rent: r(rent), tax2: 0, generalAccident: r(generalAccident), cohesionNoSI: 0,
    socialInsuranceEmployee: r(socialInsuranceEmployee), gesyEmployee: r(gesyEmployee), providentEmployee: r(providentEmployee), medicalEmployee: r(medicalEmployee), paye: r(paye),
    otherDeductions: r(otherDeductions), statutoryDeductions: r(statutoryDeductions), totalDeductions: r(totalDeductions),
    advances: r(advances), netPayable: r(netPayable),
    socialInsuranceEmployer: r(socialInsuranceEmployer), gesyEmployer: r(gesyEmployer), providentEmployer: r(providentEmployer), medicalEmployer: r(medicalEmployer),
    socialCohesion: r(socialCohesion), redundancy: r(redundancy), training: r(training), thirteenthProvision: r(thirteenthProvision),
    employerContributions: r(employerContributions), employerCost: r(grossPay + employerContributions),
  };
}

/** Γραμμές εκκαθαριστικού (ίδιες στην οθόνη και στο PDF). */
export type SlipLine = [key: string, label: string];
export const EARNING_LINES: SlipLine[] = [['baseGross', 'Basic'], ['thirteenthAdjustment', '13th Adjustm'], ['otherEarnings', 'Other Earn'], ['basicArrears', 'Basic Arr.'], ['thirteenthSalary', '13Th Sal.'], ['annualHoliday', 'Annual Hol'], ['utilities', 'Utilities'], ['bonus', 'Perf.Bonus'], ['commission', 'Commission'], ['overtimePay', 'Overtime'], ['fuelAllowance', 'Fuel Allow'], ['bikCar', '+BIK Car'], ['allowances', 'Teleph. Allow']];
export const DEDUCTION_LINES: SlipLine[] = [['socialInsuranceEmployee', 'Social Ins'], ['providentEmployee', 'Prov.F.'], ['paye', 'Tax-1'], ['tax2', 'Tax-2'], ['advances', 'Advances'], ['otherDeductions', 'Other Ded.'], ['medicalEmployee', 'Med.Scheme'], ['loan', 'Prf.Loan'], ['rent', 'Rent'], ['gesyEmployee', 'G.H.S.-SI']];
export const CONTRIBUTION_LINES: SlipLine[] = [['socialInsuranceEmployer', 'Social Ins'], ['providentEmployer', 'Prov.F.'], ['socialCohesion', 'Soc. fund'], ['redundancy', 'Redundancy'], ['training', 'Ind.Train.'], ['medicalEmployer', 'Med.Scheme'], ['generalAccident', 'Gen.Acc.'], ['thirteenthProvision', '13th Prov.'], ['gesyEmployer', 'G.H.S.-SI'], ['holidayFund', 'Holiday Fund'], ['cohesionNoSI', 'Coh.No SI']];
/** Γραμμές «Transactions» (ώρες / μέρες) — αποθηκεύονται στο breakdown.tx. */
export const TRANSACTION_LINES: SlipLine[] = [['justHrs', 'Just.Hrs'], ['unjustHrs', 'Unjust.Hrs'], ['workHours', 'Work Hours'], ['jAbsDays', 'J.Abs.Days'], ['unjusDays', 'Unjus.Days'], ['workDays', 'Work Days'], ['ovtHrs', 'Ovt Hrs1:1'], ['anHolHrs', 'An.Hol.Hrs']];
/** Γραμμές που εμφανίζονται μόνο όταν έχουν ποσό (δεν υπάρχουν στο τυπικό εκκαθαριστικό). */
export const OPTIONAL_LINES = ['commission', 'fuelAllowance', 'overtimePay', 'holidayFund'];

/** Τυπικές ώρες εργασίας την εβδομάδα (Κύπρος). */
export const STANDARD_WEEKLY_HOURS = 40;
/** Συμβατότητα: τα βασικά ποσοστά 2026. */
export const PAYROLL_RATES = DEFAULT_PAYROLL_RULES;
/** Ωρομίσθιο: μηνιαίος μισθός × 12 / 52 / ώρες εβδομάδας. */
export const hourlyRate = (monthly: number, weekly = STANDARD_WEEKLY_HOURS) => (monthly > 0 && weekly > 0 ? Math.round((monthly * 12 / 52 / weekly) * 100) / 100 : 0);
/** Εργάσιμες μέρες ενός μήνα (πενθήμερο: Δευ–Παρ, εξαήμερο: Δευ–Σαβ). */
export function workingDays(period: string, days: 5 | 6 = 5): number {
  const [y, m] = period.split('-').map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); let c = 0;
  for (let d = 1; d <= last; d++) { const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); if (w !== 0 && (days === 6 || w !== 6)) c++; }
  return c;
}

/** Εργάσιμες μέρες στο [from, to] (συμπεριλαμβάνονται): χωρίς Κυριακές, Σάββατα (πενθήμερο) και κυπριακές αργίες. */
export function workingDaysBetween(from: string, to: string, days: 5 | 6 = 5): number {
  if (!from || !to || to < from) return 0;
  return countLeaveDays(from, to, { sixDay: days === 6 }).total;
}

/** Ένας μισθός (μικτός, ήδη υπολογισμένος) που ισχύει από μια ημερομηνία. */
export interface SalaryRate { from: string; gross: number }
export interface BasicProration {
  /** Βασικός του μήνα μετά την αναλογία. */
  gross: number;
  /** Εργάσιμες που δούλεψε / σύνολο εργάσιμων του μήνα (χωρίς αργίες). */
  worked: number; total: number;
  /** Υπάρχει αναλογία (πρόσληψη / αποχώρηση / αλλαγή μισθού μέσα στον μήνα). */
  prorated: boolean;
  /** Τμήματα του μήνα με διαφορετικό μισθό (για την εξήγηση στο εκκαθαριστικό). */
  parts: { from: string; to: string; gross: number; days: number }[];
}

/**
 * Βασικός μισθός του μήνα με αναλογία εργάσιμων ημερών: πρώτος / τελευταίος μήνας
 * εργασίας και αλλαγή μισθού μέσα στον μήνα. Βασικός × εργάσιμες που δούλεψε /
 * εργάσιμες του μήνα (πενθήμερο ή εξαήμερο, χωρίς κυπριακές αργίες).
 * `rates`: οι μισθοί με ημερομηνία ισχύος (ο πιο πρόσφατος πριν τον μήνα + όσοι αλλάζουν μέσα του).
 * Επιστρέφει null αν ο υπάλληλος δεν δούλεψε καθόλου μέσα στον μήνα.
 */
export function prorateBasic(period: string, days: 5 | 6, rates: SalaryRate[], employmentStart?: string | null, employmentEnd?: string | null): BasicProration | null {
  const [y, m] = period.split('-').map(Number);
  const mStart = `${period}-01`;
  const mEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const s = employmentStart && /^\d{4}-\d{2}-\d{2}$/.test(employmentStart) ? employmentStart : null;
  const e = employmentEnd && /^\d{4}-\d{2}-\d{2}$/.test(employmentEnd) ? employmentEnd : null;
  if ((s && s > mEnd) || (e && e < mStart)) return null;
  const from = s && s > mStart ? s : mStart;
  const to = e && e < mEnd ? e : mEnd;
  const sorted = [...rates].filter((r) => r.gross > 0).sort((a, b) => a.from.localeCompare(b.from));
  const total = workingDaysBetween(mStart, mEnd, days);
  // Τμήματα: ο μισθός που ισχύει στην αρχή του μήνα, μετά κάθε αλλαγή μέσα στον μήνα.
  const inMonth = sorted.filter((r) => r.from > mStart && r.from <= mEnd);
  const before = sorted.filter((r) => r.from <= mStart).pop() ?? inMonth[0];
  if (!before) return null;
  const marks = [{ from: mStart, gross: before.gross }, ...inMonth.filter((r) => r !== before)];
  const parts: BasicProration['parts'] = [];
  for (let i = 0; i < marks.length; i++) {
    const a = marks[i].from < from ? from : marks[i].from;
    const nextFrom = marks[i + 1]?.from;
    const endOfPart = nextFrom ? new Date(Date.UTC(Number(nextFrom.slice(0, 4)), Number(nextFrom.slice(5, 7)) - 1, Number(nextFrom.slice(8, 10)) - 1)).toISOString().slice(0, 10) : mEnd;
    const b = endOfPart > to ? to : endOfPart;
    if (b < a) continue;
    parts.push({ from: a, to: b, gross: marks[i].gross, days: workingDaysBetween(a, b, days) });
  }
  const worked = parts.reduce((x, p) => x + p.days, 0);
  if (!worked && total > 0) return null; // καμία εργάσιμη μέρα μέσα στον μήνα
  const salaries = new Set(parts.map((p) => p.gross));
  const prorated = worked !== total || salaries.size > 1;
  const gross = !prorated ? parts[0]?.gross ?? before.gross
    : total > 0 ? Math.round(parts.reduce((x, p) => x + p.gross * p.days / total, 0) * 100) / 100 : 0;
  return { gross, worked, total, prorated, parts };
}

/** Ό,τι αλλάζει χειροκίνητα σε ένα εκκαθαριστικό (αποθηκεύεται στο breakdown.inputs). */
export interface SlipInputs {
  thirteenthAdjustment?: number; otherEarnings?: number; basicArrears?: number; thirteenthSalary?: number; annualHoliday?: number; utilities?: number;
  bonus?: number; commission?: number; bikCar?: number; advances?: number; otherDeductions?: number; loan?: number; rent?: number; generalAccident?: number;
  taxOverride?: number | null; basicOverride?: number | null;
  tx?: Record<string, number>;
}
export const SLIP_INPUT_KEYS = ['thirteenthAdjustment', 'otherEarnings', 'basicArrears', 'thirteenthSalary', 'annualHoliday', 'utilities', 'bonus', 'commission', 'bikCar', 'advances', 'otherDeductions', 'loan', 'rent', 'generalAccident'] as const;

/** Στοιχεία μισθοδοσίας υπαλλήλου (profiles.payroll). */
export interface EmployeePayroll {
  employeeNo?: string; idCard?: string; siNo?: string; taxId?: string; address?: string;
  weeklyHours?: number; providentEmployeePct?: number; providentEmployerPct?: number;
  medicalEmployee?: number; medicalEmployer?: number; allowances?: number; hasThirteenth?: boolean; iban?: string;
  location?: string; region?: string; localLos?: string; employeeType?: string; generalAccident?: number;
  /** Πενθήμερο ή εξαήμερο (ώρες: 40 την εβδομάδα). */
  workDays?: 5 | 6;
  /** Επίδομα καυσίμων τον μήνα (€). */
  fuelAllowance?: number;
  /** Εταιρικό αυτοκίνητο και το μηνιαίο ωφέλημα σε είδος (BIK) για τον φόρο / ΓεΣΥ. */
  companyCar?: boolean; carBik?: number;
  /** Δικαιούται bonus. */
  bonusEligible?: boolean;
  /** Φορολογικές εκπτώσεις 2026: παιδιά (ανά γονέα), ενοίκιο/τόκοι, πράσινες, ασφάλιστρα ζωής (€/έτος). */
  children?: number; childIncomeEligible?: boolean; housingRelief?: number; greenRelief?: number; lifeInsurance?: number;
  /** Εκτός μισθοδοσίας (π.χ. ο ιδιοκτήτης). */
  excluded?: boolean;
}

/** Gross up a net-agreed monthly salary (binary search over the take-home of the basic). */
export function grossFromNet(targetNet: number, extras: PayrollExtras = {}, rules: PayrollRules = DEFAULT_PAYROLL_RULES): number {
  if (targetNet <= 0) return 0;
  // Ο συμφωνημένος καθαρός αφορά μόνο τον βασικό: επιδόματα, έκτακτα και εθελοντικές
  // αποκοπές (δάνειο, ενοίκιο…) προστίθενται / αφαιρούνται μετά, όχι μέσα στον υπολογισμό.
  const base: PayrollExtras = {
    hasThirteenth: extras.hasThirteenth, providentEmployeePct: extras.providentEmployeePct, providentEmployerPct: extras.providentEmployerPct,
    annualReliefs: extras.annualReliefs,
  };
  let lo = targetNet;
  let hi = targetNet * 2.2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (computePayroll(mid, base, rules).netPayable > targetNet) hi = mid;
    else lo = mid;
  }
  return Math.round(((lo + hi) / 2) * 100) / 100;
}

/** Resolve the monthly gross given an agreed salary that may be net or gross. */
export function resolveGross(agreedSalary: number, basis: 'net' | 'gross', extras: PayrollExtras = {}, rules: PayrollRules = DEFAULT_PAYROLL_RULES): number {
  return basis === 'net' ? grossFromNet(agreedSalary, extras, rules) : agreedSalary;
}

/** Παροχές της καρτέλας υπαλλήλου όπως προκύπτουν από τα στοιχεία μισθοδοσίας. */
export function benefitsFrom(d: EmployeePayroll): Record<string, boolean> {
  return { company_car: !!d.companyCar, fuel_allowance: Number(d.fuelAllowance) > 0, phone_allowance: Number(d.allowances) > 0, health_insurance: Number(d.medicalEmployee) > 0 || Number(d.medicalEmployer) > 0, bonus_eligible: !!d.bonusEligible, provident_fund: Number(d.providentEmployeePct) > 0 || Number(d.providentEmployerPct) > 0, thirteenth_salary: !!d.hasThirteenth };
}
