"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
export function LocalApplicationActions({ id, revision }: { id: string; revision: number }) {
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState("");
  return (
    <div>
      {!confirm ? (
        <button onClick={() => setConfirm(true)} className="min-h-11 px-3 text-sm text-rose-700">
          申請を差し戻す
        </button>
      ) : (
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await fetch("/api/admin/business-applications", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id, action: "reject", review_revision: revision }),
              });
              if (!r.ok) throw Error("差戻しできませんでした。担当事業と申請の状態をご確認ください。");
              router.refresh();
            } catch (e) {
              setError(e instanceof Error ? e.message : "通信に失敗しました");
            } finally {
              setBusy(false);
            }
          }}
          className="min-h-11 rounded-xl border border-rose-200 px-4 text-sm text-rose-700"
        >
          差戻しを確定
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}
