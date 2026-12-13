'use server';

import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireProfile } from '@/lib/auth';
import { pushEventToGoogle, deleteGoogleEvent, updateGoogleEvent, changeGoogleOccurrence, capGoogleSeries, googleRRule } from '@/lib/calendar-sync';
import { nicosiaDate, nicosiaLocalDateTime } from '@/lib/nicosia-time-shared';
import { sendAppointmentMessage } from '@/lib/appointment-messages';
import { logActivity } from '@/lib/activity';
import { revalidatePath } from 'next/cache';

/** Disconnect the signed-in user's Google Calendar. */
export async function disconnectCalendar() {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  await supabase.from('calendar_connections').delete().eq('profile_id', profile.id).eq('provider', 'google');
  revalidatePath('/dashboard');
}

export type PlannerEventType = 'meeting' | 'viewing' | 'followup' | 'task' | 'reminder';

export interface CalendarConflict { title: string; startISO: string; durationMin: number }

/**
 * Conflict detection for the signed-in user's calendar — the overlapping
 * commitments a proposed slot would clash with. Non-blocking: the planner shows
 * these as a warning so the agent can double-book deliberately, never silently.
 */
export async function checkCalendarConflicts(startISO: string, durationMin = 45, excludeId?: string): Promise<CalendarConflict[]> {
  const startMs = new Date(startISO).getTime();
  if (Number.isNaN(startMs)) return [];
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const endMs = startMs + durationMin * 60000;
  const { data } = await supabase
    .from('calendar_events')
    .select('id, title, start_at, duration_min')
    .eq('profile_id', profile.id)
    .neq('status', 'cancelled')
    .neq('type', 'task') // all-day-ish todos don't block a time slot
    .gte('start_at', new Date(startMs - 24 * 3600_000).toISOString())
    .lte('start_at', new Date(endMs + 24 * 3600_000).toISOString());
  return (data ?? [])
    .filter((e) => e.id !== excludeId)
    .filter((e) => {
      const s = new Date(e.start_at).getTime();
      const en = s + (e.duration_min ?? 45) * 60000;
      return startMs < en && endMs > s; // interval overlap
    })
    .map((e) => ({ title: e.title, startISO: e.start_at, durationMin: e.duration_min ?? 45 }));
}

/**
 * Create a calendar event from the planner. Oramira is the source of truth: the
 * internal record is created first, then mirrored to Google Calendar (with an
 * optional Google Meet link). Returns nothing — the dashboard revalidates.
 */
