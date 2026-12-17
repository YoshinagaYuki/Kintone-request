import type { SupabaseClient } from "@supabase/supabase-js";

async function currentVersion(db: SupabaseClient, signal: AbortSignal) {
  const { data, error } = await db
    .from("inventory_change_clock")
    .select("version")
    .eq("id", 1)
    .abortSignal(signal)
    .single();
  const version = Number(data?.version);
  if (error || data?.version == null || !Number.isSafeInteger(version) || version < 0)
    throw Error("在庫の更新状況を確認できませんでした");
  return version;
}

/** Only for reads. Never replay a write or an external request here.
 * Passing a signal makes Next read again instead of reusing the first GET
 * during a server render. A write mid-read invalidates every page together.
 */
export async function readInventorySnapshot<T>(
  db: SupabaseClient,
  read: (signal: AbortSignal) => Promise<T>,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    try {
      const version = await currentVersion(db, controller.signal);
      const value = await read(controller.signal);
      if (version === (await currentVersion(db, controller.signal))) return { value, version };
    } catch (error) {
      controller.abort();
      throw error;
    }
  }
  throw Error("他の更新が進行中です。少し待って再読み込みしてください");
}
