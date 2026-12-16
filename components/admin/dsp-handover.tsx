"use client";

import { useEffect, useRef, useState } from "react";

const endpoint = "/api/admin/dsp/message";
type Initial = { message: string; issued: boolean };
type RecordState = Initial & { key: string; before: string };

export function useDspHandover(key: string | undefined, initial?: Initial) {
  const [entry, setEntry] = useState<RecordState | null>(() =>
    key && initial ? { key, ...initial, before: initial.message } : null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(0);
  const locked = useRef(false),
    panel = useRef<HTMLElement | null>(null);
  const current = entry?.key === key ? entry : null;
  const dirty = !!current && current.message !== current.before;
  const seeded = !!initial;
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);
  useEffect(() => {
    if (!key || (seeded && !retry)) return;
    const controller = new AbortController();
    setError("");
    setSaved(false);
    setEntry(null);
    void (async () => {
      try {
        const response = await fetch(`${endpoint}?key=${encodeURIComponent(key)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setError(result.error || "共有事項を読み込めませんでした。");
          return;
        }
        setEntry({ key, message: result.message, before: result.message, issued: result.issued });
      } catch {
        if (!controller.signal.aborted) setError("共有事項を読み込めませんでした。");
      }
    })();
    return () => controller.abort();
  }, [key, retry, seeded]);
  async function persist() {
    if (locked.current) return false;
    if (!current || !dirty) return true;
    locked.current = true;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: current.key, message: current.message, before: current.before }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "共有事項を保存できませんでした。");
        panel.current?.scrollIntoView({ block: "nearest" });
        return false;
      }
      setEntry({ ...current, message: result.message, before: result.message, issued: result.issued });
      setSaved(true);
      return true;
    } catch {
      setError("共有事項の保存結果を確認できませんでした。");
      panel.current?.scrollIntoView({ block: "nearest" });
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return {
    key,
    current,
    error,
    busy,
    saved,
    dirty,
    persist,
    panel,
    reload: () => {
      if (!dirty || window.confirm("入力中の共有事項を破棄して最新の内容を読み込みますか？"))
        setRetry((n) => n + 1);
    },
    change: (message: string) => {
      if (current && !locked.current) {
        setSaved(false);
        setEntry({ ...current, message });
      }
    },
  };
}

export function DspHandover({ editor }: { editor: ReturnType<typeof useDspHandover> }) {
  const { current, error, busy, saved, dirty, persist, change, reload, panel } = editor;
  if (!editor.key) return null;
  return (
    <section
      ref={panel}
      data-dsp-unsaved={dirty || busy ? "true" : undefined}
      className="mb-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">DSPへの共有事項</h3>
        <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900">
          配送会社に公開
        </span>
      </div>
      {current ? (
        <>
          <p className="text-xs leading-5 text-amber-950">
            {current.issued
              ? "保存すると配送会社の伝言欄と案件詳細に表示されます。"
              : "本登録後、管理番号が発行されると配送会社に表示されます。"}
          </p>
          <textarea
            aria-label="DSPへの共有事項"
            className="block w-full resize-y rounded-lg border border-amber-200 bg-white p-2.5 text-sm"
            rows={3}
            value={current.message}
            onChange={(e) => change(e.target.value)}
            maxLength={2000}
            disabled={busy}
            placeholder="例）北側の搬入口から納品。到着10分前に担当者へ電話"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600" role="status">
              {saved ? "保存しました" : dirty ? "未保存 · " : ""}
              {!saved && `${current.message.length} / 2,000文字`}
            </span>
            <button
              type="button"
              className="min-h-10 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              disabled={!dirty || busy}
              onClick={() => void persist()}
            >
              {busy ? "保存中…" : "共有事項を保存"}
            </button>
          </div>
        </>
      ) : (
        !error && (
          <p className="text-xs text-slate-500" role="status">
            読み込み中…
          </p>
        )
      )}
      {error && (
        <p role="alert" className="text-xs leading-5 text-rose-800">
          {error}{" "}
          <button type="button" onClick={reload} className="underline">
            再読み込み
          </button>
        </p>
      )}
    </section>
  );
}
export function LocalDspHandover({id}:{id:string}){
  const editor=useDspHandover(`local:${id}`);
  return <DspHandover editor={editor}/>;
}
export function RegisteredDspHandover({ requestId, message }: { requestId: string; message?: string }) {
  const editor = useDspHandover(
    `request:${requestId}`,
    message === undefined ? undefined : { message, issued: true },
  );
  return <DspHandover editor={editor} />;
}

export function canCloseDspEditor(root: HTMLElement | null) {
  return (
    !root?.querySelector('[data-dsp-unsaved="true"]') ||
    window.confirm("未保存の「DSPへの共有事項」を破棄して閉じますか？")
  );
}
