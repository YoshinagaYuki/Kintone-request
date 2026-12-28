"use client";
import type { DeliveryTracking } from "@/lib/inventory/delivery-tracking";
import { useEffect, useRef, useState } from "react";

import {
  incompleteDeliveries,
  mergeDeliveryCompletions,
  type DeliveryCompletion,
} from "@/lib/inventory/delivery-completion";
import { deliveryWeek, deliveriesInWeek, type DeliveryRow } from "@/lib/inventory/deliveries";
function dateLabel(date: string) {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
}
export function InventoryDeliveries({
  rows,
  pickups,
  today,
  business,
  endpoint = "/api/admin/inventory/deliveries",
}: {
  endpoint?: string;
  rows: DeliveryRow[];
  pickups: DeliveryRow[];
  today: string;
  business: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [week, setWeek] = useState(0);
  const { monday, friday } = deliveryWeek(today, week);
  const [pickup, setPickup] = useState(false);
  const label = pickup ? "集荷" : "納品",
    completionLabel = pickup ? "集荷完了" : "配送完了";
  const outbound = deliveriesInWeek(rows, today, week),
    returns = deliveriesInWeek(pickups, today, week);
  const deliveries = pickup ? returns : outbound;

  const [opened, setOpened] = useState(false),
    [reload, setReload] = useState(0);
  const [completions, setCompletions] = useState<Record<string, DeliveryCompletion>>({});
  const [loadedFor, setLoadedFor] = useState(""),
    [loadError, setLoadError] = useState("");
  const [pending, setPending] = useState<Set<string>>(new Set()),
    [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const rangeKey = `${business}:${monday}:${friday}`,
    ready = loadedFor === rangeKey && !loadError;
  const direction = pickup ? "pickup" : "delivery",
    trackingKey = rangeKey + direction;
  const [tracking, setTracking] = useState<Record<string, DeliveryTracking>>({}),
    [trackingFor, setTrackingFor] = useState(""),
    [trackingError, setTrackingError] = useState("");
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    setTrackingFor("");
    setTrackingError("");
    const params = new URLSearchParams({ business, from: monday, to: friday, tracking: "1", direction });
    fetch(`${endpoint}?${params}`, {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
    })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw Error(body.error);
        if (!body.tracking || typeof body.tracking !== "object") throw Error("配送情報を取得できませんでした");
        if (!controller.signal.aborted) {
          setTracking(body.tracking);
          setTrackingFor(trackingKey);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setTrackingError(
            error.name === "TimeoutError"
              ? "配送情報の取得に時間がかかっています。再度お試しください。"
              : error.message || "配送情報を取得できませんでした",
          );
      });
    return () => controller.abort();
  }, [opened, business, monday, friday, reload, trackingKey, direction, endpoint]);
  const [autoError, setAutoError] = useState(""),
    [autoBusy, setAutoBusy] = useState(false);
  useEffect(() => {
    if (!opened || !ready || pickup) return;
    const controller = new AbortController();
    async function check() {
      if (document.visibilityState === "hidden") return;
      setAutoBusy(true);
      setAutoError("");
      try {
        const r = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ business, from: monday, to: friday }),
          signal: controller.signal,
        });
        const body = await r.json();
        if (!r.ok || !Array.isArray(body.completions))
          throw Error("配送の自動確認を完了できませんでした。手動でも確認できます。");
        if (!controller.signal.aborted)
          setCompletions((previous) => mergeDeliveryCompletions(previous, body.completions));
      } catch (error) {
        if (!controller.signal.aborted)
          setAutoError(error instanceof Error ? error.message : "配送状況を確認できませんでした");
      } finally {
        if (!controller.signal.aborted) setAutoBusy(false);
      }
    }
    void check();
    const interval = window.setInterval(() => void check(), 15 * 60 * 1000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [opened, ready, business, monday, friday, reload, pickup, endpoint]);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const incomplete = incompleteDeliveries(deliveries, completions);
  const visible = onlyOpen ? (ready ? incomplete : []) : deliveries;
  function filter(open: boolean) {
    setOnlyOpen(open);
    list.current?.scrollTo({ top: 0 });
  }
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    setLoadedFor("");
    setLoadError("");
    const params = new URLSearchParams({ business, from: monday, to: friday });
    fetch(`${endpoint}?${params}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw Error(body.error || "完了の記録を確認できませんでした。");
        if (
          !Array.isArray(body.completions) ||
          body.completions.some(
            (c: DeliveryCompletion) => !c || typeof c.key !== "string" || typeof c.completed !== "boolean",
          )
        )
          throw Error("完了の記録を確認できませんでした。");
        if (controller.signal.aborted) return;
        setCompletions(Object.fromEntries(body.completions.map((c: DeliveryCompletion) => [c.key, c])));
        setSaveErrors({});
        setLoadedFor(rangeKey);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setLoadError(error instanceof Error ? error.message : "完了の記録を確認できませんでした。");
      });
    return () => controller.abort();
  }, [opened, business, monday, friday, reload, rangeKey]);
  async function saveCompletion(row: DeliveryRow, completed: boolean, automatic = false) {
    if (!ready || pending.has(row.key)) return;
    setPending((previous) => new Set(previous).add(row.key));
    setSaveErrors((previous) => ({ ...previous, [row.key]: "" }));
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ business, key: row.key, completed, automatic }),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.error || "完了状態を保存できませんでした。");
      if (body.completion?.key !== row.key || typeof body.completion?.completed !== "boolean")
        throw Error("保存結果を確認できませんでした。一覧を開き直してください。");
      setCompletions((previous) => mergeDeliveryCompletions(previous, [body.completion]));
      if (automatic) setReload((v) => v + 1);
    } catch (error) {
      setSaveErrors((previous) => ({
        ...previous,
        [row.key]: error instanceof Error ? error.message : "保存できませんでした。再度お試しください。",
      }));
    } finally {
      setPending((previous) => {
        const next = new Set(previous);
        next.delete(row.key);
        return next;
      });
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setWeek(0);
          setPickup(false);
          setOnlyOpen(false);
          setLoadedFor("");
          setOpened(true);
          dialog.current?.showModal();
          list.current?.scrollTo({ top: 0 });
        }}
        className="inventory-action"
      >
        <svg
          aria-hidden="true"
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 3v4M17 3v4M3 11h18M8 15h3M8 18h7" />
        </svg>
        今週の納品・集荷予定
        <span className="inventory-action-count">
          {deliveriesInWeek(rows, today).length + deliveriesInWeek(pickups, today).length}件
        </span>
      </button>
      <dialog
        ref={dialog}
        onClose={() => setOpened(false)}
        aria-labelledby="weekly-delivery-title"
        className="inventory-list-dialog inventory-stable-list max-w-xl"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const r = e.currentTarget.getBoundingClientRect();
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
              e.currentTarget.close();
          }
        }}
      >
        <div className="inventory-list-header">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="weekly-delivery-title" className="text-base font-semibold">
                  {week === 0 ? "今週" : week === 1 ? "来週" : "週間"}の納品・集荷予定
                </h2>
                <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                  全コンテンツ
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {monday.slice(0, 4)}年{" "}
                <span className="whitespace-nowrap">
                  {dateLabel(monday)}（月）〜 {dateLabel(friday)}（金）
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs hover:bg-slate-50"
            >
              閉じる
            </button>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setWeek((w) => w - 1)}
                className="rounded-lg border px-3 py-1.5 text-xs hover:bg-slate-50"
              >
                前の週
              </button>
              <button
                type="button"
                disabled={week === 0}
                onClick={() => setWeek(0)}
                className="rounded-lg border px-3 py-1.5 text-xs hover:bg-slate-50 disabled:opacity-40"
              >
                今週
              </button>
            </div>
            <button
              type="button"
              onClick={() => setWeek((w) => w + 1)}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              次の週分を表示 →
            </button>
          </div>
          <div className="weekly-directions" role="group" aria-label="予定の種類">
            {([false, true] as const).map((isPickup) => (
              <button
                key={String(isPickup)}
                type="button"
                aria-pressed={pickup === isPickup}
                onClick={() => {
                  setPickup(isPickup);
                  list.current?.scrollTo({ top: 0 });
                }}
              >
                {isPickup ? "集荷" : "納品"} <span>{(isPickup ? returns : outbound).length}件</span>
              </button>
            ))}
          </div>
          <div role="group" aria-label={label + "状況で絞り込み"} className="delivery-filter">
            <button type="button" aria-pressed={!onlyOpen} onClick={() => filter(false)}>
              すべて <span>{deliveries.length}件</span>
            </button>
            <button type="button" aria-pressed={onlyOpen} onClick={() => filter(true)}>
              未完了のみ <span>{ready ? incomplete.length + "件" : "—"}</span>
            </button>
          </div>
        </div>
        <div key={trackingKey} ref={list} aria-live="polite" className="inventory-list-body bg-slate-50/70">
          <div className="mb-3 flex items-center justify-between gap-3 text-xs text-slate-500">
            <span>配送管理の伝票を優先して表示</span>
            <button
              type="button"
              onClick={() => setReload((v) => v + 1)}
              className="min-h-9 shrink-0 rounded-lg border bg-white px-3 text-indigo-700"
            >
              最新情報を取得
            </button>
          </div>
          <p className="mb-3 text-[11px] leading-6 text-slate-500">
            {pickup ? (
              "集荷が済んだら「集荷完了」にチェックしてください。納品の完了記録とは別に保存されます。"
            ) : (
              <>
                西濃運輸は30分ごとに配達状況を自動確認。配達済みと確認できた案件を完了にします。
                {autoBusy ? " 確認中…" : ""}
              </>
            )}
          </p>
          {!pickup && autoError && (
            <p role="status" className="mb-3 text-xs text-amber-800">
              {autoError}
            </p>
          )}
          {trackingError && (
            <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-900">
              {trackingError} 「最新情報を取得」から再度お試しください。
            </p>
          )}
          <p className="mb-3 text-xs text-slate-500">
            {ready
              ? `${label}予定 ${deliveries.length}件 · 完了 ${deliveries.length - incomplete.length}件`
              : loadError
                ? ""
                : "完了の記録を確認中…"}
          </p>
          {loadError && (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-6 text-rose-800"
            >
              <p>{loadError}</p>
              <button
                type="button"
                onClick={() => {
                  setLoadedFor("");
                  setReload((value) => value + 1);
                }}
                className="mt-2 rounded-lg border border-rose-200 bg-white px-3 py-2 font-medium"
              >
                再読み込み
              </button>
            </div>
          )}
          {!deliveries.length ? (
            <p className="rounded-xl border border-dashed bg-white px-4 py-8 text-center text-sm text-slate-500">
              この週の月〜金に{label}予定はありません。
            </p>
          ) : onlyOpen && !ready ? null : !visible.length ? (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-8 text-center text-sm font-semibold text-emerald-800">
              この週の{label}はすべて完了しました。
            </p>
          ) : (
            <ul className="space-y-3">
              {visible.map((row) => (
                <li
                  key={row.key}
                  data-delivered={ready && !!completions[row.key]?.completed}
                  className="inventory-case-card"
                >
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <h3 className="min-w-0 break-words text-sm font-semibold leading-6">
                      {row.managementNo ? (
                        <span>{row.managementNo}</span>
                      ) : (
                        <span className="text-red-600">未記載</span>
                      )}
                      <span className="mx-1 text-slate-400">：</span>
                      {row.store || "店舗名未記載"}
                    </h3>
                    <span className="shrink-0 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
                      {dateLabel(row.date)}（{"日月火水木金土"[new Date(`${row.date}T00:00:00Z`).getUTCDay()]}）
                      {label}
                    </span>
                  </div>
                  <dl className="space-y-2 text-xs">
                    <div className="flex gap-3">
                      <dt className="w-16 shrink-0 text-slate-500">コンテンツ</dt>
                      <dd className="flex flex-wrap gap-1.5">
                        {row.contents.map((c) => (
                          <span key={c.name} className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">
                            {c.name}
                            {c.quantity > 1 ? ` × ${c.quantity}台` : ""}
                          </span>
                        ))}
                      </dd>
                    </div>
                    <div className="flex gap-3">
                      <dt className="w-16 shrink-0 text-slate-500">担当者</dt>
                      <dd className="py-0.5 text-slate-700">{row.staff.join("・") || "未記載"}</dd>
                    </div>
                  </dl>
                  <DeliveryTrackingFields
                    pickup={pickup}
                    value={trackingFor === trackingKey ? tracking[row.managementNo] : undefined}
                    loading={trackingFor !== trackingKey && !trackingError}
                    error={!!trackingError}
                    numbered={!!row.managementNo}
                  />
                  <div className="inventory-delivery-progress mt-3 border-t border-slate-100 pt-2">
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        aria-label={`${row.managementNo || "管理番号未記載"} ${row.store || "店舗名未記載"}の${completionLabel}`}
                        checked={ready && !!completions[row.key]?.completed}
                        disabled={!ready || pending.has(row.key)}
                        onChange={(event) => void saveCompletion(row, event.target.checked)}
                        className="h-5 w-5 shrink-0 accent-emerald-600 disabled:opacity-40"
                      />
                      <span>{pending.has(row.key) ? "保存中…" : completionLabel}</span>
                      {ready && completions[row.key]?.completedAt && (
                        <time
                          dateTime={completions[row.key].completedAt!}
                          className="ml-auto text-[10px] font-normal text-slate-500"
                        >
                          {new Date(completions[row.key].completedAt!).toLocaleString("ja-JP", {
                            timeZone: "Asia/Tokyo",
                            month: "numeric",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          に記録
                        </time>
                      )}
                    </label>
                    {ready && completions[row.key]?.source === "seino" && completions[row.key]?.completed && (
                      <p className="text-[11px] text-emerald-700">西濃運輸の配達済み情報で自動確認</p>
                    )}
                    {!pickup &&
                      ready &&
                      completions[row.key]?.autoDisabled &&
                      !completions[row.key]?.completed && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span>手動設定を優先しています</span>
                          <button
                            type="button"
                            disabled={pending.has(row.key)}
                            onClick={() => void saveCompletion(row, !!completions[row.key]?.completed, true)}
                            className="min-h-9 rounded-lg border bg-white px-2 text-indigo-700"
                          >
                            自動確認に戻す
                          </button>
                        </div>
                      )}
                    {ready &&
                      !completions[row.key]?.completed &&
                      !completions[row.key]?.autoDisabled &&
                      completions[row.key]?.autoStatus && (
                        <p className="text-[11px] text-slate-500">
                          自動確認：{completions[row.key].autoStatus}
                        </p>
                      )}
                    {saveErrors[row.key] && (
                      <p role="alert" className="mt-1 text-xs leading-6 text-rose-700">
                        {saveErrors[row.key]}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </dialog>
    </>
  );
}

function DeliveryTrackingFields({
  pickup,
  value,
  loading,
  error,
  numbered,
}: {
  pickup: boolean;
  value?: DeliveryTracking;
  loading: boolean;
  error: boolean;
  numbered: boolean;
}) {
  return (
    <section
      aria-label={pickup ? "集荷伝票" : "配送伝票"}
      className="mt-3 rounded-lg border border-slate-200 bg-white/80 p-3 text-xs leading-6"
    >
      {!numbered ? (
        <p className="text-slate-500">本登録後に{pickup ? "集荷" : "配送"}伝票を表示します</p>
      ) : error ? (
        <p className="text-amber-800">伝票情報を確認できませんでした</p>
      ) : loading ? (
        <p className="text-slate-500">伝票情報を確認中…</p>
      ) : value?.ambiguous ? (
        <p className="text-amber-800">kintoneに同じ管理番号が複数あります。伝票情報を確認してください。</p>
      ) : (
        <dl className="space-y-1">
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-slate-500">{pickup ? "集荷" : "配送"}業者</dt>
            <dd>{value?.carrier || "未入力"}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-slate-500">追跡番号</dt>
            <dd className="min-w-0 break-all font-medium">
              {value?.number || "未入力"}
              {value?.url && (
                <a
                  href={value.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-2 inline-flex min-h-9 items-center text-indigo-700 underline"
                >
                  {pickup ? "集荷" : "配送"}状況を見る ↗
                </a>
              )}
            </dd>
          </div>
          {!value && <div className="text-slate-500">該当の伝票を確認できませんでした</div>}
        </dl>
      )}
    </section>
  );
}
