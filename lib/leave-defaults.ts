import 'server-only';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { mergeRules } from '@/lib/payroll';
import { proRataLeave } from '@/lib/cy-holidays-shared';
import { nicosiaToday } from '@/lib/nicosia-time-shared';

/** Statutory annual leave for a year: 20 days (5-day week) or 24 (6-day), pro rata for the hire year. */
export async function statutoryLeaveDays(workDays: 5 | 6, startDate: string | null | undefined, year: number): Promise<number> {
  const svc = createSupabaseServiceRoleClient() as any;
  const { data: org } = await svc.from('org_settings').select('data').eq('id', 'org').maybeSingle();
  const rules = mergeRules(org?.data?.payrollRules);
  const full = workDays === 6 ? rules.leaveDays6 : rules.leaveDays5;
  return proRataLeave(full, startDate, year);
}

/**
 * Ετήσια άδεια κατά τον νόμο: 20 μέρες (πενθήμερο) ή 24 (εξαήμερο), αναλογικά
 * για όσους προσλήφθηκαν μέσα στη χρονιά (στρογγυλεμένο στη μισή μέρα· πρόσληψη
 * σε επόμενη χρονιά = 0). Μπαίνει μόνο αν δεν υπάρχει ήδη υπόλοιπο. Επιστρέφει
 * τις μέρες της γραμμής (υπάρχουσας ή νέας), ή null σε σφάλμα.
 */
export async function ensureStatutoryLeave(profileId: string, workDays: 5 | 6, startDate?: string | null, year?: number): Promise<number | null> {
  try {
    const svc = createSupabaseServiceRoleClient() as any;
    const y = year ?? Number(nicosiaToday().slice(0, 4));
    const { data: exists } = await svc.from('leave_balances').select('total_days').eq('profile_id', profileId).eq('leave_type', 'annual').eq('year', y).maybeSingle();
    if (exists) return Number(exists.total_days ?? 0);
    const days = await statutoryLeaveDays(workDays, startDate, y);
    const { error } = await svc.from('leave_balances').insert({ profile_id: profileId, leave_type: 'annual', year: y, total_days: days, used_days: 0 });
    if (error) {
      // Someone else created it meanwhile (unique profile/type/year): use theirs.
      const { data: again } = await svc.from('leave_balances').select('total_days').eq('profile_id', profileId).eq('leave_type', 'annual').eq('year', y).maybeSingle();
      return again ? Number(again.total_days ?? 0) : null;
    }
    return days;
  } catch (e) { console.error('ensureStatutoryLeave', e); return null; }
}
