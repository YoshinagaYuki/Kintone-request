import { requestSearchHref } from "./admin-quick-navigation";

export const REQUEST_BRANDS = [
  { slug: "allmight", name: "オールマイト" },
  { slug: "tezukuru", name: "てずくーる" },
  { slug: "ryogames", name: "ЯyoGame'S" },
] as const;
export type RequestBrand = (typeof REQUEST_BRANDS)[number]["slug"];
export function requestBrand(value: unknown): RequestBrand | undefined {
  return REQUEST_BRANDS.find((b) => b.slug === value)?.slug;
}

const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const local = new RegExp("^(application|local)-(" + uuid + ")$");
const native = new RegExp("^" + uuid + "$");
export function localRequestKey(value: string) {
  const row = local.exec(value);
  return row ? { id: row[2], application: row[1] === "application" } : null;
}
export function splitRequestKeys(keys: unknown) {
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > 100 || new Set(keys).size !== keys.length)
    return null;
  const nativeIds: string[] = [],
    localKeys: string[] = [];
  for (const key of keys) {
    if (typeof key !== "string") return null;
    if (native.test(key)) nativeIds.push(key);
    else if (localRequestKey(key)) localKeys.push(key);
    else return null;
  }
  return { nativeIds, localKeys };
}

export function requestListLink(term: string, status?: string, brand?: RequestBrand, page = 1, ascending = false) {
  const base = requestSearchHref(term, status);
  const params = new URLSearchParams(base.split("?")[1] ?? "");
  if (brand) params.set("brand", brand);
  if (ascending) params.set("order", "asc");
  if (Number.isSafeInteger(page) && page > 1) params.set("page", String(page));
  return "/admin/requests" + (params.size ? "?" + params.toString() : "");
}
