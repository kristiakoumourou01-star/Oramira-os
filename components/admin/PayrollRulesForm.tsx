'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Plus, Trash2, RotateCcw, Scale } from 'lucide-react';
import { savePayrollRules } from '@/app/actions/payroll';
import { DEFAULT_PAYROLL_RULES, type PayrollRules } from '@/lib/payroll';

const lbl = 'mb-1 block text-[12px] font-semibold uppercase tracking-wide text-charcoal-600';

/**
 * Ρυθμίσεις → Μισθοδοσία & νομοθεσία: ποσοστά Κοινωνικών Ασφαλίσεων, ΓεΣΥ,
 * ταμείων, κλίμακα φόρου, φορολογικές εκπτώσεις, κατώτατος μισθός, άδειες,
 * ώρες και υπερωρίες. Όταν αλλάξει ο νόμος, αλλάζουν εδώ — χωρίς κώδικα.
 */
export function PayrollRulesForm({ initial, canEdit }: { initial: PayrollRules; canEdit: boolean }) {
  const router = useRouter();
  const [r, setR] = useState<PayrollRules>(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (p: Partial<PayrollRules>) => setR((x) => ({ ...x, ...p }));
  const num = (k: keyof PayrollRules, label: string, suffix = '', step = '0.01') => (
    <label className="block"><span className={lbl}>{label}</span>
      <span className="relative block"><input type="number" step={step} disabled={!canEdit} className="input pr-10 tabular-nums" value={String(r[k] ?? '')} onChange={(e) => set({ [k]: e.target.value === '' ? 0 : Number(e.target.value) } as any)} />{suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-charcoal-600">{suffix}</span>}</span>
    </label>
  );
  const save = () => start(async () => { const x = await savePayrollRules(r); setMsg(x.ok ? { ok: true, text: 'Οι κανόνες αποθηκεύτηκαν — ισχύουν από την επόμενη μισθοδοσία / επανυπολογισμό.' } : { ok: false, text: x.error }); router.refresh(); });
  const block = 'space-y-3 rounded-2xl border border-stone-line bg-white p-5';
  const h = 'flex items-center gap-2 font-semibold text-charcoal';

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-forest/25 bg-forest/[0.05] p-4 text-sm text-charcoal">
        <p className="flex items-center gap-2 font-semibold"><Scale size={16} className="text-forest" /> Κανόνες μισθοδοσίας — Κύπρος {r.year}</p>
        <p className="mt-1 text-charcoal-600">Χρησιμοποιούνται σε κάθε εκκαθαριστικό. Οι προεπιλογές είναι η νομοθεσία του 2026 (φορολογική μεταρρύθμιση 1/1/2026, κατώτατος μισθός 1/1/2026). Αν αλλάξει κάτι από τον νόμο, το αλλάζετε εδώ.</p>
      </div>

      <section className={block}>
        <p className={h}>Κοινωνικές Ασφαλίσεις, ΓεΣΥ και ταμεία</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {num('siEmployee', 'ΚΑ υπαλλήλου', '%')}{num('siEmployer', 'ΚΑ εργοδότη', '%')}{num('siMonthlyCap', 'Ανώτατο ασφαλιστέο / μήνα', '€', '1')}
          {num('gesyEmployee', 'ΓεΣΥ υπαλλήλου', '%')}{num('gesyEmployer', 'ΓεΣΥ εργοδότη', '%')}{num('gesyAnnualCap', 'Ανώτατο ΓεΣΥ / έτος', '€', '1')}
          {num('cohesion', 'Ταμείο Κοινωνικής Συνοχής', '%')}{num('redundancy', 'Ταμείο Πλεονάζοντος Προσωπικού', '%')}{num('training', 'Ταμείο Ανάπτυξης (ΑνΑΔ)', '%')}
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <label className="flex items-center gap-2 rounded-xl border border-stone-line px-3 py-2.5 text-sm sm:col-span-2"><input type="checkbox" disabled={!canEdit} checked={r.holidayFundExempt} onChange={(e) => set({ holidayFundExempt: e.target.checked })} /> <span>Η εταιρεία έχει <b>εξαίρεση</b> από το Κεντρικό Ταμείο Αδειών (πληρώνει η ίδια τις άδειες)</span></label>
          {!r.holidayFundExempt && num('holidayFund', 'Ταμείο Αδειών (εργοδότης)', '%')}
        </div>
      </section>

      <section className={block}>
        <p className={h}>Επιδόματα σε μετρητά</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-start gap-2 rounded-xl border border-stone-line px-3 py-2.5 text-sm"><input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={r.phoneTaxable} onChange={(e) => set({ phoneTaxable: e.target.checked })} /> <span>Το επίδομα τηλεφώνου φορολογείται</span></label>
          <label className="flex items-start gap-2 rounded-xl border border-stone-line px-3 py-2.5 text-sm"><input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={r.utilitiesTaxable} onChange={(e) => set({ utilitiesTaxable: e.target.checked })} /> <span>Οι κοινωφελείς λογαριασμοί (utilities) φορολογούνται</span></label>
        </div>
        <p className="text-[12px] text-charcoal-600">Όταν είναι επιλεγμένο, το ποσό έχει φόρο εισοδήματος και ΓεΣΥ, όχι Κοινωνικές Ασφαλίσεις. Ρωτήστε τον λογιστή σας αν το επίδομα καλύπτει πραγματικά επαγγελματικά έξοδα (τότε ξετικάρετε).</p>
      </section>

      <section className={block}>
        <p className={h}>Φόρος εισοδήματος (ετήσια κλίμακα)</p>
        <div className="overflow-x-auto"><table className="o-table">
          <thead><tr><th>Μέχρι (€ / έτος)</th><th>Συντελεστής</th><th /></tr></thead>
          <tbody>{r.taxBands.map((b, i) => (
            <tr key={i}>
              <td><input type="number" disabled={!canEdit} className="input h-9 w-40 py-1 tabular-nums" placeholder="χωρίς όριο" value={b.upTo ?? ''} onChange={(e) => set({ taxBands: r.taxBands.map((x, j) => (j === i ? { ...x, upTo: e.target.value === '' ? null : Number(e.target.value) } : x)) })} /></td>
              <td><span className="relative inline-block"><input type="number" step="0.5" disabled={!canEdit} className="input h-9 w-28 py-1 pr-8 tabular-nums" value={b.rate} onChange={(e) => set({ taxBands: r.taxBands.map((x, j) => (j === i ? { ...x, rate: Number(e.target.value) } : x)) })} /><span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-charcoal-600">%</span></span></td>
              <td className="text-right">{canEdit && r.taxBands.length > 1 && <button type="button" onClick={() => set({ taxBands: r.taxBands.filter((_, j) => j !== i) })} aria-label="Διαγραφή" className="flex h-8 w-8 items-center justify-center rounded-full text-charcoal-600 hover:bg-rose-50 hover:text-signal-danger"><Trash2 size={14} /></button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {canEdit && <button type="button" className="btn-ghost text-[13px]" onClick={() => set({ taxBands: [...r.taxBands, { upTo: null, rate: 0 }] })}><Plus size={14} /> Κλιμάκιο</button>}
        <div className="grid gap-3 sm:grid-cols-3">
          {num('reliefCapFraction', 'Όριο εκπτώσεων ΚΑ / Ταμείων', '% εισοδ.')}
          <label className="block"><span className={lbl}>Έκπτωση 1ου παιδιού (ανά γονέα)</span><input type="number" disabled={!canEdit} className="input tabular-nums" value={r.childDeductions[0]} onChange={(e) => set({ childDeductions: [Number(e.target.value), r.childDeductions[1], r.childDeductions[2]] })} /></label>
          <label className="block"><span className={lbl}>2ου παιδιού</span><input type="number" disabled={!canEdit} className="input tabular-nums" value={r.childDeductions[1]} onChange={(e) => set({ childDeductions: [r.childDeductions[0], Number(e.target.value), r.childDeductions[2]] })} /></label>
          <label className="block"><span className={lbl}>3ου και επόμενων</span><input type="number" disabled={!canEdit} className="input tabular-nums" value={r.childDeductions[2]} onChange={(e) => set({ childDeductions: [r.childDeductions[0], r.childDeductions[1], Number(e.target.value)] })} /></label>
          {num('housingCap', 'Ενοίκιο / τόκοι 1ης κατοικίας (όριο)', '€', '1')}{num('greenCap', 'Πράσινες αναβαθμίσεις / EV (όριο)', '€', '1')}
        </div>
      </section>

      <section className={block}>
        <p className={h}>Κατώτατος μισθός, ώρες και άδειες</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {num('minWageStart', 'Κατώτατος μισθός (πρόσληψη)', '€', '1')}{num('minWageAfter6', 'Κατώτατος μετά από 6 μήνες', '€', '1')}{num('weeklyHours', 'Ώρες εβδομάδας (τυπικό)', 'ώρες', '0.5')}
          {num('overtimeMultiplier', 'Συντελεστής υπερωριών', '×', '0.05')}{num('leaveDays5', 'Ετήσια άδεια — πενθήμερο', 'μέρες', '1')}{num('leaveDays6', 'Ετήσια άδεια — εξαήμερο', 'μέρες', '1')}
          {num('payDay', 'Μέρα πληρωμής (0 = τελευταία)', '', '1')}{num('thirteenthMonth', 'Μήνας 13ου μισθού', '', '1')}{num('year', 'Έτος κανόνων', '', '1')}
        </div>
        <p className="text-[12px] text-charcoal-600">Ασθένεια: οι 3 πρώτες μέρες βαραίνουν τον εργοδότη· από την 4η πληρώνει το Ταμείο Κοινωνικών Ασφαλίσεων. Μέγιστο 48 ώρες την εβδομάδα με υπερωρίες.</p>
      </section>

      {msg && <p className={`text-sm ${msg.ok ? 'text-forest' : 'text-signal-danger'}`}>{msg.text}</p>}
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={pending} onClick={save}><Check size={15} /> {pending ? 'Αποθήκευση…' : 'Αποθήκευση κανόνων'}</button>
          <button type="button" className="btn-ghost" onClick={() => setR(DEFAULT_PAYROLL_RULES)}><RotateCcw size={14} /> Προεπιλογές 2026</button>
        </div>
      )}
    </div>
  );
}
