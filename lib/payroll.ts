/**
 * Oramira OS — Cyprus payroll engine (pure, deterministic, server + client safe).
 *
 * Computes the full gross→net→employer-cost breakdown from a monthly gross, and
 * grosses up a net-agreed salary. Rates below are Cyprus 2026 values (tax reform 1/1/2026,
 * SI ceiling €5,742/month)
 * and are centralised here — verify against current legislation before payroll
 * is used for real disbursement. Currency: EUR, monthly basis.
 */

export const PAYROLL_RATES = {
  socialInsurance: { employee: 0.088, employer: 0.088, monthlyCap: 5742 }, // insurable-earnings cap
  gesy: { employee: 0.0265, employer: 0.029 }, // National Health (high cap, treated uncapped monthly)
  employerOther: { socialCohesion: 0.02, redundancy: 0.012, training: 0.005 },
  // Annual income tax (PAYE) bands
  taxBands: [
    { upTo: 22000, rate: 0 },
    { upTo: 32000, rate: 0.2 },
    { upTo: 42000, rate: 0.25 },
    { upTo: 72000, rate: 0.3 },
    { upTo: Infinity, rate: 0.35 },
  ],
};

function annualTax(annualTaxable: number): number {
  let tax = 0;
  let lower = 0;
  for (const band of PAYROLL_RATES.taxBands) {
    if (annualTaxable <= lower) break;
    const taxedInBand = Math.min(annualTaxable, band.upTo) - lower;
    tax += taxedInBand * band.rate;
    lower = band.upTo;
  }
  return tax;
}

function marginalRate(annualTaxable: number): number {
  for (const band of PAYROLL_RATES.taxBands) {
    if (annualTaxable <= band.upTo) return band.rate;
  }
  return PAYROLL_RATES.taxBands[PAYROLL_RATES.taxBands.length - 1].rate;
}

export interface PayrollExtras {
  bonus?: number;
  commission?: number;
  advances?: number;
  otherDeductions?: number;
  /** Ποσό 13ου μισθού που πληρώνεται αυτόν τον μήνα (συνήθως Δεκέμβριο). */
  thirteenthSalary?: number;
  /** Μη ασφαλιστέα επιδόματα (π.χ. τηλέφωνο) — δεν έχουν κοινωνικές ασφαλίσεις / ΓεΣΥ. */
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
  /** Μη ασφαλιστέα μετρητά (κοινωφελείς λογαριασμοί). */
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
}

export interface PayrollBreakdown {
  baseGross: number;
  bonus: number;
  commission: number;
  thirteenthSalary: number;
  allowances: number;
  thirteenthAdjustment: number; otherEarnings: number; basicArrears: number; annualHoliday: number; utilities: number; bikCar: number; fuelAllowance: number;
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
  generalAccident: number; cohesionNoSI: number;
  employerContributions: number;
  employerCost: number;        // grossPay + employer contributions
}