export async function createCalendarEvent(params: {
  type: PlannerEventType;
  title: string;
  startISO: string;
  durationMin?: number;
  notes?: string | null;
  location?: string | null;
  withMeet?: boolean;
  leadId?: string | null;
  contactId?: string | null;
  projectId?: string | null;
  priority?: 'low' | 'normal' | 'high' | 'critical';
  reminderMinutes?: number;
  color?: string | null;
  recurringRule?: string | null;
  attendees?: { email: string; name?: string | null; avatar_url?: string | null }[];
}) {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const dur = params.durationMin ?? 45;

  // Planner events are first-class rows — priority/color/relations are columns.
  const payload = {
    profile_id: profile.id,
    title: params.title,
    type: params.type,
    start_at: params.startISO,
    duration_min: dur,
    priority: params.priority ?? 'normal',
    color: params.color ?? null,
    related_lead_id: params.leadId ?? null,
    related_property_id: params.projectId ?? null,
    related_client_id: params.contactId ?? null,
    recurring_rule: params.recurringRule ?? null,
    reminder_minutes: params.reminderMinutes ?? null,
    location: params.location ?? null,
    notes: params.notes ?? null,
    status: 'scheduled',
    attendees: (params.attendees ?? []) as any,
  };
  const { data: event, error } = await supabase.from('calendar_events').insert(payload).select('id').single();
  if (error || !event) {
    console.error('[createCalendarEvent] insert failed', { message: error?.message, code: (error as any)?.code, details: (error as any)?.details, payload });
    return { ok: false as const, error: error?.message ?? 'Insert returned no row' };
  }
  console.log('[createCalendarEvent] inserted', { id: event.id, type: params.type, start: params.startISO, dur });

  // Side-effects below must never abort the create: the row already exists, so
  // a Google/timeline failure should not stop the UI from refreshing.
  try {
    // Mirror to Google Calendar — Meet link, attendee invites, reminder, recurrence.
    const sync = await pushEventToGoogle(profile.id, {
      summary: params.title, description: params.notes ?? undefined, location: params.location ?? undefined,
      start: params.startISO, durationMin: dur, withMeet: params.withMeet,
      attendees: (params.attendees ?? []).map((a) => a.email).filter(Boolean), reminderMinutes: params.reminderMinutes,
      recurrence: params.recurringRule ? [googleRRule(params.recurringRule)] : undefined,
    });
    if (sync) {
      await supabase.from('calendar_events').update({ google_event_id: sync.googleEventId, calendar_synced_at: new Date().toISOString(), meeting_link: sync.meetLink }).eq('id', event.id);
    }
    // Επιβεβαίωση στον πελάτη (Marketing → Αυτοματισμοί leads → Ραντεβού).
    if (params.leadId || params.contactId) {
      let contactId = params.contactId ?? null;
      if (!contactId && params.leadId) {
        const { data: l } = await supabase.from('leads').select('contact_id').eq('id', params.leadId).maybeSingle();
        contactId = (l as any)?.contact_id ?? null;
      }
      await sendAppointmentMessage('confirm', { contactId, leadId: params.leadId ?? null, startISO: params.startISO, title: params.title, place: params.location ?? null, agentId: profile.id });
    }
    // Linked to a lead → record on the lead's timeline.
    if (params.leadId) {
      await logActivity({ entityType: 'lead', entityId: params.leadId, action: 'event_scheduled', metadata: { type: params.type, title: params.title, at: params.startISO } });
    }
  } catch (e) {
    console.error('[createCalendarEvent] post-insert side-effect failed (event still created)', e);
  }

  revalidatePath('/dashboard');
  return { ok: true as const, id: event.id };
}

/** Reschedule / resize a planner event (drag + resize): persist time/duration
 *  and patch the mirrored Google event. */
export async function rescheduleCalendarEvent(id: string, startISO: string, durationMin?: number) {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const patch: Record<string, unknown> = { start_at: startISO };
  if (durationMin != null) patch.duration_min = durationMin;
  const { data: row } = await supabase.from('calendar_events').update(patch).eq('id', id).select('google_event_id, title, duration_min').maybeSingle();
  if (row?.google_event_id) {
    await updateGoogleEvent(profile.id, row.google_event_id, { summary: row.title, start: startISO, durationMin: durationMin ?? row.duration_min ?? 45 });
  }
  revalidatePath('/dashboard');
}

/** Cancel a planner event: mark cancelled and delete the mirrored Google event. */
export async function cancelCalendarEvent(id: string) {
  return setEventStatus(id, 'cancelled');
}

export type RecurScope = 'this' | 'future' | 'series';

