'use server';

import { createSupabaseServerClient, createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { requireProfile, requirePermission } from '@/lib/auth';
import { notifyUser } from '@/lib/notifications';
import { revalidatePath } from 'next/cache';
import { formatCurrency } from '@/lib/format';
import { countLeaveDays } from '@/lib/cy-holidays-shared';
import { ensureStatutoryLeave } from '@/lib/leave-defaults';
import { adjustEntitlement } from '@/lib/leave';

const LEAVE_TYPES = ['annual', 'sick', 'unpaid', 'maternity', 'paternity', 'other'];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Types without a balance check (no fixed allowance to run out of). */
const NO_BALANCE_CHECK = ['unpaid', 'sick'];
const fmtDays = (n: number) => String(Math.round(n * 10) / 10);

type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** Work week + hire date of an employee (for day counting and statutory leave). */
async function employeeLeaveInfo(db: Db, profileId: string): Promise<{ sixDay: boolean; startDate: string | null; sickDays: number | null }> {
  const { data } = await (db as any).from('profiles').select('work_schedule, employment_start_date, sick_leave_days').eq('id', profileId).maybeSingle();
  return { sixDay: data?.work_schedule === '6_day', startDate: data?.employment_start_date ?? null, sickDays: data?.sick_leave_days != null ? Number(data.sick_leave_days) : null };
}

/** The leave days of a request split by year (a request over New Year draws from two balances). */
function daysByYear(req: { start_date: string; end_date: string; days: number | null }, sixDay: boolean): Record<number, number> {
  const ys = Number(req.start_date.slice(0, 4)), ye = Number(req.end_date.slice(0, 4));
  if (ys === ye) return { [ys]: Number(req.days ?? 0) };
  return countLeaveDays(req.start_date, req.end_date, { sixDay }).byYear;
}

/**
 * The balance row for (employee, type, year), created when missing: annual leave
 * gets the statutory entitlement (pro rata in the hire year), sick leave the
 * employee's allowance; other types have no fixed allowance (total null).
 */
async function ensureBalance(db: Db, profileId: string, leaveType: string, year: number, info: { sixDay: boolean; startDate: string | null; sickDays: number | null }): Promise<{ id: string; total_days: number | null; used_days: number } | null> {
  const sel = () => (db as any).from('leave_balances').select('id, total_days, used_days').eq('profile_id', profileId).eq('leave_type', leaveType).eq('year', year).maybeSingle();
  const { data: cur } = await sel();
  if (cur) return { id: cur.id, total_days: cur.total_days == null ? null : Number(cur.total_days), used_days: Number(cur.used_days ?? 0) };
  if (leaveType === 'annual') {
    await ensureStatutoryLeave(profileId, info.sixDay ? 6 : 5, info.startDate, year);
  } else {
    const total = leaveType === 'sick' && info.sickDays != null ? adjustEntitlement(info.sickDays, info.sixDay ? '6_day' : '5_day') : null;
    await (db as any).from('leave_balances').insert({ profile_id: profileId, leave_type: leaveType, year, total_days: total, used_days: 0 });
  }
  const { data: made } = await sel();
  return made ? { id: made.id, total_days: made.total_days == null ? null : Number(made.total_days), used_days: Number(made.used_days ?? 0) } : null;
}

/**
 * Is there enough balance for `byYear`? `extraPending` adds the other pending
 * requests (checked when asking, not when approving). Returns a Greek error or null.
 */
async function balanceError(db: Db, profileId: string, leaveType: string, byYear: Record<number, number>, info: { sixDay: boolean; startDate: string | null; sickDays: number | null }, excludeRequestId?: string, withPending = false): Promise<string | null> {
  if (NO_BALANCE_CHECK.includes(leaveType)) return null;
  for (const [yStr, need] of Object.entries(byYear)) {
    const year = Number(yStr);
    if (!(need > 0)) continue;
    const bal = await ensureBalance(db, profileId, leaveType, year, info);
    if (!bal || bal.total_days == null) continue; // no fixed allowance
    let pending = 0;
    if (withPending) {
      const { data: reqs } = await (db as any).from('leave_requests').select('id, start_date, end_date, days').eq('profile_id', profileId).eq('leave_type', leaveType).eq('status', 'pending')
        .lte('start_date', `${year}-12-31`).gte('end_date', `${year}-01-01`);
      for (const r of (reqs ?? []) as any[]) if (r.id !== excludeRequestId) pending += daysByYear(r, info.sixDay)[year] ?? 0;
    }
    const left = bal.total_days - bal.used_days - pending;
    if (need > left) return `Δεν φτάνει το υπόλοιπο άδειας για το ${year}: απομένουν ${fmtDays(Math.max(0, left))} μέρες, ζητήθηκαν ${fmtDays(need)}.`;
  }
  return null;
}

/** Add (sign +1) or give back (sign −1) the days of a request to the per-year balances. */
async function applyToBalances(db: Db, profileId: string, leaveType: string, byYear: Record<number, number>, sign: 1 | -1, info: { sixDay: boolean; startDate: string | null; sickDays: number | null }) {
  for (const [yStr, days] of Object.entries(byYear)) {
    if (!(days > 0)) continue;
    const bal = await ensureBalance(db, profileId, leaveType, Number(yStr), info);
    if (!bal) continue;
    await (db as any).from('leave_balances').update({ used_days: Math.max(0, bal.used_days + sign * days) }).eq('id', bal.id);
  }
}

/**
 * Αίτηση άδειας. Ο υπάλληλος για τον εαυτό του· το HR μπορεί να καταχωρίσει για
 * άλλον (profileId) και να την εγκρίνει αμέσως (approve).
 */
export async function requestLeave(params: { leaveType: string; startDate: string; endDate: string; reason?: string; halfDay?: boolean; profileId?: string; approve?: boolean }): Promise<{ ok: true } | { ok: false; error: string }> {
  const profile = await requireProfile();
  if (!ISO_DAY.test(params.startDate) || !ISO_DAY.test(params.endDate)) return { ok: false, error: 'Διαλέξτε ημερομηνίες.' };
  if (params.endDate < params.startDate) return { ok: false, error: 'Η λήξη είναι πριν την έναρξη.' };
  const type = LEAVE_TYPES.includes(params.leaveType) ? params.leaveType : 'annual';
  const forOther = !!params.profileId && params.profileId !== profile.id;
  if (forOther || params.approve) await requirePermission('hr', 'edit');
  const supabase = await createSupabaseServerClient();
  const who = forOther ? params.profileId! : profile.id;
  const info = await employeeLeaveInfo(supabase, who);
  // Εργάσιμες μέρες: χωρίς Κυριακές, Σάββατα (εκτός εξαήμερου) και αργίες Κύπρου.
  const count = countLeaveDays(params.startDate, params.endDate, { sixDay: info.sixDay, half: !!params.halfDay && params.startDate === params.endDate });
  if (count.total <= 0) return { ok: false, error: 'Δεν περιλαμβάνει εργάσιμες ημέρες' };
  // Επικάλυψη με άλλη ενεργή αίτηση του ίδιου;
  const { data: clash } = await supabase.from('leave_requests').select('id').eq('profile_id', who).in('status', ['pending', 'approved']).lte('start_date', params.endDate).gte('end_date', params.startDate).limit(1);
  if (clash?.length) return { ok: false, error: 'Υπάρχει ήδη άδεια σε αυτές τις μέρες.' };
  const short = await balanceError(supabase, who, type, count.byYear, info, undefined, true);
  if (short) return { ok: false, error: short };
  const { data: ins, error } = await supabase.from('leave_requests').insert({
    profile_id: who, leave_type: type, start_date: params.startDate, end_date: params.endDate,
    days: count.total,
    reason: params.reason?.trim().slice(0, 500) || null,
  }).select('id').single();
  if (error) return { ok: false, error: error.message };
  if (params.approve && ins?.id) {
    const r = await decideLeave(ins.id, 'approved');
    if (!r.ok) return r;
  }
  revalidatePath('/dashboard');
  revalidatePath('/hr');
  return { ok: true };
}

/** Ακύρωση / διαγραφή αίτησης. Αν ήταν εγκεκριμένη, οι μέρες επιστρέφουν στο υπόλοιπο (ανά έτος). */
export async function cancelLeave(requestId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const { data: req } = await supabase.from('leave_requests').select('id, profile_id, leave_type, days, start_date, end_date, status').eq('id', requestId).maybeSingle();
  if (!req) return { ok: false, error: 'Η αίτηση δεν βρέθηκε.' };
  const own = req.profile_id === profile.id && req.status === 'pending';
  if (!own) await requirePermission('hr', 'edit');
  // Πρώτα η διαγραφή: μόνο όποιος τη σβήσει πραγματικά επιστρέφει τις μέρες (όχι δύο φορές).
  const { data: gone, error } = await supabase.from('leave_requests').delete().eq('id', requestId).eq('status', req.status).select('id');
  if (error) return { ok: false, error: error.message };
  if ((gone ?? []).length === 1 && req.status === 'approved') {
    const info = await employeeLeaveInfo(supabase, req.profile_id);
    await applyToBalances(supabase, req.profile_id, req.leave_type, daysByYear(req as any, info.sixDay), -1, info);
  }
  revalidatePath('/hr'); revalidatePath('/dashboard');
  return { ok: true };
}

/** HR/admin approves or rejects a leave request; on approval, draws down the balance (per year). */
export async function decideLeave(requestId: string, decision: 'approved' | 'rejected'): Promise<{ ok: true } | { ok: false; error: string }> {
  const profile = await requirePermission('hr', 'edit');
  const supabase = await createSupabaseServerClient();

  const { data: req } = await supabase.from('leave_requests').select('id, profile_id, leave_type, days, start_date, end_date, status').eq('id', requestId).maybeSingle();
  if (!req) return { ok: false, error: 'Η αίτηση δεν βρέθηκε.' };
  if (req.status !== 'pending') return { ok: false, error: 'Η αίτηση έχει ήδη απαντηθεί.' };
  const info = await employeeLeaveInfo(supabase, req.profile_id);
  const byYear = daysByYear(req as any, info.sixDay);
  if (decision === 'approved') {
    const short = await balanceError(supabase, req.profile_id, req.leave_type, byYear, info);
    if (short) return { ok: false, error: short };
  }
  // Ατομικά: αλλάζει μόνο αν είναι ακόμη «σε αναμονή» — δύο ταυτόχρονες εγκρίσεις δεν αφαιρούν δύο φορές.
  const { data: changed, error } = await supabase.from('leave_requests')
    .update({ status: decision, decided_by: profile.id, decided_at: new Date().toISOString() })
    .eq('id', requestId).eq('status', 'pending').select('id');
  if (error) return { ok: false, error: error.message };
  if ((changed ?? []).length !== 1) return { ok: false, error: 'Η αίτηση έχει ήδη απαντηθεί.' };

  if (decision === 'approved') await applyToBalances(supabase, req.profile_id, req.leave_type, byYear, 1, info);
  await notifyUser({
    userId: req.profile_id,
    title: `Leave request ${decision}`,
    body: `Your ${req.leave_type} leave request was ${decision}.`,
    link: '/dashboard',
    event: 'leave_decision',
  });
  revalidatePath('/hr');
  revalidatePath('/dashboard');
  return { ok: true };
}

/** HR/admin sets an employee's leave allowance for a year. */
export async function setLeaveBalance(params: { profileId: string; leaveType: string; year: number; totalDays: number }) {
  await requirePermission('hr', 'edit');
  const supabase = await createSupabaseServerClient();
  await supabase
    .from('leave_balances')
    .upsert({ profile_id: params.profileId, leave_type: params.leaveType, year: params.year, total_days: params.totalDays }, { onConflict: 'profile_id,leave_type,year' });
  revalidatePath('/hr');
}

/**
 * Return a short-lived signed download URL for a payslip PDF. RLS on the
 * payslips table gates who may read the row (owner or HR); the file itself
 * lives in a private bucket and is signed with the service role.
 */
export async function payslipDownloadUrl(payslipId: string): Promise<string | null> {
  const { payslipPdfUrl } = await import('@/app/actions/payroll');
  return payslipPdfUrl(payslipId);
}

/** Record an employment document (contract / amendment / NDA / agreement). The
 *  file is uploaded client-side; here we record the document + contract row. */
export async function addContract(params: {
  profileId: string;
  type: string;
  title: string;
  storagePath?: string;
  startDate?: string;
  expiryDate?: string;
  probationEndDate?: string;
  renewalDate?: string;
}) {
  const profile = await requirePermission('hr', 'edit');
  const supabase = await createSupabaseServerClient();

  let documentId: string | null = null;
  if (params.storagePath) {
    const { data: doc } = await supabase
      .from('documents')
      .insert({ category: 'contract', storage_path: params.storagePath, bucket: 'contracts', entity_type: 'profile', entity_id: params.profileId, title: params.title, uploaded_by: profile.id })
      .select('id')
      .single();
    documentId = doc?.id ?? null;
  }

  await supabase.from('employee_contracts').insert({
    profile_id: params.profileId,
    type: params.type,
    title: params.title,
    document_id: documentId,
    start_date: params.startDate ?? null,
    expiry_date: params.expiryDate ?? null,
    probation_end_date: params.probationEndDate ?? null,
    renewal_date: params.renewalDate ?? null,
    created_by: profile.id,
  });
  revalidatePath('/hr');
}

/** HR marks a sales commission as paid (or reverts it to pending). */
export async function setCommissionStatus(id: string, status: 'pending' | 'paid') {
  await requirePermission('hr', 'edit');
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase
    .from('commissions')
    .update({ status, paid_at: status === 'paid' ? new Date().toISOString() : null })
    .eq('id', id)
    .select('profile_id, amount')
    .maybeSingle();
  if (row && status === 'paid') {
    await notifyUser({ userId: row.profile_id, title: 'Commission paid', body: `A commission of ${formatCurrency(Number(row.amount ?? 0))} has been marked paid.`, link: '/dashboard', event: 'commission_paid' });
  }
  revalidatePath('/hr');
  revalidatePath('/dashboard');
}

export async function setContractStatus(id: string, status: 'active' | 'inactive') {
  await requirePermission('hr', 'edit');
  const supabase = await createSupabaseServerClient();
  await supabase.from('employee_contracts').update({ status }).eq('id', id);
  revalidatePath('/hr');
}
