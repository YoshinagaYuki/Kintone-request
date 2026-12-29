"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { RequestListRow, Arrangements, Arrangement } from "@/lib/request-board";
import { RequestProgressBadge } from "./request-progress-badge";
import { InventoryTransportIcon } from "./inventory-transport-icon";
import { BoardIcon } from "./board-icon";
import { useRequestArrangements } from "./use-request-arrangements";

const dateTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
function submitted(iso: string) {
  return iso && Number.isFinite(Date.parse(iso)) ? dateTime.format(new Date(iso)) : "日時未設定";
}
function requestName(row: RequestListRow) {
  return row.store_name?.trim() || row.applicant_name?.trim() || row.form_type_name;
}
const stateLabels: Record<Arrangement, string> = {
  arranged: "手配済み",
  missing: "未手配",
  none: "手配不要",
  unknown: "要確認",
  restricted: "閲覧不可",
};
function Dispatch({ row, states }: { row: RequestListRow; states?: Arrangements }) {
  if (row.status !== "registered" || !row.management_no) {
    return (
      <span className="rb-before">
        {row.status === "rejected" ? "差戻し中" : row.status === "pending" ? "承認前" : "登録待ち"}
      </span>
    );
  }
  if (!states) return <span className="rb-loading">伝票を確認中…</span>;
  return (
    <>
      {(["delivery", "pickup"] as const).map((kind) => {
        const state = states?.[kind] ?? "unknown";
        const name = kind === "delivery" ? "配送" : "集荷";
        return (
          <span
            key={kind}
            className="rb-leg"
            data-state={state}
            data-kind={kind}
            title={
              state === "arranged"
                ? "追跡番号が登録されています"
                : state === "missing"
                  ? "追跡番号が未登録です"
                  : state === "unknown"
                    ? "伝票を確認できません。詳細を確認してください。"
                    : undefined
            }
          >
            <InventoryTransportIcon kind={kind} size={15} />
            {name}
            {stateLabels[state]}
            {state === "arranged" && <BoardIcon name="check" size={13} />}
          </span>
        );
      })}
    </>
  );
}

type RecordProps = {
  row: RequestListRow;
  states?: Arrangements;
  selected: boolean;
  busy: boolean;
  toggle: (id: string) => void;
  remove: (row: RequestListRow) => void;
  copy: (number: string) => void;
};
const RequestRecord = memo(function RequestRecord({
  row,
  states,
  selected,
  busy,
  toggle,
  remove,
  copy,
}: RecordProps) {
  const name = requestName(row);
  const number = row.management_no;
  const applicant = row.applicant_name?.trim() || row.applicant_email?.trim();
  const href = "/admin/requests/" + row.id;
  return (
    <li className="rb-record" data-selected={selected} data-status={row.status} data-brand={row.brand}>
      <label className="rb-select">
        <input
          data-live-filter=""
          type="checkbox"
          checked={selected}
          disabled={busy}
          onChange={() => toggle(row.id)}
          aria-label={name + "を選択"}
        />
      </label>
      <div className="rb-identity">
        {number ? (
          <button
            className="rb-number"
            type="button"
            aria-label={"管理番号 " + number + " をコピー"}
            title="管理番号をコピー"
            onClick={() => copy(number)}
          >
            {number}
            <BoardIcon name="copy" size={14} />
          </button>
        ) : (
          <span className="rb-unissued">未発番</span>
        )}
        <span className="rb-brand">{row.form_type_name}</span>
      </div>
      <div className="rb-item">
        <h2>{name}</h2>
        <div className="rb-contents">
          {row.contents.length
            ? row.contents.map((item, i) => <span key={i}>{item}</span>)
            : "コンテンツ未設定"}
        </div>
      </div>
      <div className="rb-people">
        <strong>
          <BoardIcon name="person" size={15} />
          <span className="rb-caption">担当</span>
          {row.staff_name?.trim() || "担当未設定"}
        </strong>
        <span title={row.applicant_email ?? undefined}>入力　{applicant || "未設定"}</span>
      </div>
      <div className="rb-dates">
        <span className="rb-caption">
          <BoardIcon name="calendar" size={15} />
          利用期間
        </span>
        <span className="rb-period">
          {row.period.map((day, i) => (
            <span key={i}>
              {i > 0 && "〜 "}
              {day}
            </span>
          ))}
        </span>
      </div>
      <div className="rb-progress">
        <RequestProgressBadge status={row.status} review={row.staff_review_state ?? undefined} />
        <time dateTime={row.created_at}>
          <span className="rb-caption">申請　</span>
          {submitted(row.created_at)}
        </time>
      </div>
      <div className="rb-logistics">
        <Dispatch row={row} states={states} />
      </div>
      <div className="rb-actions">
        <Link
          href={href}
          prefetch={false}
          aria-label={name + "の詳細"}
          className="rb-details"
          onKeyDown={(e) => {
            if (e.key === " ") {
              e.preventDefault();
              e.currentTarget.click();
            }
          }}
        >
          {row.status === "pending" ? "確認" : "詳細"}
          <BoardIcon name="right" size={14} />
        </Link>
        <button
          type="button"
          title="ゴミ箱へ移動"
          aria-label={name + "を削除"}
          disabled={busy}
          className="rb-delete"
          onClick={() => remove(row)}
        >
          <BoardIcon name="trash" size={15} />
          <span>削除</span>
        </button>
      </div>
    </li>
  );
});

