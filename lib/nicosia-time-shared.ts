/**
 * Cyprus local time (Europe/Nicosia, EET/EEST) without a date library.
 * Client-safe: no server imports. Used wherever "which day is it?" matters
 * (today's agenda, recurring events, leave days) so the answer never depends
 * on the server's timezone (Vercel runs in UTC).
 */

export const NICOSIA_TZ = 'Europe/Nicosia';

const FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: NICOSIA_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export interface LocalParts { y: number; m: number; d: number; hh: number; mi: number; ss: number }

const toMs = (v: Date | string | number) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : new Date(v).getTime());
const p2 = (n: number) => String(n).padStart(2, '0');

/** Wall-clock parts in Nicosia for an instant. */
export function nicosiaParts(v: Date | string | number): LocalParts {
  const parts = FMT.formatToParts(new Date(toMs(v)));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: g('year'), m: g('month'), d: g('day'), hh: g('hour') % 24, mi: g('minute'), ss: g('second') };
}

/** Calendar date (YYYY-MM-DD) in Nicosia for an instant. */
export function nicosiaDate(v: Date | string | number): string {
  const p = nicosiaParts(v);
  return `${p.y}-${p2(p.m)}-${p2(p.d)}`;
}

/** Local wall-clock "YYYY-MM-DDTHH:mm:ss" in Nicosia (for Google's dateTime + timeZone). */
export function nicosiaLocalDateTime(v: Date | string | number): string {
  const p = nicosiaParts(v);
  return `${p.y}-${p2(p.m)}-${p2(p.d)}T${p2(p.hh)}:${p2(p.mi)}:${p2(p.ss)}`;
}

/** Nicosia offset from UTC (ms) at an instant: +2h in winter, +3h in summer. */
function offsetMs(ms: number): number {
  const p = nicosiaParts(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mi, p.ss) - Math.floor(ms / 1000) * 1000;
}

/** The UTC instant of a Nicosia wall-clock time (DST-safe). Month is 1-12; day may overflow. */
export function nicosiaToUtcMs(y: number, m: number, d: number, hh = 0, mi = 0, ss = 0): number {
  const guess = Date.UTC(y, m - 1, d, hh, mi, ss);
  let ms = guess - offsetMs(guess);
  ms = guess - offsetMs(ms);
  return ms;
}

/** Start of a Nicosia calendar day (YYYY-MM-DD) as a UTC instant. */
export function nicosiaDayStartMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return nicosiaToUtcMs(y, m, d);
}

/** Add days to a plain YYYY-MM-DD date. */
export function addDaysISO(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Today's date in Nicosia. */
export const nicosiaToday = () => nicosiaDate(Date.now());

export interface RecurringSource {
  start_at: string;
  recurring_rule?: string | null;
  recurs_until?: string | null;
  excluded_dates?: unknown;
}

/**
 * Occurrence start instants (ms) of a calendar event inside [fromMs, toMs].
 * The series keeps its Nicosia wall-clock time across DST changes; monthly
 * series skip months without that day (as Google's RRULE does). Excluded
 * dates are Nicosia calendar dates. A one-off event yields itself.
 */
export function expandOccurrences(ev: RecurringSource, fromMs: number, toMs: number, max = 400): number[] {
  const base = new Date(ev.start_at).getTime();
  if (Number.isNaN(base)) return [];
  if (!ev.recurring_rule) return base >= fromMs && base <= toMs ? [base] : [];
  const rule = String(ev.recurring_rule).toLowerCase();
  const until = ev.recurs_until ? new Date(ev.recurs_until).getTime() : Infinity;
  const end = Math.min(toMs, Number.isNaN(until) ? Infinity : until);
  const excluded = new Set(Array.isArray(ev.excluded_dates) ? (ev.excluded_dates as string[]) : []);
  const p = nicosiaParts(base);
  const monthly = rule.includes('month');
  const stepDays = rule.includes('week') ? 7 : 1;
  // Jump close to the window instead of walking from the first occurrence.
  let k = 0;
  if (fromMs > base) {
    k = monthly
      ? Math.max(0, Math.floor((fromMs - base) / (31 * 86400000)) - 1)
      : Math.max(0, Math.floor((fromMs - base) / (stepDays * 86400000)) - 1);
  }
  const out: number[] = [];
  for (let guard = 0; guard < 2000 && out.length < max; guard += 1, k += 1) {
    let y = p.y, m = p.m, d = p.d;
    if (monthly) {
      const t = p.m - 1 + k; y = p.y + Math.floor(t / 12); m = (t % 12) + 1;
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (d > dim) continue; // e.g. the 31st in a 30-day month
    } else {
      const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + k * stepDays));
      y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
    }
    const ms = nicosiaToUtcMs(y, m, d, p.hh, p.mi, p.ss);
    if (ms > end) break;
    if (ms < fromMs || ms < base) continue;
    if (excluded.has(`${y}-${p2(m)}-${p2(d)}`)) continue;
    out.push(ms);
  }
  return out;
}
