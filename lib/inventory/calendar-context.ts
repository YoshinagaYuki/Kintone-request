import type { SupabaseClient } from "@supabase/supabase-js";
import type { StockSchedule } from "./availability";
import type { InventoryCopy } from "./copy-model";
import type { ExtensionFlag } from "./extension-flags";
import type { ExtensionEdge } from "./extension-view";
import type { HoldDeadline } from "./hold-deadlines";
import type { InventorySyncJob } from "./model";

// See the security-invoker inventory_calendar_context view. Keep its small
// reference lists in one read; the booking tables are paged separately.
type CalendarContext = {
  repairs: import("./repairs").Repair[];
  stocks: Omit<StockSchedule, "effective_date">[];
  plans: StockSchedule[];
  staff: { id: string; name: string }[];
  deadlines: (HoldDeadline & { category: string })[];
  extensions: ExtensionEdge[];
  jobs: InventorySyncJob[];
  copies: InventoryCopy[];
  confirmations: { source_key: string; request_id: string }[];
  extension_flags: ExtensionFlag[];
  monthly_members: { request_id: string; position: number; root_request_id: string }[];
};

export async function readCalendarContext<K extends keyof CalendarContext>(
  db: SupabaseClient,
  keys: readonly K[],
  signal = new AbortController().signal,
) {
  const { data, error } = await db
    .from("inventory_calendar_context")
    .select(keys.join(","))
    .abortSignal(signal)
    .single();
  const context = data as unknown as Pick<CalendarContext, K> | null;
  if (error || !context || keys.some((key) => !Array.isArray(context[key])))
    return { data: null, error: true } as const;
  return { data: context, error: null } as const;
}
