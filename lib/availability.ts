import { overlaps, type BusyBlock } from '@/lib/scheduling';

/**
 * Availability engine — the pure computational core of Oramira's native booking
 * system (the Calendly replacement). Given an agent's busy blocks + working
 * hours, it enumerates every bookable slot across a horizon, grouped by day.
 * Deterministic and side-effect-free: the public booking page, agent booking
 * pages, self-service reschedule and AI suggestions all consume this one engine.
 *
 * Working hours and weekdays are wall-clock times in the office's time zone
 * (Europe/Nicosia), never the server's (UTC on Vercel). Each slot is converted
 * to a UTC instant with the correct DST offset for that date.
 */

export interface DaySlots { date: string; slots: string[] } // date = YYYY-MM-DD (office time), slots = ISO

export interface AvailabilityOptions {
  busy: BusyBlock[];
  durationMin?: number;      // slot length (default 45)
  horizonDays?: number;      // how far ahead to scan (default 21)
  maxDays?: number;          // cap of days *with* availability to return (default 10)
  now?: Date;
  minLeadMinutes?: number;   // don't offer slots sooner than this (default 120 = 2h notice)
  workStartHour?: number;    // default 09:00 (office time)
  workEndHour?: number;      // default 19:00 (office time)
  slotStepMin?: number;      // granularity of slot starts (default 30)
  workDays?: number[];       // weekday numbers (0 = Sun … 6 = Sat) in office time (default Mon–Fri)
  timeZone?: string;         // default Europe/Nicosia
}

/** Fixed length of a public viewing booking — the page and the API both use this. */
export const BOOKING_DURATION_MIN = 45;
export const OFFICE_TIME_ZONE = 'Europe/Nicosia';

const DEFAULTS = { durationMin: BOOKING_DURATION_MIN, horizonDays: 21, maxDays: 10, minLeadMinutes: 120, workStartHour: 9, workEndHour: 19, slotStepMin: 30 };
const WEEKDAYS = [1, 2, 3, 4, 5];

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(timeZone: string): Intl.DateTimeFormat {
  let f = dtfCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    dtfCache.set(timeZone, f);
  }
  return f;
}

/** Wall-clock parts of an instant in a time zone. */
function zonedParts(ms: number, timeZone: string) {
  const p: Record<string, number> = {};
  for (const x of dtf(timeZone).formatToParts(new Date(ms))) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour === 24 ? 0 : p.hour, mi: p.minute, s: p.second };
}

/** Offset (ms) of the time zone from UTC at the given instant. */
function offsetMs(ms: number, timeZone: string): number {
  const z = zonedParts(ms, timeZone);
  return Date.UTC(z.y, z.m - 1, z.d, z.h, z.mi, z.s) - Math.floor(ms / 1000) * 1000;
}

/** UTC instant for a wall-clock time (y, m 1-12, d, minutes since midnight) in the time zone. */
export function zonedTimeToUtc(y: number, m: number, d: number, minutes: number, timeZone: string = OFFICE_TIME_ZONE): number {
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let ms = guess - offsetMs(guess, timeZone);
  const corrected = guess - offsetMs(ms, timeZone);
  if (corrected !== ms) ms = corrected; // crossed a DST boundary
  return ms;
}

/** All bookable slots across the horizon, grouped by day (empty days omitted). */
export function computeAvailability(opts: AvailabilityOptions): DaySlots[] {
  const o = { ...DEFAULTS, ...opts };
  const tz = opts.timeZone ?? OFFICE_TIME_ZONE;
  const workDays = opts.workDays ?? WEEKDAYS;
  const now = opts.now ?? new Date();
  const earliest = now.getTime() + o.minLeadMinutes * 60000;

  // Today's calendar date in office time.
  const today = zonedParts(now.getTime(), tz);
  const days: DaySlots[] = [];

  for (let k = 0; k < o.horizonDays && days.length < o.maxDays; k++) {
    // Calendar arithmetic on a UTC date — the weekday of a calendar date is zone-independent.
    const cal = new Date(Date.UTC(today.y, today.m - 1, today.d + k));
    const y = cal.getUTCFullYear(); const m = cal.getUTCMonth() + 1; const d = cal.getUTCDate();
    if (!workDays.includes(cal.getUTCDay())) continue;

    const slots: string[] = [];
    for (let min = o.workStartHour * 60; min + o.durationMin <= o.workEndHour * 60; min += o.slotStepMin) {
      const startMs = zonedTimeToUtc(y, m, d, min, tz);
      const endMs = startMs + o.durationMin * 60000;
      if (startMs < earliest) continue;
      if (!overlaps(startMs, endMs, o.busy)) slots.push(new Date(startMs).toISOString());
    }
    if (slots.length) days.push({ date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, slots });
  }
  return days;
}

/** Total bookable slot count — for "12 times available this week" style copy. */
export function countSlots(days: DaySlots[]): number {
  return days.reduce((n, d) => n + d.slots.length, 0);
}

/** True if `iso` is exactly one of the offered slot starts. */
export function isOfferedSlot(days: DaySlots[], iso: string): boolean {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  return days.some((d) => d.slots.some((s) => Date.parse(s) === ms));
}
