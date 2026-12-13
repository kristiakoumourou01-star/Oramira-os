import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { nicosiaDate, nicosiaDayStartMs, addDaysISO } from '@/lib/nicosia-time-shared';

/**
 * Leave → availability bridge.
 *
 * Approved leave must remove an employee from the booking system entirely for
 * those days: their public/agent availability hides the day, and no viewing can
 * be scheduled on it — not even by an admin. We express leave as full-day busy
 * blocks (so the pure availability engine excludes it with zero changes) plus a
 * hard isOnLeave() guard at every booking-creation path.
 *
 * Reads use the service-role client (team schedules, cross-user) and are
 * resilient: any error — missing table, schema drift — degrades to "not on
 * leave" / no blocks, so leave enforcement can never break booking itself.
 *
 * Dates in leave_requests are plain Cyprus calendar dates; a leave day blocks
 * the whole Europe/Nicosia day (00:00–24:00 local, DST-aware).
 */

export interface LeaveBlock { start: string; end: string }

/** Approved-leave days as full-day busy blocks overlapping [timeMin, timeMax]. */
export async function getApprovedLeaveBlocks(profileId: string, timeMinISO: string, timeMaxISO: string): Promise<LeaveBlock[]> {
  try {
    const svc = createSupabaseServiceRoleClient();
    const minDate = nicosiaDate(timeMinISO);
    const maxDate = nicosiaDate(timeMaxISO);
    const { data } = await svc
      .from('leave_requests')
      .select('start_date, end_date')
      .eq('profile_id', profileId)
      .eq('status', 'approved')
      .lte('start_date', maxDate)
      .gte('end_date', minDate);
    return (data ?? []).map((r: any) => ({
      start: new Date(nicosiaDayStartMs(r.start_date)).toISOString(),
      end: new Date(nicosiaDayStartMs(addDaysISO(r.end_date, 1)) - 1).toISOString(),
    }));
  } catch {
    return [];
  }
}

/** True if the employee is on approved leave on the calendar day of `whenISO`. */
export async function isOnLeave(profileId: string, whenISO: string): Promise<boolean> {
  try {
    const svc = createSupabaseServiceRoleClient();
    const date = nicosiaDate(whenISO);
    const { data } = await svc
      .from('leave_requests')
      .select('id')
      .eq('profile_id', profileId)
      .eq('status', 'approved')
      .lte('start_date', date)
      .gte('end_date', date)
      .limit(1);
    return (data?.length ?? 0) > 0;
  } catch {
    return false;
  }
}
