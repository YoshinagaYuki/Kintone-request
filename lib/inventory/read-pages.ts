// PostgREST can return at most 1,000 rows per request. All callers order by a
// stable, unique key (after any business-specific display order).
const PAGE_SIZE = 1000;

type Query<T> = {
  abortSignal(signal: AbortSignal): Query<T>;
  range(from: number, to: number): PromiseLike<{ data: T[] | null; error: unknown }>;
};

/** A failed page invalidates the entire result. Never calculate availability
 * from a partially loaded list of reservations or stock settings. */
export async function readInventoryRows<T>(query: () => Query<T>, signal = new AbortController().signal) {
  const rows: T[] = [];
  for (;;) {
    const page = await query()
      .abortSignal(signal)
      .range(rows.length, rows.length + PAGE_SIZE - 1);
    if (page.error || !page.data) return { data: null, error: true } as const;
    rows.push(...page.data);
    if (page.data.length < PAGE_SIZE) return { data: rows, error: null } as const;
  }
}