export function computePayroll(baseGross: number, extras: PayrollExtras = {}): PayrollBreakdown {
  const n = (v?: number | null) => (Number.isFinite(v) ? Number(v) : 0);
  const bonus = n(extras.bonus), commission = n(extras.commission), otherDeductions = n(extras.otherDeductions), advances = n(extras.advances);
  const thirteenthSalary = n(extras.thirteenthSalary), allowances = n(extras.allowances);
  const thirteenthAdjustment = n(extras.thirteenthAdjustment), otherEarnings = n(extras.otherEarnings), basicArrears = n(extras.basicArrears), annualHoliday = n(extras.annualHoliday);
  const fuelAllowance = n(extras.fuelAllowance);
  const utilities = n(extras.utilities), bikCar = n(extras.bikCar), loan = n(extras.loan), rent = n(extras.rent), generalAccident = n(extras.generalAccident);
  const variable = bonus + commission + thirteenthSalary + thirteenthAdjustment + otherEarnings + basicArrears + annualHoliday + fuelAllowance;
  const grossPay = baseGross + variable + allowances + utilities + bikCar;
  const insurableRaw = baseGross + variable;
  const gesyBase = insurableRaw + bikCar;
  // Όπως στα κυπριακά συστήματα μισθοδοσίας: ασφαλιστέες αποδοχές σε ακέραια ευρώ,
  // εισφορές ΚΑ στρογγυλεμένες στο λεπτό, ΓεΣΥ / Ταμεία με αποκοπή (όχι στρογγύλεμα).
  const cut = (x: number) => Math.floor(x * 100 + 1e-6) / 100;
  const insurable = Math.min(Math.round(insurableRaw), PAYROLL_RATES.socialInsurance.monthlyCap);
  const socialInsuranceEmployee = Math.round(insurable * PAYROLL_RATES.socialInsurance.employee * 100) / 100;
  const socialInsuranceEmployer = Math.round(insurable * PAYROLL_RATES.socialInsurance.employer * 100) / 100;
  const gesyEmployee = cut(gesyBase * PAYROLL_RATES.gesy.employee);
  const gesyEmployer = cut(gesyBase * PAYROLL_RATES.gesy.employer);
  const providentEmployee = baseGross * n(extras.providentEmployeePct) / 100;
  const providentEmployer = baseGross * n(extras.providentEmployerPct) / 100;
  const medicalEmployee = n(extras.medicalEmployee), medicalEmployer = n(extras.medicalEmployer);

  // PAYE: ετήσιο φορολογητέο = μισθοί έτους − ΚΑ − ΓεΣΥ − Ταμείο Προνοίας (εκπίπτουν),
  // μοιρασμένο σε 12 ή 13 δόσεις· τα έκτακτα φορολογούνται με τον οριακό συντελεστή.
  const periods = extras.hasThirteenth ? 13 : 12;
  const annualGross = baseGross * periods;
  const annualRelief = Math.min(annualGross * (PAYROLL_RATES.socialInsurance.employee + PAYROLL_RATES.gesy.employee) + providentEmployee * 12, annualGross / 5 + annualGross * PAYROLL_RATES.gesy.employee);
  const annualTaxable = Math.max(0, annualGross - annualRelief);
  const payeBase = annualTax(annualTaxable) / periods;
  const computedPaye = payeBase + (bonus + commission + thirteenthAdjustment + otherEarnings + basicArrears + annualHoliday + fuelAllowance + bikCar) * marginalRate(annualTaxable) + (thirteenthSalary > 0 ? payeBase * (thirteenthSalary / Math.max(baseGross, 1)) : 0);
  const paye = extras.taxOverride != null && Number.isFinite(extras.taxOverride) ? Math.max(0, Number(extras.taxOverride)) : computedPaye;

  const socialCohesion = cut(insurableRaw * PAYROLL_RATES.employerOther.socialCohesion);
  const redundancy = cut(Math.min(insurableRaw, PAYROLL_RATES.socialInsurance.monthlyCap) * PAYROLL_RATES.employerOther.redundancy);
  const training = cut(Math.min(insurableRaw, PAYROLL_RATES.socialInsurance.monthlyCap) * PAYROLL_RATES.employerOther.training);
  const thirteenthProvision = extras.hasThirteenth ? baseGross / 12 : 0;

  const statutoryDeductions = socialInsuranceEmployee + gesyEmployee + paye;
  const totalDeductions = statutoryDeductions + providentEmployee + medicalEmployee + otherDeductions + loan + rent;
  const netPayable = grossPay - bikCar - totalDeductions - advances; // το ωφέλημα σε είδος δεν πληρώνεται σε μετρητά
  const employerContributions = socialInsuranceEmployer + gesyEmployer + providentEmployer + medicalEmployer + socialCohesion + redundancy + training + thirteenthProvision + generalAccident;

  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    baseGross: r(baseGross), bonus: r(bonus), commission: r(commission), thirteenthSalary: r(thirteenthSalary), allowances: r(allowances), grossPay: r(grossPay), insurable: r(insurable),
    thirteenthAdjustment: r(thirteenthAdjustment), otherEarnings: r(otherEarnings), basicArrears: r(basicArrears), annualHoliday: r(annualHoliday), utilities: r(utilities), bikCar: r(bikCar), fuelAllowance: r(fuelAllowance),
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
export const EARNING_LINES: SlipLine[] = [['baseGross', 'Basic'], ['thirteenthAdjustment', '13th Adjustm'], ['otherEarnings', 'Other Earn'], ['basicArrears', 'Basic Arr.'], ['thirteenthSalary', '13Th Sal.'], ['annualHoliday', 'Annual Hol'], ['utilities', 'Utilities'], ['bonus', 'Perf.Bonus'], ['commission', 'Commission'], ['fuelAllowance', 'Fuel Allow'], ['bikCar', '+BIK Car'], ['allowances', 'Teleph. Allow']];
export const DEDUCTION_LINES: SlipLine[] = [['socialInsuranceEmployee', 'Social Ins'], ['providentEmployee', 'Prov.F.'], ['paye', 'Tax-1'], ['tax2', 'Tax-2'], ['advances', 'Advances'], ['otherDeductions', 'Other Ded.'], ['medicalEmployee', 'Med.Scheme'], ['loan', 'Prf.Loan'], ['rent', 'Rent'], ['gesyEmployee', 'G.H.S.-SI']];
export const CONTRIBUTION_LINES: SlipLine[] = [['socialInsuranceEmployer', 'Social Ins'], ['providentEmployer', 'Prov.F.'], ['socialCohesion', 'Soc. fund'], ['redundancy', 'Redundancy'], ['training', 'Ind.Train.'], ['medicalEmployer', 'Med.Scheme'], ['generalAccident', 'Gen.Acc.'], ['thirteenthProvision', '13th Prov.'], ['gesyEmployer', 'G.H.S.-SI'], ['cohesionNoSI', 'Coh.No SI']];
/** Γραμμές «Transactions» (ώρες / μέρες) — αποθηκεύονται στο breakdown.tx. */
export const TRANSACTION_LINES: SlipLine[] = [['justHrs', 'Just.Hrs'], ['unjustHrs', 'Unjust.Hrs'], ['workHours', 'Work Hours'], ['jAbsDays', 'J.Abs.Days'], ['unjusDays', 'Unjus.Days'], ['workDays', 'Work Days'], ['ovtHrs', 'Ovt Hrs1:1'], ['anHolHrs', 'An.Hol.Hrs']];
/** Γραμμές που εμφανίζονται μόνο όταν έχουν ποσό (δεν υπάρχουν στο τυπικό εκκαθαριστικό). */
export const OPTIONAL_LINES = ['commission', 'fuelAllowance'];

/** Τυπικές ώρες εργασίας την εβδομάδα (Κύπρος). */
export const STANDARD_WEEKLY_HOURS = 40;
/** Ωρομίσθιο: μηνιαίος μισθός × 12 / 52 / ώρες εβδομάδας. */
export const hourlyRate = (monthly: number, weekly = STANDARD_WEEKLY_HOURS) => (monthly > 0 && weekly > 0 ? Math.round((monthly * 12 / 52 / weekly) * 100) / 100 : 0);
/** Εργάσιμες μέρες ενός μήνα (πενθήμερο: Δευ–Παρ, εξαήμερο: Δευ–Σαβ). */
export function workingDays(period: string, days: 5 | 6 = 5): number {
  const [y, m] = period.split('-').map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); let c = 0;
  for (let d = 1; d <= last; d++) { const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); if (w !== 0 && (days === 6 || w !== 6)) c++; }
  return c;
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
  /** Εκτός μισθοδοσίας (π.χ. ο ιδιοκτήτης). */
  excluded?: boolean;
}

