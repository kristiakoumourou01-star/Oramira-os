/**
 * Cyprus public holidays + leave day counting. Client-safe (no server imports).
 *
 * Fixed: 1/1, 6/1, 25/3, 1/4, 1/5, 15/8, 1/10, 28/10, 24/12, 25/12, 26/12.
 * Movable (Orthodox Easter based): Green Monday (−48), Good Friday (−2),
 * Easter Sunday, Easter Monday (+1), Holy Spirit Monday (+50).
 */

const FIXED = ['01-01', '01-06', '03-25', '04-01', '05-01', '08-15', '10-01', '10-28', '12-24', '12-25', '12-26'];
const MOVABLE_OFFSETS = [-48, -2, 0, 1, 50];

const p2 = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Orthodox Easter Sunday (Gregorian date, YYYY-MM-DD): Meeus Julian algorithm + 13 days (valid 1900–2099). */
export function orthodoxEaster(year: number): string {
  const a = year % 4, b = year % 7, c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  return iso(new Date(Date.UTC(year, month - 1, day + 13)));
}

const cache = new Map<number, Set<string>>();

/** All Cyprus public holidays of a year as YYYY-MM-DD. */
export function cyprusHolidays(year: number): Set<string> {
  const hit = cache.get(year);
  if (hit) return hit;
  const out = new Set<string>(FIXED.map((md) => `${year}-${md}`));
  const [y, m, d] = orthodoxEaster(year).split('-').map(Number);
  for (const off of MOVABLE_OFFSETS) out.add(iso(new Date(Date.UTC(y, m - 1, d + off))));
  cache.set(year, out);
  return out;
}

export const isCyprusHoliday = (date: string) => cyprusHolidays(Number(date.slice(0, 4))).has(date);

export interface LeaveDayCount {
  /** Working days in the request (0.5 for a half day). */
  total: number;
  /** The same days split by calendar year (a request over New Year draws from two balances). */
  byYear: Record<number, number>;
}

/**
 * Working days in [start, end] (inclusive, YYYY-MM-DD): Mon–Fri, plus Saturday
 * for a 6-day week; Sundays and Cyprus public holidays never count. A half day
 * applies only to a single working day.
 */
export function countLeaveDays(start: string, end: string, opts: { sixDay?: boolean; half?: boolean } = {}): LeaveDayCount {
  const byYear: Record<number, number> = {};
  let total = 0;
  const [ys, ms, ds] = start.split('-').map(Number);
  const last = Date.parse(`${end}T00:00:00Z`);
  for (let t = Date.UTC(ys, ms - 1, ds), guard = 0; t <= last && guard < 800; t += 86400000, guard += 1) {
    const dt = new Date(t);
    const w = dt.getUTCDay();
    if (w === 0 || (w === 6 && !opts.sixDay)) continue;
    const date = `${dt.getUTCFullYear()}-${p2(dt.getUTCMonth() + 1)}-${p2(dt.getUTCDate())}`;
    if (isCyprusHoliday(date)) continue;
    const y = dt.getUTCFullYear();
    byYear[y] = (byYear[y] ?? 0) + 1;
    total += 1;
  }
  if (opts.half && start === end && total === 1) {
    for (const y of Object.keys(byYear)) byYear[Number(y)] = 0.5;
    total = 0.5;
  }
  return { total, byYear };
}

/**
 * Statutory annual leave for `year`, pro rata for someone hired during it: the
 * hire month counts in full, rounded to the nearest half day. Hired in a later
 * year → 0; hired earlier (or unknown) → the full entitlement.
 */
export function proRataLeave(full: number, startDate: string | null | undefined, year: number): number {
  if (!startDate || !/^\d{4}-\d{2}/.test(startDate)) return full;
  const sy = Number(startDate.slice(0, 4)), sm = Number(startDate.slice(5, 7));
  if (sy > year) return 0;
  if (sy < year) return full;
  return Math.max(0, Math.round(full * ((13 - sm) / 12) * 2) / 2);
}