export function RequestsList({
  rows,
  offset,
  total,
}: {
  rows: RequestListRow[];
  offset: number;
  total: number;
}) {
  const router = useRouter();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; trash?: boolean; error?: boolean } | null>(null);
  const all = useRef<HTMLInputElement>(null);
  const selected = useMemo(() => rows.filter((r) => checked.has(r.id)).map((r) => r.id), [rows, checked]);
  const allSelected = selected.length === rows.length;
  const { states, stale, refresh, refreshing, enabled } = useRequestArrangements(rows);
  useEffect(() => {
    if (all.current) all.current.indeterminate = selected.length > 0 && !allSelected;
  }, [selected, allSelected]);
  useEffect(() => {
    if (!toast || toast.error) return;
    const timeout = setTimeout(() => setToast(null), toast.trash ? 6500 : 2200);
    return () => clearTimeout(timeout);
  }, [toast]);
  const toggle = useCallback(
    (id: string) =>
      setChecked((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const copy = useCallback(async (number: string) => {
    try {
      await navigator.clipboard.writeText(number);
      setToast({ text: "管理番号 " + number + " をコピーしました" });
    } catch {
      setToast({ text: "コピーできませんでした。管理番号は " + number + " です。", error: true });
    }
  }, []);
  const moveToTrash = useCallback(
    async (targets: string[], row?: RequestListRow) => {
      if (!targets.length || busy) return;
      const target = row
        ? [
            requestName(row),
            row.form_type_name,
            submitted(row.created_at),
            row.management_no && "管理番号 " + row.management_no,
          ]
            .filter(Boolean)
            .join("　")
        : "選択した申請 " + targets.length + "件";
      if (
        !window.confirm(
          target +
            "\n\nこの申請をゴミ箱に移動しますか？ 後から復元できます。\n案件のキャンセルや配送の取り消しは行いません。",
        )
      )
        return;
      setBusy(true);
      setToast(null);
      try {
        const res = await fetch("/api/admin/requests", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: targets }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.ok || body.deleted !== targets.length) {
          setToast({ text: body?.error ?? "削除に失敗しました", error: true });
          return;
        }
        setToast({
          text:
            (row ? "「" + requestName(row) + "」" : targets.length + "件の申請") + "をゴミ箱に移動しました",
          trash: true,
        });
        setChecked((prev) => new Set([...prev].filter((id) => !targets.includes(id))));
        router.refresh();
      } catch {
        setToast({ text: "通信エラーが発生しました", error: true });
      } finally {
        setBusy(false);
      }
    },
    [router, busy],
  );
  const remove = useCallback((row: RequestListRow) => void moveToTrash([row.id], row), [moveToTrash]);
  return (
    <>
      <div className="rb-toolbar">
        <label className="rb-all">
          <input
            ref={all}
            data-live-filter=""
            type="checkbox"
            disabled={busy}
            checked={allSelected}
            onChange={() => setChecked(new Set(allSelected ? [] : rows.map((r) => r.id)))}
          />
          このページを全選択
        </label>
        {selected.length > 0 ? (
          <button type="button" className="rb-bulk" disabled={busy} onClick={() => moveToTrash(selected)}>
            選択した{selected.length}件を削除
          </button>
        ) : (
          <span className="rb-range">
            {offset + 1}〜{offset + rows.length}件 / 全{total}件
          </span>
        )}
        {enabled && (
          <button
            type="button"
            className="rb-refresh"
            onClick={refresh}
            disabled={refreshing}
            title="手配状況は自動で更新されます"
          >
            <BoardIcon name="refresh" size={14} />
            {refreshing ? "更新中…" : "手配状況を更新"}
          </button>
        )}
      </div>
      {stale && (
        <p role="status" className="rb-alert">
          一部の伝票を取得できませんでした。保存済みの状況を表示しています。時間をおいて更新してください。
        </p>
      )}
      <div className="rb-list">
        <div className="rb-columns" aria-hidden="true">
          <span />
          <span>管理番号</span>
          <span>案件名・コンテンツ</span>
          <span>担当者・入力者</span>
          <span>利用期間</span>
          <span>承認状況・申請日時</span>
          <span>配送・集荷</span>
          <span />
        </div>
        <ul aria-label="申請一覧">
          {rows.map((row) => (
            <RequestRecord
              key={row.id}
              row={row}
              states={states[row.id]}
              selected={checked.has(row.id)}
              busy={busy}
              toggle={toggle}
              remove={remove}
              copy={copy}
            />
          ))}
        </ul>
      </div>
      {toast && (
        <div className="rb-toast" role={toast.error ? "alert" : "status"}>
          {toast.text}
          {toast.trash && (
            <Link href="/admin/requests/trash" prefetch={false}>
              ゴミ箱を見る
            </Link>
          )}
          <button type="button" onClick={() => setToast(null)}>
            閉じる
          </button>
        </div>
      )}
    </>
  );
}
