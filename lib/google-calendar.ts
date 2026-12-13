import { NICOSIA_TZ, nicosiaLocalDateTime } from '@/lib/nicosia-time-shared';

/** Google time with an explicit zone: local Cyprus wall-clock + 'Europe/Nicosia' (needed for RRULE across DST). */
const gTime = (isoStr: string) => ({ dateTime: nicosiaLocalDateTime(isoStr), timeZone: NICOSIA_TZ });

/**
 * Google Calendar integration — OAuth + Calendar API. Server-only. Inert until
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are configured, so the dashboard works
 * (showing internal events) whether or not Google is connected.
 */

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
  // Αποστολή email (προσκλήσεις υπαλλήλων κ.λπ.) από τον λογαριασμό του χρήστη.
  'https://www.googleapis.com/auth/gmail.send',
  'openid',
  'email',
];

export function googleConfigured(): boolean {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

/** Η διεύθυνση επιστροφής από τη Google — από το domain που άνοιξε ο χρήστης (π.χ. το vercel.app ή το app.oramiraltd.com). */
function redirectUri(origin?: string): string {
  return `${origin ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}/api/google/callback`;
}

/** Build the consent URL. `state` is a random anti-CSRF token, checked against a cookie in the callback. */
export function googleAuthUrl(state: string, origin?: string): string {
  const params = new URLSearchParams({
    client_id: (process.env.GOOGLE_CLIENT_ID ?? '').trim(),
    redirect_uri: redirectUri(origin),
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES.join(' '),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export interface GoogleTokens { access_token: string; refresh_token?: string; expires_in: number; }

export async function exchangeCode(code: string, origin?: string): Promise<GoogleTokens | null> {
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: (process.env.GOOGLE_CLIENT_ID ?? '').trim(), client_secret: (process.env.GOOGLE_CLIENT_SECRET ?? '').trim(),
        redirect_uri: redirectUri(origin), grant_type: 'authorization_code',
      }).toString(),
    });
    if (!res.ok) return null;
    return (await res.json()) as GoogleTokens;
  } catch { return null; }
}

export async function refreshAccessToken(refreshToken: string): Promise<GoogleTokens | null> {
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: refreshToken, client_id: (process.env.GOOGLE_CLIENT_ID ?? '').trim(), client_secret: (process.env.GOOGLE_CLIENT_SECRET ?? '').trim(),
        grant_type: 'refresh_token',
      }).toString(),
    });
    if (!res.ok) return null;
    return (await res.json()) as GoogleTokens;
  } catch { return null; }
}

export interface GCalEvent {
  id: string; summary?: string; status?: string; location?: string; recurringEventId?: string;
  start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string };
  originalStartTime?: { dateTime?: string; date?: string };
  hangoutLink?: string; htmlLink?: string;
  attendees?: { email?: string; displayName?: string; responseStatus?: string; self?: boolean; organizer?: boolean }[];
}

/** Τα γεγονότα ενός διαστήματος. Με showDeleted επιστρέφει και όσα σβήστηκαν στο Google (status «cancelled»). */
export async function listEvents(accessToken: string, calendarId: string, timeMin: string, timeMax: string, showDeleted = false): Promise<GCalEvent[]> {
  try {
    const params = new URLSearchParams({ timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
    if (showDeleted) params.set('showDeleted', 'true');
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.items ?? []) as GCalEvent[];
  } catch { return []; }
}

/** The single occurrences of a recurring event within a window (for "this only" edits). */
export async function listInstances(accessToken: string, calendarId: string, eventId: string, timeMin: string, timeMax: string): Promise<GCalEvent[]> {
  try {
    const params = new URLSearchParams({ timeMin, timeMax, maxResults: '50' });
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/instances?${params}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.items ?? []) as GCalEvent[];
  } catch { return []; }
}

/** Create an event — optional Google Meet, attendee invites, and a reminder. */
export async function insertEvent(accessToken: string, calendarId: string, event: {
  summary: string; description?: string; location?: string; start: string; end: string;
  withMeet?: boolean; attendees?: string[]; reminderMinutes?: number; recurrence?: string[];
}): Promise<{ id: string; hangoutLink?: string } | null> {
  try {
    const body: any = {
      summary: event.summary,
      description: event.description,
      location: event.location,
      start: gTime(event.start),
      end: gTime(event.end),
    };
    if (event.recurrence && event.recurrence.length) body.recurrence = event.recurrence;
    if (event.withMeet) body.conferenceData = { createRequest: { requestId: crypto.randomUUID() } };
    if (event.attendees && event.attendees.length) body.attendees = event.attendees.map((email) => ({ email }));
    if (event.reminderMinutes != null) body.reminders = { useDefault: false, overrides: [{ method: 'popup', minutes: event.reminderMinutes }] };
    const params = new URLSearchParams({ conferenceDataVersion: '1' });
    if (event.attendees && event.attendees.length) params.set('sendUpdates', 'all'); // email the invites
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return { id: data.id, hangoutLink: data.hangoutLink };
  } catch { return null; }
}

/** Delete an event (event cancellation → notifies attendees). */
export async function deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<boolean> {
  try {
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    return res.ok || res.status === 410; // 410 = already gone
  } catch { return false; }
}

/** Patch an existing event's time (two-way sync on internal reschedule). */
export async function updateEvent(accessToken: string, calendarId: string, eventId: string, patch: { summary?: string; start?: string; end?: string; location?: string | null; attendees?: string[]; recurrence?: string[] }): Promise<boolean> {
  try {
    const body: any = {};
    if (patch.summary) body.summary = patch.summary;
    if (patch.location !== undefined) body.location = patch.location ?? '';
    if (patch.attendees) body.attendees = patch.attendees.map((email) => ({ email }));
    if (patch.start) body.start = gTime(patch.start);
    if (patch.end) body.end = gTime(patch.end);
    if (patch.recurrence) body.recurrence = patch.recurrence;
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch { return false; }
}

export interface BusyBlock { start: string; end: string }

/** Free/busy lookup for the availability engine. */
export async function freeBusy(accessToken: string, calendarId: string, timeMin: string, timeMax: string): Promise<BusyBlock[]> {
  try {
    const res = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ timeMin, timeMax, items: [{ id: calendarId }] }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.calendars?.[calendarId]?.busy ?? []) as BusyBlock[];
  } catch { return []; }
}
