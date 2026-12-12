import 'server-only';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { mergeRules } from '@/lib/payroll';

/**
 * Ετήσια άδεια κατά τον νόμο: 20 μέρες (πενθήμερο) ή 24 (εξαήμερο), αναλογικά
 * για όσους προσλήφθηκαν μέσα στη χρονιά. Μπαίνει μόνο αν δεν υπάρχει ήδη υπόλοιπο.
 */
export async function ensureStatutoryLeave(profileId: string, workDays: 5 | 6, startDate?: string | null): Promise<void> {
  try {
    const svc = createSupabaseServiceRoleClient() as any;
    const year = new Date().getFullYear();
    const { data: exists } = await svc.from('leave_balances').select('profile_id').eq('profile_id', profileId).eq('leave_type', 'annual').eq('year', year).maybeSingle();
    if (exists) return;
    const { data: org } = await svc.from('org_settings').select('data').eq('id', 'org').maybeSingle();
    const rules = mergeRules(org?.data?.payrollRules);
    const full = workDays === 6 ? rules.leaveDays6 : rules.leaveDays5;
    const start = startDate ? new Date(startDate) : null;
    const share = start && start.getFullYear() === year ? (12 - start.getMonth()) / 12 : 1;
    const days = Math.max(0, Math.ceil(full * share));
    await svc.from('leave_balances').insert({ profile_id: profileId, leave_type: 'annual', year, total_days: days });
  } catch (e) { console.error('ensureStatutoryLeave', e); }
}
