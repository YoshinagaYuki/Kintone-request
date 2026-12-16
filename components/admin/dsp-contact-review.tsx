"use client";

import { useState, useEffect, useMemo } from "react";
import type { ContactReview } from "@/lib/dsp/contact-review";
import { reviewWindow } from "@/lib/dsp/review-window";
import { DSP_BRANDS, DSP_LABELS, dspDate } from "@/lib/dsp/shared";

type Report = { today: string; rows: ContactReview[]; conflicts: number; editable: string[] };
const link =
  "font-semibold text-indigo-700 underline decoration-indigo-200 underline-offset-4 hover:decoration-indigo-700";

export function DspContactReview() {
  const [report, setReport] = useState<Report>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [past, setPast] = useState(false);
  const [filter, setFilter] = useState<"mail" | "address" | "all">("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const task = new AbortController();
    setLoading(true);
    setError(false);
    fetch("/api/admin/dsp/contacts", { cache: "no-store", signal: task.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data: Report = await response.json();
        if (!task.signal.aborted) setReport(data);
      })
      .catch(() => {
        if (!task.signal.aborted) {
          setReport(undefined);
          setError(true);
        }
      })
      .finally(() => {
        if (!task.signal.aborted) setLoading(false);
      });
    return () => task.abort();
  }, [refresh]);
  const summary = useMemo(
    () => (report ? reviewWindow(report.rows, report.today, past) : null),
    [report, past],
  );
  const result =
    summary?.issues.filter(
      (row) =>
        row.number.includes(query.trim().normalize("NFKC")) &&
        (filter === "mail"
          ? row.mail !== "ready"
          : filter === "address"
            ? row.legs.some((l) => l.missing)
            : true),
    ) ?? [];
  return (
    <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50 text-sm">
      <summary className="cursor-pointer rounded-xl p-3 text-slate-800 hover:bg-slate-100">
        <strong>連絡先の確認</strong>
        <span className="ml-2 text-xs text-slate-600">{past ? "全期間" : "本日以降"}</span>
        <span aria-live="polite" className="mt-1 block text-xs leading-5 text-slate-600">
          {error ? (
            "確認できませんでした。開いて再読み込みしてください。"
          ) : !summary ? (
            "確認中…"
          ) : (
            <>
              対象 {summary.total}件　
              <span className={summary.missing ? "font-semibold text-amber-800" : ""}>
                メール宛先の確認 {summary.missing}件
              </span>
              　配送・集荷情報の不足 {summary.incomplete}件
            </>
          )}
        </span>
      </summary>
      <div className="space-y-3 border-t border-slate-200 p-3">
        <p className="text-xs leading-5 text-slate-600">
          伝票番号連絡先は任意です。Toが空欄の場合や、To・CCに入力不備がある場合はメールを送りません。申請者のメールアドレスへの代替送信はありません。
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <label className="flex min-h-9 items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={past}
              onChange={(e) => setPast(e.target.checked)}
            />
            過去の納品・集荷も含める
          </label>
          <button
            type="button"
            disabled={loading}
            className={link + " ml-auto min-h-9"}
            onClick={() => setRefresh((n) => n + 1)}
          >
            {loading ? "確認中…" : "再読み込み"}
          </button>
        </div>
        {!!report?.conflicts && (
          <p className="text-xs text-amber-800">
            管理番号の重複がある{report.conflicts}件は集計から除外しています。
          </p>
        )}
        {!!summary?.issues.length && (
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="確認項目"
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
              className="min-h-10 rounded-lg border bg-white px-2"
            >
              <option value="all">確認が必要なすべての案件</option>
              <option value="mail">メール宛先の確認</option>
              <option value="address">配送・集荷情報の不足</option>
            </select>
            <input
              type="search"
              aria-label="管理番号で検索"
              placeholder="管理番号で検索"
              inputMode="numeric"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-h-10 w-36 min-w-0 flex-auto rounded-lg border bg-white px-3"
            />
          </div>
        )}
        {summary &&
          (result.length ? (
            <ul className="max-h-80 divide-y overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white">
              {result.map((r) => {
                const detail = `/admin/requests/${encodeURIComponent(r.requestId)}`;
                const target = detail + "/edit";
                const canEdit = report?.editable.includes(r.business);
                return (
                  <li className="space-y-1.5 p-3 text-xs" key={r.id}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <strong className="text-sm">管理番号 {r.number}</strong>
                      <span className="text-slate-600">{DSP_BRANDS[r.business]}</span>
                      <span className="text-slate-500">
                        {r.legs
                          .map(
                            (l) =>
                              DSP_LABELS[l.kind] +
                              " " +
                              (l.dates.map((d) => dspDate(d, true)).join("・") || "日付未定"),
                          )
                          .join(" ／ ")}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4">
                      {!canEdit && (
                        <>
                          <span className="text-slate-600">
                            {[
                              r.mail !== "ready" &&
                                (r.mail === "missing" ? "伝票番号連絡先が未入力" : "To・CCを要確認"),
                              ...r.legs
                                .filter((l) => l.missing)
                                .map((l) => DSP_LABELS[l.kind] + "の" + l.missing + "が未入力"),
                            ]
                              .filter(Boolean)
                              .join(" ／ ")}
                          </span>
                          <a
                            href={detail}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={link + " py-2"}
                          >
                            申請詳細を開く（閲覧のみ） ↗
                          </a>
                        </>
                      )}
                      {canEdit && r.mail !== "ready" && (
                        <a
                          href={target + "#tracking-contact"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={link + " py-2"}
                        >
                          {r.mail === "missing" ? "伝票番号連絡先を入力" : "To・CCの形式を確認"} ↗
                        </a>
                      )}
                      {canEdit &&
                        r.legs
                          .filter((l) => l.missing)
                          .map((l) => (
                            <a
                              key={l.kind}
                              href={target + "#" + l.kind + "-information"}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={link + " py-2"}
                            >
                              {DSP_LABELS[l.kind]}の{l.missing}を確認 ↗
                            </a>
                          ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p role="status" className="text-sm text-slate-600">
              {summary.issues.length
                ? "一致する案件はありません。"
                : "この期間に確認が必要な案件はありません。"}
            </p>
          ))}
      </div>
    </details>
  );
}
