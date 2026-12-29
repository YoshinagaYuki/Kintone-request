import { trackingNumber } from "./dsp/legacy";
import { dispatchRequirements, type DspSource } from "./dsp/model";
import { type DspKind } from "./dsp/shared";
import type { KintoneRawRecord } from "./kintone/client";
import type { Arrangements, Arrangement, DispatchRow } from "./request-board";

type Slip = { number: string | null };
export type BoardSource = Pick<
  DspSource,
  "case_key" | "management_no" | "business" | "data" | "no_delivery" | "no_pickup"
> & {
  delivery: Slip | null;
  pickup: Slip | null;
  rental_owned: boolean;
  cached: { found: boolean; ambiguous?: boolean; delivery: Slip; pickup: Slip } | null;
};
export const both = (state: Arrangement): Arrangements => ({ delivery: state, pickup: state });
export type Access = "master" | { apps: Set<number>; categories: Set<string> };
export function canReadArrangement(r: DispatchRow, access: Access) {
  if (r.status !== "registered" || !r.management_no || !/^\d{1,20}$/.test(r.management_no)) return false;
  if (r.brand === "ryogames")
    return (
      r.id.startsWith("local-") && !!r.category && (access === "master" || access.categories.has(r.category))
    );
  const app = r.brand === "allmight" ? 10 : r.brand === "tezukuru" ? 49 : 0;
  return !!app && !r.id.includes("local-") && (access === "master" || access.apps.has(app));
}

function numberState(number: unknown): Arrangement {
  if (number == null || (typeof number === "string" && !number.trim())) return "missing";
  return typeof number === "string" && trackingNumber(number) ? "arranged" : "unknown";
}

// One row per management number in each source. Never select one of several possible shipments.
export function legacyStates(records: KintoneRawRecord[]) {
  const result: Record<string, Arrangements> = {};
  for (const r of records) {
    const number = String(r["管理番号"]?.value ?? "").trim();
    if (!/^\d{1,20}$/.test(number)) continue;
    result[number] = result[number]
      ? both("unknown")
      : {
          delivery:
            r.tracking_no_ship?.value === undefined ? "unknown" : numberState(r.tracking_no_ship.value),
          pickup:
            r.tracking_no_pickup?.value === undefined ? "unknown" : numberState(r.tracking_no_pickup.value),
        };
  }
  return result;
}

export function needsLegacyLookup(src: BoardSource) {
  if (src.rental_owned || (src.delivery && src.pickup)) return false;
  const required = dispatchRequirements(src);
  return (required.delivery && !src.delivery) || (required.pickup && !src.pickup);
}

export function sourceStates(src: BoardSource, external?: Arrangements): Arrangements {
  const required = dispatchRequirements(src);
  function state(kind: DspKind): Arrangement {
    if (!required[kind]) return "none";
    // Null means untouched. A saved empty string is an intentional clear.
    if (src[kind] != null) return numberState(src[kind]?.number);
    if (external && !src.rental_owned) return external[kind];
    if (src.cached?.ambiguous || !src.cached?.found) return "unknown";
    return numberState(src.cached[kind]?.number);
  }
  return { delivery: state("delivery"), pickup: state("pickup") };
}

// Match all three keys, including the request id. A reused number must never join two customers.
export function indexSources(rows: DispatchRow[], sources: BoardSource[]) {
  const seen = new Map<string, BoardSource | null>();
  for (const s of sources) {
    const k = s.business + "." + s.management_no;
    seen.set(k, seen.has(k) ? null : s);
  }
  const found = new Map<string, BoardSource>();
  for (const r of rows) {
    const s = seen.get(r.brand + "." + r.management_no);
    const key = r.id.startsWith("local-") ? "local:" + r.id.slice(6) : "request:" + r.id;
    if (s && s.case_key === key) found.set(r.id, s);
  }
  return found;
}

// Load both directions in the same read. A warehouse record, including an explicit blank,
// outranks the application record. Only absent warehouse records need the legacy fallback.
export async function readLegacyStates(
  sources: BoardSource[],
  shippingApp: number,
  read: (app: number, numbers: string[]) => Promise<Record<string, Arrangements>>,
) {
  const result = new Map<string, Arrangements>();
  const numbers = [...new Set(sources.map((s) => s.management_no))].sort();
  if (!numbers.length) return result;
  const warehouse = await read(shippingApp, numbers);
  const fallback = new Map<number, BoardSource[]>();
  for (const s of sources) {
    const state = warehouse[s.management_no];
    if (state) result.set(s.case_key, state);
    else if (s.business !== "ryogames") {
      const app = s.business === "allmight" ? 10 : 49;
      const list = fallback.get(app) ?? [];
      list.push(s);
      fallback.set(app, list);
    }
  }
  await Promise.all(
    [...fallback].map(async ([app, list]) => {
      const states = await read(app, list.map((s) => s.management_no).sort());
      for (const s of list) if (states[s.management_no]) result.set(s.case_key, states[s.management_no]);
    }),
  );
  return result;
}
