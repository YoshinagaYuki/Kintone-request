import { readInventoryRows } from "./read-pages";
import { readInventorySnapshot } from "./snapshot";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WarehouseClosure } from "./warehouse-calendar";

export async function loadWarehouseClosures(
  db: SupabaseClient,
  signal?: AbortSignal,
): Promise<WarehouseClosure[]> {
  const result = await readInventoryRows(
    () =>
      db
        .from("warehouse_closures")
        .select("id,start_date,end_date,name")
        .is("cancelled_at", null)
        .order("start_date")
        .order("id"),
    signal,
  );
  if (result.error) throw Error("倉庫休業日を取得できませんでした");
  return result.data;
}

export async function loadWarehouseCalendar(db: SupabaseClient) {
  const { value: closures, version } = await readInventorySnapshot(db, (signal) =>
    loadWarehouseClosures(db, signal),
  );
  return { closures, version };
}
