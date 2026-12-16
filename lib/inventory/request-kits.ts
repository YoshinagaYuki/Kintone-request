import type { SupabaseClient } from "@supabase/supabase-js";
import { savedRentalItems } from "./rental-items";
import { tezukuruKitNames } from "./business";
import { matchCapacityItem, type CapacityItem } from "./availability";
import { linkedKitTracks, normalizeKitSourceEntries } from "./tezukuru-source";
import type { ImportedEntry } from "./sheet-import";

type KitLine = { item_id: string; name: string; quantity: number; inactive?: boolean };
type Edit = { booking_key: string; patch?: { item_id?: string } };
export function requestKits(
  id: string,
  data: Record<string, unknown>,
  catalog: CapacityItem[],
  edits: Edit[],
  imports: (ImportedEntry & { source_lane: string })[] = [],
): KitLine[] {
  const byId = new Map(catalog.map((i) => [i.id, i]));
  const corrections = new Map(edits.map((e) => [e.booking_key, e.patch?.item_id]));
  let ids: string[] = [];
  if (Array.isArray(data._inventory_rental_items)) {
    ids = savedRentalItems(data, catalog).flatMap((l) => Array<string>(l.quantity).fill(l.item_id));
  } else {
    if (!Array.isArray(data._inventory_kit_names) && imports.length)
      ids = linkedKitTracks(normalizeKitSourceEntries(imports).filter((r) => r.request_id === id)).map(
        (t) => t.itemId,
      );
    if (!ids.length) ids = tezukuruKitNames(data).map((name) => matchCapacityItem(name, catalog)?.id ?? "");
  }
  const lines = new Map<string, KitLine>();
  for (const [i, saved] of ids.entries()) {
    const item = byId.get(corrections.get(`request:${id}:${i}`) ?? saved);
    if (!item) throw Error("レンタル品マスタを確認してください。");
    const line = lines.get(item.id) ?? {
      item_id: item.id,
      name: item.name,
      quantity: 0,
      inactive: item.is_active === false,
    };
    line.quantity++;
    lines.set(item.id, line);
  }
  return [...lines.values()];
}

// A detail page needs a single request and its own overrides, never the
// application bodies, hold lists or stock history of every other customer.
export async function loadRequestKits(db: SupabaseClient, id: string, parsed: Record<string, unknown>) {
  try {
    const legacy =
      !Array.isArray(parsed._inventory_rental_items) && !Array.isArray(parsed._inventory_kit_names);
    const [items, edits, imports] = await Promise.all([
      db
        .from("item_name_master")
        .select("id,name,aliases,is_active")
        .eq("category", "tezukuru")
        .eq("inventory_role", "rental_kit")
        .order("sort_order"),
      db.from("inventory_booking_edits").select("booking_key,patch").like("booking_key", `request:${id}:%`),
      legacy
        ? db
            .from("inventory_sheet_entries")
            .select(
              "source_key,source_tab,source_cell,source_lane,store_name,management_no,start_date,end_date,request_id,item_id,state",
            )
            .eq("request_id", id)
        : { data: [], error: null },
    ]);
    if (items.error || edits.error || imports.error) return null;
    return requestKits(
      id,
      parsed,
      items.data,
      edits.data,
      imports.data as unknown as (ImportedEntry & { source_lane: string })[],
    );
  } catch {
    return null;
  }
}