/** Gross up a net-agreed monthly salary (binary search over the take-home of the basic). */
export function grossFromNet(targetNet: number, extras: PayrollExtras = {}): number {
  if (targetNet <= 0) return 0;
  const base = { ...extras, bonus: 0, commission: 0, advances: 0, otherDeductions: 0, allowances: 0, thirteenthSalary: 0 };
  let lo = targetNet;
  let hi = targetNet * 2.2;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (computePayroll(mid, base).netPayable > targetNet) hi = mid;
    else lo = mid;
  }
  return Math.round(((lo + hi) / 2) * 100) / 100;
}

/** Resolve the monthly gross given an agreed salary that may be net or gross. */
export function resolveGross(agreedSalary: number, basis: 'net' | 'gross', extras: PayrollExtras = {}): number {
  return basis === 'net' ? grossFromNet(agreedSalary, extras) : agreedSalary;
}

/** Παροχές της καρτέλας υπαλλήλου όπως προκύπτουν από τα στοιχεία μισθοδοσίας. */
export function benefitsFrom(d: EmployeePayroll): Record<string, boolean> {
  return { company_car: !!d.companyCar, fuel_allowance: Number(d.fuelAllowance) > 0, phone_allowance: Number(d.allowances) > 0, health_insurance: Number(d.medicalEmployee) > 0 || Number(d.medicalEmployer) > 0, bonus_eligible: !!d.bonusEligible, provident_fund: Number(d.providentEmployeePct) > 0 || Number(d.providentEmployerPct) > 0, thirteenth_salary: !!d.hasThirteenth };
}
