"use client";
import { useState, useMemo, useDeferredValue } from "react";
import { BoardIcon } from "./board-icon";
import { bookingMemoSearch } from "@/lib/inventory/memos";
import type { InventoryRecord } from "@/lib/inventory/model";
import type { CapacityItem } from "@/lib/inventory/availability";
export function InventoryMemoSearch({
  records,
  items,
  onSelect,
}: {
  records: InventoryRecord[];
  items: CapacityItem[];
  onSelect: (r: InventoryRecord) => void;
}) {
  const [query, setQuery] = useState(""),
    [limit, setLimit] = useState(20);
  const names = useMemo(() => new Map(items.map((i) => [i.id, i.name])), [items]);
  const search = useMemo(() => bookingMemoSearch(records, names), [records, names]);
  const term = useDeferredValue(query);
  const matches = useMemo(() => search(term), [search, term]);
  return (
    <section className="inventory-search mb-3 rounded-xl border bg-white p-3">
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="inventory-memo-search">
          メモ・予定を検索
        </label>
        <BoardIcon name="search" size={18} />
        <input
          id="inventory-memo-search"
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(20);
          }}
          placeholder="メモ・メール件名・店舗名・管理番号で検索"
          className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="rounded-md px-2 py-2 text-xs font-medium text-indigo-700"
          >
            解除
          </button>
        )}
      </div>
      {query.trim() && (
        <div aria-busy={term !== query} inert={term !== query} className="mt-3">
          <p className="mb-2 text-xs text-slate-500">商品・表示期間をまたいだ検索結果　{matches.length}件</p>
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {matches.slice(0, limit).map((r) => (
              <li key={r.booking.key}>
                <button
                  type="button"
                  onClick={() => onSelect(r)}
                  className="w-full rounded-lg border bg-slate-50 p-3 text-left hover:border-sky-400"
                >
                  <p className="text-xs font-semibold">
                    {r.booking.status === "registered" ? "本登録済み" : "仮押さえ・申請待ち"} ·{" "}
                    {r.booking.managementNo || "番号未発行"} · {r.booking.store}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {names.get(r.itemId)} · {r.booking.start}〜{r.booking.end} · {r.booking.staff}
                  </p>
                  {r.booking.memo && (
                    <p className="mt-2 line-clamp-3 whitespace-pre-wrap break-words text-xs text-slate-700">
                      {r.booking.memo}
                    </p>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {matches.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((l) => l + 20)}
              className="mt-2 text-xs text-sky-700"
            >
              さらに20件表示
            </button>
          )}
          {!matches.length && <p className="py-3 text-sm text-slate-500">一致する予定はありません</p>}
        </div>
      )}
    </section>
  );
}
