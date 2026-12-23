"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CapacityItem } from "@/lib/inventory/availability";
import type { InventoryRecord } from "@/lib/inventory/model";
import { unitStart, stockOn } from "@/lib/inventory/board";
import type { Repair } from "@/lib/inventory/repairs";

export function RepairManager({
  items,
  records,
  version,
  today,
}: {
  items: CapacityItem[];
  records: InventoryRecord[];
  version: number;
  today: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const repairs = useMemo(
    () =>
      records
        .flatMap((r) => (r.booking.repair && items.some((i) => i.id === r.itemId) ? [r.booking.repair] : []))
        .sort((a, b) => a.start_date.localeCompare(b.start_date)),
    [records, items],
  );
  const active = repairs.filter((r) => !r.end_date || r.end_date >= today);
  const [edit, setEdit] = useState<Repair | null>(null);
  const [itemId, setItemId] = useState(items[0].id);
  const [start, setStart] = useState(today);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pending, refresh] = useTransition();
  const item = items.find((i) => i.id === itemId) ?? items[0];
  const total = stockOn(item, start)?.total ?? 0;
  const field = "mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-sm";
  const [revision, setRevision] = useState(0);
  const [editVersion, setEditVersion] = useState(version);
  const reset = (r: Repair | null) => {
    setRevision((n) => n + 1);
    setEditVersion(version);
    setEdit(r);
    setItemId(r?.item_id ?? items[0].id);
    setStart(r?.start_date ?? today);
    setError("");
    dialog.current?.showModal();
    dialog.current?.scrollTo(0, 0);
  };
  useEffect(() => {
    function open(e: Event) {
      const r = repairs.find((r) => r.id === (e as CustomEvent).detail);
      if (r) reset(r);
    }
    window.addEventListener("inventory-repair", open);
    return () => window.removeEventListener("inventory-repair", open);
  }, [repairs, items, today, version]);
  async function save(form: HTMLFormElement, action = "save") {
    if (saving) return;
    if (
      action === "release" &&
      !confirm(item.name + " " + edit?.unit_number + "号機の貸出停止を解除しますか？")
    )
      return;
    if (
      action === "delete" &&
      (!edit ||
        !confirm(
          `${item.name} ${edit.unit_number}号機の修理登録（${edit.start_date} 〜 ${edit.end_date ?? "終了日未定"}）を全期間削除しますか？\nこの登録の赤い帯が消えます。ほかの予定は変更されません。`,
        ))
    )
      return;
    const f = new FormData(form);
    setSaving(true);
    setError("");
    try {
      const result = await fetch("/api/admin/inventory/repairs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: editVersion,
          id: edit?.id,
          action,
          item_id: item.id,
          original_unit_number: edit?.unit_number,
          unit_number: action === "save" ? Number(f.get("unit")) : edit?.unit_number,
          start_date: start,
          end_date: f.get("end"),
          note: f.get("note"),
        }),
      });
      const data = await result.json();
      if (!result.ok || !data.ok) {
        setError(data.error || "保存できませんでした");
        return;
      }
      dialog.current?.close();
      refresh(() => router.refresh());
    } catch {
      setError("通信できませんでした。画面を更新して登録状況を確認してください。");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => reset(null)}
        className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 font-semibold text-rose-800 hover:bg-rose-100"
      >
        故障・修理{active.length ? " " + active.length + "件" : ""}
      </button>
      <dialog
        ref={dialog}
        aria-label="故障・修理"
        onCancel={(e) => {
          if (saving) e.preventDefault();
        }}
        className="fixed inset-0 m-auto max-h-[92dvh] w-[min(94vw,32rem)] overflow-y-auto rounded-2xl bg-white text-left text-sm text-slate-800 shadow-xl backdrop:bg-slate-950/40"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-5 py-4">
          <h2 className="text-lg font-bold">故障・修理を{edit ? "変更" : "登録"}</h2>
          <button
            type="button"
            disabled={saving}
            className="rounded-lg border px-3 py-2"
            onClick={() => dialog.current?.close()}
          >
            閉じる
          </button>
        </div>
        <form
          key={revision}
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            save(e.currentTarget);
          }}
        >
          <div className="grid grid-cols-[2fr_1fr] gap-3">
            <label>
              商品
              <select
                className={field}
                disabled={!!edit || items.length === 1}
                value={itemId}
                onChange={(e) => setItemId(e.target.value)}
              >
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              機器番号
              <select
                key={item.id}
                required
                disabled={saving}
                name="unit"
                className={field}
                defaultValue={edit?.unit_number ?? ""}
              >
                <option value="">選択</option>
                {Array.from({ length: total }, (_, i) => unitStart(item) + i).map((n) => (
                  <option key={n} value={n}>
                    {n}号機
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="min-w-0">
              停止開始日
              <input
                required
                type="date"
                className={field}
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label className="min-w-0">
              終了日（任意）
              <input
                type="date"
                name="end"
                className={field}
                min={start}
                defaultValue={edit?.end_date ?? ""}
              />
            </label>
          </div>
          <p className="rounded-lg bg-rose-50 p-3 text-xs leading-5 text-rose-900">
            終了日の翌日から貸出できます。終了日が未定の場合は空欄にしてください。既存の予約は移動しません。
          </p>
          <label className="block">
            修理メモ（任意）
            <textarea
              className={field}
              rows={2}
              name="note"
              maxLength={200}
              defaultValue={edit?.note}
              placeholder="故障箇所や修理先など"
            />
          </label>
          {error && (
            <p role="alert" className="text-rose-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              disabled={saving || (!total && !edit)}
              className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {edit ? "変更を保存" : "貸出停止を登録"}
            </button>
            {edit && edit.start_date < today && (!edit.end_date || edit.end_date >= today) && (
              <button
                type="button"
                disabled={saving}
                onClick={(e) => save(e.currentTarget.form!, "release")}
                className="rounded-lg border border-emerald-300 px-3 py-2 font-semibold text-emerald-800"
              >
                本日から貸出を再開（昨日までの履歴は残す）
              </button>
            )}
            {edit && (
              <button type="button" disabled={saving} onClick={() => reset(null)} className="p-2">
                新規登録へ
              </button>
            )}
          </div>
          {edit && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <p className="text-xs text-slate-600">誤登録の場合は、過去の期間も含めて削除できます。</p>
              <button
                type="button"
                disabled={saving}
                onClick={(e) => save(e.currentTarget.form!, "delete")}
                className="rounded-lg border border-rose-300 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-50"
              >
                修理登録を削除
              </button>
            </div>
          )}
          {!total && !edit && <p>開始日時点の在庫数を設定してください。</p>}
        </form>
        <section className="border-t bg-slate-50 p-5">
          <h3 className="mb-2 font-bold">修理中・停止予定（{active.length}件）</h3>
          {active.map((r) => (
            <button
              type="button"
              disabled={saving}
              onClick={() => reset(r)}
              key={r.id}
              className="mb-2 block w-full rounded-xl border bg-white p-3 text-left hover:border-indigo-400"
            >
              <span className="float-right text-indigo-700">変更</span>
              <b>
                {items.find((i) => i.id === r.item_id)?.name} {r.unit_number}号機
              </b>
              <span className="mt-1 block text-xs text-rose-800">
                {r.start_date > today ? "予定" : "停止中"}　{r.start_date} ～ {r.end_date || "未定"}
              </span>
              <span className="block break-words text-xs">{r.note}</span>
            </button>
          ))}
        </section>
      </dialog>
    </>
  );
}
