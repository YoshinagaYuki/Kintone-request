"use client";
import type { DeliveryTracking } from "@/lib/inventory/delivery-tracking";
import { deliveryWeek } from "@/lib/inventory/deliveries";
import { addDays } from "@/lib/inventory/gantt";
import { useEffect, useRef, useState } from "react";
import { warehouseReport } from "@/lib/inventory/warehouse-report";
import type { DeliveryRow } from "@/lib/inventory/deliveries";
export function WarehouseReport({
  rows,
  today,
  businessName,
  business,
}: {
  business: string;
  rows: DeliveryRow[];
  today: string;
  businessName: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    [anchor, setAnchor] = useState(today),
    [only, setOnly] = useState(false),
    [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(true),
    [open, setOpen] = useState(false),
    [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    tracking: Record<string, DeliveryTracking>;
    rows: DeliveryRow[];
  } | null>(null);
  const [failed, setFailed] = useState("");
  const { monday } = deliveryWeek(anchor),
    sunday = addDays(monday, 6);
  const key = business + ":" + monday + ":" + attempt;
  useEffect(() => {
    if (!open || !enabled) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ business, from: monday, to: sunday, tracking: "1", warehouse: "1" });
    const endpoint = business.startsWith("custom_") ? "local-deliveries" : "deliveries";
    fetch("/api/admin/inventory/" + endpoint + "?" + params, {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (
          !Array.isArray(data.rows) ||
          !data.tracking ||
          typeof data.tracking !== "object" ||
          Array.isArray(data.tracking)
        )
          throw Error();
        if (!controller.signal.aborted) setResult({ key, tracking: data.tracking, rows: data.rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(key);
      });
    return () => controller.abort();
  }, [business, open, enabled, key, monday, sunday]);
  const current = result?.key === key ? result : null;
  const waiting = enabled && !current;
  const report = warehouseReport(
    current?.rows ?? rows,
    anchor,
    only,
    enabled && current ? { tracking: current.tracking, today } : undefined,
  );
  function refresh() {
    setMessage("");
    setAttempt((v) => v + 1);
  }
  function changeWeek(date: string) {
    if (!date) return;
    setAnchor(date);
    refresh();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(report.text);
      setMessage(`${report.count}件をコピーしました。チャットワークに貼り付けて送れます。`);
    } catch {
      setMessage("コピーできませんでした。上の文章を選択してコピーしてください。");
    }
  }
  return (
    <>
      <button
        type="button"
        className="inventory-action"
        onClick={() => {
          setAnchor(today);
          setOnly(false);
          setEnabled(true);
          setOpen(true);
          refresh();
          dialog.current?.showModal();
        }}
      >
        倉庫共有リストを作成
      </button>
      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        aria-label="倉庫共有リスト"
        className="inventory-list-dialog warehouse-report-dialog max-w-2xl"
      >
        <div className="inventory-list-header flex items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold">倉庫共有リスト</h2>
            <p className="mt-1 text-xs text-slate-500">{businessName} · 月〜日・1案件2行</p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="rounded-lg border px-3 py-2 text-sm"
          >
            閉じる
          </button>
        </div>
        <div className="warehouse-report-controls">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs text-slate-600">
              対象週
              <input
                type="date"
                required
                value={anchor}
                onChange={(e) => changeWeek(e.target.value)}
                className="ml-2 rounded-lg border px-2 py-1.5 text-sm"
              />
            </label>
            <p className="text-xs text-slate-600">
              {report.monday} 〜 {report.sunday}
              {!waiting && (
                <>
                  {" "}
                  ／ {report.count}件{enabled && "（" + report.excluded + "件除外）"}
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => {
                  setEnabled(e.target.checked);
                  setMessage("");
                  if (e.target.checked) refresh();
                }}
              />
              配送伝票番号の登録済みを除外（案内文付き）
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={only}
                onChange={(e) => {
                  setOnly(e.target.checked);
                  setMessage("");
                }}
              />
              月曜日以降の追記分だけ
            </label>
          </div>
          {enabled && (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600" role="status">
              {waiting ? (
                failed === key ? (
                  <span className="text-red-700">伝票番号を確認できませんでした。</span>
                ) : (
                  "配送伝票番号を確認中…"
                )
              ) : report.uncertain.length ? (
                <span className="text-amber-800">
                  伝票が複数あり要確認のため掲載中　管理番号 {report.uncertain.join("、")}
                </span>
              ) : (
                "集荷番号のみの案件はリストに残ります。"
              )}
              {(!waiting || failed === key) && (
                <button type="button" className="shrink-0 text-indigo-700 underline" onClick={refresh}>
                  再取得
                </button>
              )}
            </div>
          )}
          <p className="warehouse-report-note text-[11px] leading-5 text-slate-500">
            月曜以降の登録には追記日を表示。未確定・住所未入力も明記します。送信前にご確認ください。
          </p>
        </div>
        <div className="warehouse-report-list">
          <textarea
            aria-label="コピー用の納品リスト"
            readOnly
            value={waiting ? "" : report.text}
            placeholder={
              waiting
                ? ""
                : report.excluded
                  ? "該当する納品分はすべて配送伝票番号が登録済みです。"
                  : "対象の納品予定はありません。"
            }
            rows={12}
            className="h-full w-full resize-none rounded-xl border bg-slate-50 p-3 text-sm leading-7"
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
        <div className="warehouse-report-footer">
          <button
            type="button"
            disabled={waiting || !report.count}
            onClick={() => void copy()}
            className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-40"
          >
            {only ? "追記分" : "リスト"}をコピー
          </button>
          <p role="status" className="text-sm text-indigo-700">
            {message}
          </p>
        </div>
      </dialog>
    </>
  );
}