/** Edit a recurring event with scope: this occurrence / this + future / whole series. */
export async function updateRecurringEvent(masterId: string, scope: RecurScope, occurrenceISO: string, patch: {
  title?: string; startISO?: string; durationMin?: number; notes?: string | null; location?: string | null; priority?: string; color?: string | null;
}) {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const { data: master } = await supabase.from('calendar_events').select('*').eq('id', masterId).maybeSingle();
  if (!master) return;

  if (scope === 'series') {
    await updateCalendarEvent(masterId, patch); // patches DB + Google recurring event
    return;
  }

  const occDate = nicosiaDate(occurrenceISO);
  const newStart = patch.startISO ?? occurrenceISO;
  const merged = {
    title: patch.title ?? master.title, start_at: newStart, duration_min: patch.durationMin ?? master.duration_min,
    priority: patch.priority ?? master.priority, color: patch.color ?? master.color, notes: patch.notes ?? master.notes,
    location: patch.location ?? master.location, type: master.type, status: 'scheduled',
  };

  if (scope === 'this') {
    // Skip this occurrence in the master, create a detached single with the edits.
    const excluded = Array.isArray(master.excluded_dates) ? (master.excluded_dates as string[]) : [];
    await supabase.from('calendar_events').update({ excluded_dates: [...excluded, occDate] as any }).eq('id', masterId);
    // Google: move/rename that one instance; the detached row keeps the instance id.
    const gid = master.google_event_id
      ? await changeGoogleOccurrence(profile.id, master.google_event_id, occurrenceISO, { summary: merged.title, start: newStart, durationMin: merged.duration_min ?? 45, location: merged.location ?? null })
      : null;
    await supabase.from('calendar_events').insert({ profile_id: profile.id, parent_event_id: masterId, recurring_rule: null, ...merged, ...(gid ? { google_event_id: gid } : {}) });
    revalidatePath('/dashboard'); revalidatePath('/calendar');
    return;
  }

  // 'future' — cap the current series before this occurrence, start a new series here.
  const cap = new Date(new Date(occurrenceISO).getTime() - 60000).toISOString();
  await supabase.from('calendar_events').update({ recurs_until: cap }).eq('id', masterId);
  const keptExcluded = (Array.isArray(master.excluded_dates) ? (master.excluded_dates as string[]) : []).filter((d) => d >= occDate);
  const { data: next } = await supabase.from('calendar_events').insert({
    profile_id: profile.id, parent_event_id: masterId, recurring_rule: master.recurring_rule, recurs_until: master.recurs_until ?? null,
    excluded_dates: keptExcluded as any, ...merged,
  }).select('id').single();
  if (master.google_event_id && master.recurring_rule) {
    // Google: end the old series (UNTIL) and create the new one from here, with the same skipped dates.
    await capGoogleSeries(profile.id, master.google_event_id, master.recurring_rule, cap);
    const time = nicosiaLocalDateTime(newStart).slice(10).replace(/:/g, ''); // "T100000"
    const exdates = keptExcluded.map((d) => `EXDATE;TZID=Europe/Nicosia:${d.replace(/-/g, '')}${time}`);
    const pushed = await pushEventToGoogle(profile.id, {
      summary: merged.title, description: merged.notes ?? undefined, location: merged.location ?? undefined, start: newStart, durationMin: merged.duration_min ?? 45,
      attendees: (Array.isArray(master.attendees) ? (master.attendees as any[]) : []).map((a) => a?.email).filter(Boolean),
      recurrence: [googleRRule(master.recurring_rule, master.recurs_until ?? null), ...exdates],
    });
    if (pushed && next?.id) await supabase.from('calendar_events').update({ google_event_id: pushed.googleEventId, calendar_synced_at: new Date().toISOString(), ...(pushed.meetLink ? { meeting_link: pushed.meetLink } : {}) }).eq('id', next.id);
  }
  revalidatePath('/dashboard'); revalidatePath('/calendar');
}

/** Cancel a recurring event with scope. Series → cancels + removes Google event. */
export async function cancelRecurringEvent(masterId: string, scope: RecurScope, occurrenceISO: string) {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  if (scope === 'series') { await setEventStatus(masterId, 'cancelled'); return; }
  const { data: master } = await supabase.from('calendar_events').select('excluded_dates, start_at, recurring_rule, google_event_id').eq('id', masterId).maybeSingle();
  if (!master) return;
  if (scope === 'this') {
    const excluded = Array.isArray(master.excluded_dates) ? (master.excluded_dates as string[]) : [];
    await supabase.from('calendar_events').update({ excluded_dates: [...excluded, nicosiaDate(occurrenceISO)] as any }).eq('id', masterId);
    if (master.google_event_id) await changeGoogleOccurrence(profile.id, master.google_event_id, occurrenceISO, null);
  } else {
    // From the first occurrence on = the whole series.
    if (new Date(occurrenceISO).getTime() <= new Date(master.start_at).getTime()) { await setEventStatus(masterId, 'cancelled'); return; }
    const cap = new Date(new Date(occurrenceISO).getTime() - 60000).toISOString();
    await supabase.from('calendar_events').update({ recurs_until: cap }).eq('id', masterId);
    if (master.google_event_id && master.recurring_rule) await capGoogleSeries(profile.id, master.google_event_id, master.recurring_rule, cap);
  }
  revalidatePath('/dashboard'); revalidatePath('/calendar');
}

