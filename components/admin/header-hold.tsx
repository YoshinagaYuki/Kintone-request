"use client";
import { useState } from "react";
import type { ComponentProps } from "react";
import type { InventoryQuickHold } from "./inventory-quick-hold";

const load = () => import("./inventory-quick-hold");
const warm = () => {
  void load().catch(() => {});
};

// The mobile and desktop navigation both exist in the DOM. Load the editor only for
// the button actually used, then keep the same editor mounted so drafts survive closing.
export function HeaderHold(props: Omit<ComponentProps<typeof InventoryQuickHold>, "openRequest">) {
  const [Editor, setEditor] = useState<typeof InventoryQuickHold>();
  const [request, setRequest] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  async function open() {
    if (loading) return;
    if (!Editor) {
      setLoading(true);
      setFailed(false);
      try {
        const mod = await load();
        setEditor(() => mod.InventoryQuickHold);
      } catch {
        setFailed(true);
        return;
      } finally {
        setLoading(false);
      }
    }
    setRequest((n) => n + 1);
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-busy={loading}
        className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-amber-300 bg-amber-300 px-2 text-center text-[11px] font-semibold leading-tight text-slate-900 shadow-sm hover:bg-amber-400 sm:px-3 sm:text-sm"
        onPointerEnter={warm}
        onFocus={warm}
        onClick={open}
      >
        {loading ? "準備中…" : failed ? "再試行" : "在庫確保"}
      </button>
      {failed && (
        <span role="alert" className="sr-only">
          在庫確保画面の読み込みに失敗しました。もう一度お試しください。
        </span>
      )}
      {Editor && <Editor {...props} openRequest={request} />}
    </>
  );
}
