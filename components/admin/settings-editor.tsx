"use client";
import {RENTAL_REQUIRED_CC} from "@/lib/mail/rental-notification-policy";
import {DriveLibraryEditor} from './drive-library-editor';
import {type DriveLibraries,validateDriveLinks,driveSettingKey} from '@/lib/mail/drive-links';


import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * システム設定の編集(最小注文数量 / Google Drive 共有リンク / 常時CC)。
 * 値は system_settings に保存。コードへ直書きしない運用。
 */
export function SettingsEditor({
  minimumOrderQuantity,
  driveLinks,
}: {
  minimumOrderQuantity: number;
  driveLinks: DriveLibraries;
}) {
  const router = useRouter();
  const [minQty, setMinQty] = useState(String(minimumOrderQuantity));
  const [libraries,setLibraries]=useState(driveLinks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      validateDriveLinks(libraries.allmight);validateDriveLinks(libraries.tezukuru);
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minimum_order_quantity: minQty,
          [driveSettingKey('allmight')]: libraries.allmight,
          [driveSettingKey('tezukuru')]: libraries.tezukuru,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "保存に失敗しました");
        return;
      }
      setSaved(true);
      router.refresh();
    } catch(e) {
      setError(e instanceof Error?e.message:"通信エラーが発生しました");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-1 w-full max-w-md rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none";

  return (
    <form onSubmit={save} className="management-settings mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2"><Link href="/admin/email-templates" className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm font-semibold text-indigo-800 sm:col-span-2">メール本文に入れる資料を選択する →</Link>
      <Link href="/admin/staff" className="rounded-xl border border-slate-200 bg-white p-4 text-sm font-semibold text-slate-700 sm:col-span-2">担当者ごとの確認・承認フローを設定する →</Link>
      {error && (
        <p className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}
      {saved && (
        <p className="rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-700">
          保存しました。
        </p>
      )}

      <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <label className="block text-sm font-medium text-gray-700">最小注文数量</label>
        <input
          type="number"
          min={0}
          step={1}
          value={minQty}
          onChange={(e) => setMinQty(e.target.value)}
          className={inputClass}
        />
        <p className="mt-1 text-xs text-gray-500">
          てずくーるの1商品あたりの最小数量。0以上で設定できます。0にすると、数量0も入力できます。
        </p>
      </div>

      <DriveLibraryEditor libraries={libraries} onChange={value=>{setLibraries(value);setSaved(false);}}/>

      <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h3 className="font-semibold">申請・承認メールの宛先（全事業共通）</h3>
        <p className="mt-2 text-sm">To　申請者・Toに追加した宛先</p>
        <p className="mt-1 text-sm">CC　CCに追加した宛先・案件担当者・{RENTAL_REQUIRED_CC}</p>
        <p className="mt-2 text-xs text-gray-600">担当者は申請時の入力、承認時の確定内容に従います。外部の自由入力など、登録先が特定できない場合は担当者を宛先に追加しません。伝票番号の通知は別の連絡先を使用します。</p>
      </div>

      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-gray-300"
      >
        {busy ? "保存中..." : "保存"}
      </button>
    </form>
  );
}