/** Set a planner event's status. Cancelled also deletes the Google event. */
export async function setEventStatus(id: string, status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled') {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase.from('calendar_events').update({ status }).eq('id', id).select('google_event_id').maybeSingle();
  if (status === 'cancelled' && row?.google_event_id) await deleteGoogleEvent(profile.id, row.google_event_id);
  revalidatePath('/dashboard');
}

/** Hard-delete a planner event and its Google mirror. */
export async function deleteCalendarEvent(id: string) {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase.from('calendar_events').select('google_event_id').eq('id', id).maybeSingle();
  if (row?.google_event_id) await deleteGoogleEvent(profile.id, row.google_event_id);
  await supabase.from('calendar_events').delete().eq('id', id);
  revalidatePath('/dashboard');
}

/** Update an existing planner event (from the modal in edit mode) + patch Google. */
export async function updateCalendarEvent(id: string, patch: {
  title?: string; startISO?: string; durationMin?: number; notes?: string | null; location?: string | null;
  priority?: string; color?: string | null;
  /** Καλεσμένοι (email). Παίρνουν πρόσκληση / ενημέρωση από το Google Calendar. */
  guests?: string[];
}) {
  const profile = await requireProfile();
  const supabase = await createSupabaseServerClient();
  const update: Record<string, unknown> = {};
  const guests = patch.guests ? cleanEmails(patch.guests) : undefined;
  if (guests) update.attendees = guests.map((email) => ({ email }));
  if (patch.title != null) update.title = patch.title;
  if (patch.startISO != null) update.start_at = patch.startISO;
  if (patch.durationMin != null) update.duration_min = patch.durationMin;
  if (patch.notes !== undefined) update.notes = patch.notes;
  if (patch.location !== undefined) update.location = patch.location;
  if (patch.priority != null) update.priority = patch.priority;
  if (patch.color !== undefined) update.color = patch.color;
  const { data: row } = await supabase.from('calendar_events').update(update).eq('id', id).select('google_event_id, title, start_at, duration_min, location').maybeSingle();
  if (row?.google_event_id) {
    await updateGoogleEvent(profile.id, row.google_event_id, { summary: row.title, start: patch.startISO ?? row.start_at, durationMin: patch.durationMin ?? row.duration_min ?? 45, location: patch.location !== undefined ? patch.location : undefined, attendees: guests });
  } else if (row && guests && guests.length) {
    // Δεν ήταν ακόμη στο Google: το στέλνουμε τώρα ώστε οι καλεσμένοι να πάρουν πρόσκληση.
    const pushed = await pushEventToGoogle(profile.id, { summary: row.title, location: row.location ?? undefined, start: row.start_at, durationMin: row.duration_min ?? 45, attendees: guests });
    if (pushed) await supabase.from('calendar_events').update({ google_event_id: pushed.googleEventId, ...(pushed.meetLink ? { meeting_link: pushed.meetLink } : {}) }).eq('id', id);
  }
  revalidatePath('/dashboard');
  revalidatePath('/calendar');
}

/** Καθαρή λίστα email: μικρά γράμματα, έγκυρα, χωρίς διπλά. */
function cleanEmails(list: string[]): string[] {
  return Array.from(new Set(list.map((e) => e.trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))).slice(0, 50);
}

/** Αλλαγή γεγονότος που φτιάχτηκε στο Google Calendar: γράφεται κατευθείαν στο Google. */
export async function updateGoogleCalendarItem(itemId: string, patch: { title?: string; startISO: string; durationMin?: number; location?: string | null; guests?: string[] }) {
  const profile = await requireProfile();
  const gid = itemId.replace(/^g_/, '');
  const ok = await updateGoogleEvent(profile.id, gid, { summary: patch.title, start: patch.startISO, durationMin: patch.durationMin, location: patch.location, attendees: patch.guests ? cleanEmails(patch.guests) : undefined });
  revalidatePath('/calendar');
  revalidatePath('/dashboard');
  return { ok };
}

/** Διαγραφή γεγονότος του Google Calendar από το CRM. */
export async function deleteGoogleCalendarItem(itemId: string) {
  const profile = await requireProfile();
  const ok = await deleteGoogleEvent(profile.id, itemId.replace(/^g_/, ''));
  revalidatePath('/calendar');
  revalidatePath('/dashboard');
  return { ok };
}
