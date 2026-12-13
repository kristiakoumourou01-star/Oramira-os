import 'server-only';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { BOOKING_DURATION_MIN, computeAvailability, type DaySlots } from '@/lib/availability';
import { getApprovedLeaveBlocks } from '@/lib/leave-availability';
import { INTERNAL_ROLES } from '@/lib/permissions';

/**
 * Server side of public booking: which agents can be booked, and their live
 * availability (working hours in office time minus viewings, calendar events
 * and approved leave). The booking page and the booking API both use this, so
 * the API only ever accepts a slot the page could have shown.
 */

export const BOOKING_HORIZON_DAYS = 21;

export interface BookableAgent { id: string; full_name: string | null; avatar_url: string | null }

/** An active internal staff member, or null (customers, contractors, inactive users can't be booked). */
export async function getBookableAgent(agentId: string): Promise<BookableAgent | null> {
  if (!agentId || typeof agentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(agentId)) return null;
  const db = createSupabaseServiceRoleClient();
  const { data } = await db
    .from('profiles')
    .select('id, full_name, avatar_url, is_active, role')
    .eq('id', agentId)
    .in('role', INTERNAL_ROLES as unknown as string[])
    .eq('is_active', true)
    .maybeSingle();
  if (!data) return null;
  return { id: data.id, full_name: data.full_name, avatar_url: data.avatar_url };
}

/** The agent's bookable slots over the booking horizon. */
export async function loadAgentAvailability(agentId: string, opts: { maxDays?: number; now?: Date } = {}): Promise<DaySlots[]> {
  const db = createSupabaseServiceRoleClient();
  const now = opts.now ?? new Date();
  // Look back a few hours so commitments that started earlier but still run are counted.
  const fromISO = new Date(now.getTime() - 6 * 3600_000).toISOString();
  const horizonEnd = new Date(now.getTime() + (BOOKING_HORIZON_DAYS + 1) * 86400_000).toISOString();

  const { data: viewings } = await db
    .from('viewings').select('scheduled_at')
    .eq('agent_id', agentId).not('status', 'in', '("cancelled","no_show")')
    .gte('scheduled_at', fromISO).lte('scheduled_at', horizonEnd);
  let busy = (viewings ?? []).map((v: any) => ({ start: v.scheduled_at, end: new Date(new Date(v.scheduled_at).getTime() + BOOKING_DURATION_MIN * 60000).toISOString() }));

  // calendar_events is additive and degrades gracefully if unavailable.
  const { data: events } = await db
    .from('calendar_events').select('start_at, duration_min')
    .eq('profile_id', agentId).neq('status', 'cancelled')
    .gte('start_at', fromISO).lte('start_at', horizonEnd);
  if (events) busy = busy.concat(events.map((e: any) => ({ start: e.start_at, end: new Date(new Date(e.start_at).getTime() + (e.duration_min ?? 45) * 60000).toISOString() })));

  // Approved leave removes whole days.
  busy = busy.concat(await getApprovedLeaveBlocks(agentId, now.toISOString(), horizonEnd));

  return computeAvailability({ busy, durationMin: BOOKING_DURATION_MIN, horizonDays: BOOKING_HORIZON_DAYS, maxDays: opts.maxDays ?? BOOKING_HORIZON_DAYS, now });
}
