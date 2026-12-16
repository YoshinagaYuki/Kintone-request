"use client";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  DSP_BRANDS,
  compareDsp,
  dspToday,
  dspDate,
  visibleRow,
  normalized,
  searchDsp,
  type DspList,
  type DspCase,
  type DspFilter,
  type DspSortState,
} from "@/lib/dsp/shared";
import { Icon, MessagePopup } from "./ui";
import { CalendarBoard, CaseTable } from "./board";
import { ShipmentDetail } from "./detail";
import { dspCsv } from "@/lib/dsp/csv";

const filters: Record<DspFilter, string> = {
  all: "すべて",
  untracked: "伝票未入力",
  delivery: "納品あり",
  pickup: "集荷あり",
  messages: "伝言あり",
};
const pageSize = 40;
const unavailable = "共有URLが無効です。管理者から受け取ったURLを、末尾まで含めて開いてください。";

// Keep the bearer capability in the URL fragment. It is not sent with page
// navigation, request paths or referrers. Never persist shipments in storage.
async function fetchDsp(body?: unknown, signal?: AbortSignal, tag?: string) {
  const token = window.location.hash.slice(1);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw Object.assign(Error(unavailable), { status: 403 });
  const res = await fetch("/api/dsp", {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(tag && !body ? { "If-None-Match": tag } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: signal ?? AbortSignal.timeout(65000),
  });
  if (res.ok || (tag && res.status === 304)) return res;
  const data = await res.json().catch(() => ({}));
  throw Object.assign(Error(data.error || "取得できませんでした。"), { status: res.status });
}
function csvDownload(rows: DspCase[], date: string) {
  const blob = new Blob([dspCsv(rows)], { type: "text/csv;charset=utf-8" });
  const href = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = href;
  a.download = `配送管理_${date}_${rows.length}件.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

export function DspPortal() {
  const [data, setData] = useState<DspList | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const [calendar, setCalendar] = useState(false),
    [month, setMonth] = useState(() => dspToday().slice(0, 7));
  const [selected, setSelected] = useState<DspCase | null>(null),
    [messages, setMessages] = useState(false);
  const [query, setQuery] = useState(""),
    [brand, setBrand] = useState(""),
    [filter, setFilter] = useState<DspFilter>("all"),
    [date, setDate] = useState("");
  const [sort, setSort] = useState<DspSortState>({ key: "number", ascending: true }),
    [page, setPage] = useState(0);
  const [notice, setNotice] = useState("");
  const search = useDeferredValue(query);
  const controller = useRef<AbortController | null>(null);
  const listTag = useRef("");
  const session = useRef(0);
  const today = dspToday();
  const resetPrivate = useCallback(() => {
    session.current++;
    listTag.current = "";
    setSelected(null);
    setData(null);
    setMessages(false);
    setQuery("");
    setNotice("");
  }, []);
  const load = useCallback(
    async (initial = false) => {
      controller.current?.abort();
      const abort = (controller.current = new AbortController());
      const timeout = window.setTimeout(() => abort.abort("timeout"), 30000);
      setLoading(true);
      setError("");
      setNotice("");
      try {
        const response = await fetchDsp(undefined, abort.signal, initial ? "" : listTag.current);
        if (abort.signal.aborted) return;
        if (response.status === 304) {
          const updated = response.headers.get("X-Dsp-Checked-At") || new Date().toISOString();
          setData((d) => d && { ...d, updated });
          return;
        }
        const result: DspList = await response.json();
        if (abort.signal.aborted) return;
        listTag.current = response.headers.get("ETag") || "";
        setData(result);
        if (initial) setMessages(result.rows.some((r) => r.message));
      } catch (e) {
        if (abort.signal.aborted && abort.signal.reason !== "timeout") return;
        const isAccess = (e as { status?: number }).status === 403;
        if (isAccess) resetPrivate();
        setError(
          isAccess ? (e as Error).message : "最新の情報を読み込めません。接続を確認し、更新してください。",
        );
      } finally {
        clearTimeout(timeout);
        if (controller.current === abort) setLoading(false);
      }
    },
    [resetPrivate],
  );
  useEffect(() => {
    function enter() {
      resetPrivate();
      void load(true);
    }
    enter();
    const show = (e: PageTransitionEvent) => {
      if (e.persisted) enter();
    };
    window.addEventListener("hashchange", enter);
    window.addEventListener("pageshow", show);
    return () => {
      session.current++;
      controller.current?.abort();
      window.removeEventListener("hashchange", enter);
      window.removeEventListener("pageshow", show);
    };
  }, [load, resetPrivate]);
  useEffect(() => {
    // When editing, keep the draft and let the server reject stale writes.
    if (selected || !data) return;
    const refresh = () => {
      if (!document.hidden && Date.now() - Date.parse(data.updated) > 60000) void load();
    };
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 90000);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [data, load, selected]);
  const indexed = useMemo(
    () => data?.rows.map((row) => ({ row, terms: searchDsp(row) })) ?? [],
    [data?.rows],
  );
  const notes = useMemo(
    () =>
      indexed
        .map((i) => i.row)
        .filter((r) => r.message)
        .sort((a, b) => compareDsp(a, b, { key: "number", ascending: false })),
    [indexed],
  );
  const filtered = useMemo(() => {
    const words = search.trim().split(/\s+/).map(normalized).filter(Boolean);
    return indexed
      .filter(
        ({ row, terms }) =>
          (!brand || brand === row.business) &&
          visibleRow(row, filter, calendar ? "" : date) &&
          words.every((word) => terms.includes(word)),
      )
      .map((i) => i.row)
      .sort((a, b) => compareDsp(a, b, sort));
  }, [indexed, brand, search, filter, sort, date, calendar]);
  const output = useMemo(
    () =>
      calendar
        ? filtered.filter((r) =>
            (["delivery", "pickup"] as const).some(
              (k) =>
                ((filter !== "delivery" && filter !== "pickup") || filter === k) &&
                (filter !== "untracked" || !r[k]?.number) &&
                r[k]?.dates.some((v) => v.startsWith(month)),
            ),
          )
        : filtered,
    [calendar, filtered, filter, month],
  );
  const maxPage = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
  const currentPage = Math.min(page, maxPage);
  function reset() {
    setQuery("");
    setBrand("");
    setFilter("all");
    setDate("");
    setPage(0);
  }
  function open(row: DspCase) {
    controller.current?.abort();
    setLoading(false);
    setMessages(false);
    setSelected(row);
  }
  function update(next: DspCase) {
    listTag.current = "";
    setSelected(next);
    setData((d) => (d ? { ...d, rows: d.rows.map((r) => (r.id === next.id ? next : r)) } : null));
  }
  function toggleCalendar(enable: boolean) {
    if (enable && date) setMonth(date.slice(0, 7));
    setDate("");
    setCalendar(enable);
    setPage(0);
  }
  const hasFilter = !!(query || brand || filter !== "all" || date);
  return (
    <main className="ds-root">
      <header className="ds-header">
        <div className="ds-wrap ds-spread ds-line">
          <div className="ds-line">
            <span className="ds-logo">
              <Icon name="truck" size={25} />
            </span>
            <h1>配送管理</h1>
            <span className="ds-header-org">DSP</span>
          </div>
          <div className="ds-line">
            <span className="ds-stamp">
              {data
                ? `${new Date(data.updated).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" })} 更新`
                : ""}
            </span>
            {data && (
              <button
                type="button"
                className="ds-btn ds-refresh"
                disabled={loading}
                onClick={() => void load()}
              >
                <Icon name="refresh" size={16} />
                {loading ? "更新中" : "更新"}
              </button>
            )}
          </div>
        </div>
      </header>
      <div className="ds-wrap ds-content">
        {!data ? (
          <div className="ds-surface ds-empty" role="status">
            <Icon name={error ? "chat" : "truck"} size={28} />
            <p>{error || "配送情報を読み込んでいます…"}</p>
            {error && (
              <button className="ds-btn" type="button" onClick={() => void load(true)}>
                再読み込み
              </button>
            )}
          </div>
        ) : (
          <>
            <section
              className={`ds-notices ds-line ${notes.length ? "has-notes" : ""}`}
              aria-label="伝言機能"
            >
              <span className="ds-message-icon">
                <Icon name="chat" size={20} />
              </span>
              <h2>伝言機能</h2>
              <strong>{notes.length}件</strong>
              <p>
                {notes.length
                  ? `${notes[0].number}　${notes[0].message}`
                  : "現在、共有されている伝言はありません。"}
              </p>
              {notes.length > 0 && (
                <button type="button" className="ds-link" onClick={() => setMessages(true)}>
                  伝言を見る <Icon name="next" size={16} />
                </button>
              )}
            </section>
            {error && (
              <p className="ds-error" role="alert">
                {error}
              </p>
            )}
            {!!data.conflicts && (
              <p className="ds-error" role="alert">
                管理番号の重複により表示できない案件があります。管理者にご確認ください。
              </p>
            )}
            <div className="ds-actions">
              <div className="ds-tabs">
                <button type="button" aria-pressed={!calendar} onClick={() => toggleCalendar(false)}>
                  <Icon name="list" />
                  一覧
                </button>
                <button type="button" aria-pressed={calendar} onClick={() => toggleCalendar(true)}>
                  <Icon name="calendar" />
                  カレンダー
                </button>
              </div>
              <span className="ds-count" aria-live="polite">
                {calendar ? "表示月 " : ""}
                <strong>{output.length}</strong> 件
              </span>
              <button
                className="ds-btn ds-primary ds-download"
                type="button"
                title={calendar ? "表示月の案件をダウンロード" : "絞り込み結果を全ページまとめてダウンロード"}
                disabled={loading || query !== search || !output.length}
                onClick={() => {
                  csvDownload(output, calendar ? month : date || today);
                  setNotice(`${output.length}件のCSVを作成しました。`);
                }}
              >
                <Icon name="download" size={17} />
                CSV<span>ダウンロード</span>
              </button>
            </div>
            <section className="ds-surface">
              <div className="ds-filters">
                <label className="ds-search">
                  <Icon name="search" />
                  <input
                    type="search"
                    aria-label="案件を検索"
                    placeholder="管理番号・店舗名・住所・伝票番号で検索"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setPage(0);
                      setNotice("");
                    }}
                  />
                </label>
                <select
                  aria-label="ブランド"
                  value={brand}
                  onChange={(e) => {
                    setBrand(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">全ブランド</option>
                  {Object.entries(DSP_BRANDS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="表示対象"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value as DspFilter);
                    setPage(0);
                  }}
                >
                  {Object.entries(filters).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                {!calendar && (
                  <div className="ds-line ds-date-choose">
                    <label>
                      <span>納品・集荷日</span>
                      <input
                        aria-label="納品日または集荷日"
                        type="date"
                        value={date}
                        onChange={(e) => {
                          setDate(e.target.value);
                          setPage(0);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      aria-pressed={date === today}
                      className="ds-btn"
                      onClick={() => {
                        setDate(date === today ? "" : today);
                        setPage(0);
                      }}
                    >
                      今日
                    </button>
                  </div>
                )}
                {hasFilter && (
                  <button type="button" className="ds-link" onClick={reset}>
                    条件をクリア
                  </button>
                )}
              </div>
              {notice && (
                <p className="ds-notice-saved" role="status">
                  {notice}
                  <button aria-label="通知を閉じる" onClick={() => setNotice("")}>
                    <Icon name="close" size={14} />
                  </button>
                </p>
              )}
              {calendar ? (
                <CalendarBoard
                  today={today}
                  rows={filtered}
                  open={open}
                  month={month}
                  change={setMonth}
                  filter={filter}
                />
              ) : (
                <>
                  <CaseTable
                    rows={filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)}
                    today={today}
                    open={open}
                    sort={sort}
                    change={(v) => {
                      setSort(v);
                      setPage(0);
                    }}
                  />
                  {!filtered.length && (
                    <div className="ds-empty">
                      <p>{date ? dspDate(date, true) + " の" : ""}該当する案件はありません。</p>
                      {hasFilter && (
                        <button className="ds-btn" type="button" onClick={reset}>
                          すべての案件を表示
                        </button>
                      )}
                    </div>
                  )}
                  {maxPage > 0 && (
                    <div className="ds-line ds-pagination">
                      <button
                        type="button"
                        disabled={!currentPage}
                        className="ds-btn"
                        onClick={() => {
                          setPage(currentPage - 1);
                          window.scrollTo(0, 0);
                        }}
                      >
                        <Icon name="back" size={16} />
                        前へ
                      </button>
                      <span>
                        {currentPage * pageSize + 1}〜
                        {Math.min(filtered.length, (currentPage + 1) * pageSize)} / {filtered.length}件
                      </span>
                      <button
                        className="ds-btn"
                        type="button"
                        disabled={currentPage >= maxPage}
                        onClick={() => {
                          setPage(currentPage + 1);
                          window.scrollTo(0, 0);
                        }}
                      >
                        次へ
                        <Icon name="next" size={16} />
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
            <p className="ds-privacy">
              配送業務専用　｜　宛先情報・CSV・共有URLは配送担当者のみでお取り扱いください。
            </p>
            {messages && notes.length > 0 && (
              <MessagePopup rows={notes} close={() => setMessages(false)} open={open} />
            )}
            {selected && (
              <ShipmentDetail
                key={selected.id}
                row={selected}
                auto={data.auto}
                today={today}
                close={() => setSelected(null)}
                update={update}
                reload={() => {
                  setSelected(null);
                  void load();
                }}
                save={async (changes) => {
                  const version = session.current;
                  try {
                    const response = await fetchDsp({ id: selected.id, etag: selected.etag, changes });
                    const saved = await response.json();
                    if (version !== session.current) throw Error(unavailable);
                    return saved;
                  } catch (err) {
                    if (version !== session.current) throw err;
                    if ((err as { status?: number }).status === 403) {
                      resetPrivate();
                      setError(unavailable);
                    }
                    throw err;
                  }
                }}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}
