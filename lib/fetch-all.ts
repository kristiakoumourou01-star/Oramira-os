/**
 * Supabase/PostgREST returns at most 1000 rows per request, so totals computed in
 * JS (SUM / COUNT over `.select()`) were silently truncated once a table grew past
 * that. `fetchAll` pages with `.range()` until a short page comes back.
 *
 *   const { data } = await fetchAll(() => supabase.from('payments').select('contract_id, amount_paid'));
 *
 * `makeQuery` must build a fresh query each call (a builder can only be awaited once).
 * Safety cap: 50 000 rows. Returns the same `{ data, error }` shape as a plain query.
 * For a plain count use `.select('id', { count: 'exact', head: true })` instead.
 */
type RangeQuery<T> = { range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }> };

const MAX_ROWS = 50_000;

export async function fetchAll<T>(makeQuery: () => RangeQuery<T>, pageSize = 1000): Promise<{ data: T[]; error: unknown }> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += pageSize) {
    const { data, error } = await makeQuery().range(from, Math.min(from + pageSize, MAX_ROWS) - 1);
    if (error) return { data: out, error };
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return { data: out, error: null };
}
