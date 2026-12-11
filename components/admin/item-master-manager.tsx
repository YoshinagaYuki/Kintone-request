"use client";

import { useState, useId, useEffect } from "react";
import type {ItemCategory} from '@/lib/item-categories';
import { useRouter } from "next/navigation";

export type ItemRow = {
  id: string;
  category: string;
  name: string;
  aliases: string[];
  sort_order: number;
  is_active: boolean;
  archived_at?:string|null;
};

/** 別名入力(改行/カンマ区切り)→配列 */
function parseAliases(text: string): string[] {
  return text
    .split(/[\n,、]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 名称正規化マスターのCRUD(管理画面) */
export function ItemMasterManager({ items,categories }: { items: ItemRow[];categories:ItemCategory[] }) {
  const [availableCategories,setCategories]=useState(categories),[newCategoryName,setNewCategoryName]=useState(''),[categoryOpen,setCategoryOpen]=useState(false),[categoryMessage,setCategoryMessage]=useState('');
  useEffect(()=>setCategories(categories),[categories]);
  const CATEGORY_LABELS=Object.fromEntries(availableCategories.map(c=>[c.code,c.name]));
  const router = useRouter();
  const createPrefix = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showArchived,setShowArchived]=useState(false);
  const [filter, setFilter] = useState<"all" | ItemRow["category"]>("all");

  // 新規作成
  const [newCategory, setNewCategory] = useState<ItemRow["category"]>("allmight");
  const [newName, setNewName] = useState("");
  const [newAliases, setNewAliases] = useState("");
  const [newOrder, setNewOrder] = useState(0);

  // 行編集
  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState({
    category: "allmight" as ItemRow["category"],
    name: "",
    aliases: "",
    sort_order: 0,
  });

  const visible = items.filter((i) => (showArchived?!!i.archived_at:!i.archived_at)&&(filter === "all" || i.category === filter));

  async function call(path: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "処理に失敗しました");
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError("通信エラーが発生しました");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createCategory(e:React.FormEvent){e.preventDefault();setBusy(true);setError(null);setCategoryMessage('');try{const response=await fetch('/api/admin/item-categories',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:newCategoryName})});const body=await response.json();if(!response.ok)throw Error(body.error);setCategories(previous=>[...previous,body.category]);setNewCategory(body.category.code);setFilter(body.category.code);setCategoryMessage(`「${body.category.name}」を追加しました。続けて商品を登録できます。`);setNewCategoryName('');setCategoryOpen(false);router.refresh();}catch(e){setError(e instanceof Error?e.message:'種別を追加できませんでした');}finally{setBusy(false);}}

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const ok = await call("/api/admin/items", "POST", {
      category: newCategory,
      name: newName,
      aliases: parseAliases(newAliases),
      sort_order: newOrder,
    });
    if (ok) {
      setNewName("");
      setNewAliases("");
      setNewOrder(0);
    }
  }

  async function saveEdit(id: string) {
    const ok = await call(`/api/admin/items/${id}`, "PATCH", {
      category: edit.category,
      name: edit.name,
      aliases: parseAliases(edit.aliases),
      sort_order: edit.sort_order,
    });
    if (ok) setEditingId(null);
  }

  return (
    <div className="mt-6">
      {error && (
        <p className="mb-3 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <section className="mb-4 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold text-indigo-950">商品を分類する種別</h2><p className="mt-1 text-xs text-slate-500">新しい事業・ブランドの名前を追加できます。</p></div><button type="button" disabled={busy} onClick={()=>setCategoryOpen(v=>!v)} className="min-h-11 rounded-lg border border-indigo-200 bg-white px-3 text-sm font-medium text-indigo-700">{categoryOpen?'閉じる':'＋ 種別を追加'}</button></div>{categoryOpen&&<form onSubmit={e=>void createCategory(e)} className="mt-3 flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 text-xs font-medium">種別名<input aria-label="新しい種別名" autoFocus maxLength={60} required value={newCategoryName} onChange={e=>setNewCategoryName(e.target.value)} placeholder="新しいブランド・事業の名前" className="mt-1 min-h-11 w-full rounded-lg border bg-white px-3 text-base"/></label><button type="submit" disabled={busy||!newCategoryName.trim()} className="min-h-11 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white disabled:opacity-40">{busy?'追加中…':'種別を登録'}</button></form>}{categoryMessage&&<p role="status" className="mt-2 text-xs text-emerald-800">{categoryMessage}</p>}</section>
      {/* 新規追加 */}
      <form
        onSubmit={create}
        className="management-form grid grid-cols-1 gap-2 rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:grid-cols-[auto_1fr_1fr_auto_auto] sm:items-end"
      >
        <div>
          <label htmlFor={`${createPrefix}-newCategory`} className="block text-xs font-medium text-gray-600">種別 *</label>
          <select
            id={`${createPrefix}-newCategory`} value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as ItemRow["category"])}
            className="mt-1 rounded-md border border-gray-300 p-2 text-sm"
          >
            {availableCategories.map(category=><option key={category.code} value={category.code}>{category.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${createPrefix}-newName`} className="block text-xs font-medium text-gray-600">正式名称 *</label>
          <input
            id={`${createPrefix}-newName`} value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
            className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm"
            placeholder="スティックキャッチ（大）"
          />
        </div>
        <div>
          <label htmlFor={`${createPrefix}-newAliases`} className="block text-xs font-medium text-gray-600">
            別名/ゆらぎ表記(カンマ・改行区切り)
          </label>
          <input
            id={`${createPrefix}-newAliases`} value={newAliases}
            onChange={(e) => setNewAliases(e.target.value)}
            className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm"
            placeholder="スティックキャッチ大, スティックキャッチ(大)"
          />
        </div>
        <div>
          <label htmlFor={`${createPrefix}-newOrder`} className="block text-xs font-medium text-gray-600">表示順</label>
          <input
            type="number"
            id={`${createPrefix}-newOrder`} value={newOrder}
            onChange={(e) => setNewOrder(Number(e.target.value))}
            className="mt-1 w-20 rounded-md border border-gray-300 p-2 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-gray-300"
        >
          追加
        </button>
      </form>

      {/* 種別フィルタ */}
      <div className="management-filter mt-4 flex flex-wrap gap-2 text-sm">
        {(["all",...availableCategories.map(c=>c.code)]).map((f) => (
          <button
            key={f}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 ${
              filter === f
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"
            }`}
          >
            {f === "all" ? "すべて" : CATEGORY_LABELS[f]}
          </button>
        ))}
      </div>

      {/* 一覧 */}
      <label className="mt-4 flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={showArchived} onChange={e=>{setShowArchived(e.target.checked);setEditingId(null);}}/>削除済みの商品を表示（復元できます）</label>
      <div className="management-table mt-4 overflow-x-auto rounded-lg border border-gray-200 bg-white shadow-sm">
        <table role="table" className="w-full text-sm">
          <thead role="rowgroup" className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500">
            <tr>
              <th className="px-4 py-2">種別</th>
              <th className="px-4 py-2">正式名称</th>
              <th className="px-4 py-2">別名/ゆらぎ表記</th>
              <th className="px-4 py-2">表示順</th>
              <th className="px-4 py-2">有効</th>
              <th className="px-4 py-2"><span className="sr-only">操作</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="divide-y divide-gray-100">
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  登録がありません
                </td>
              </tr>
            )}
            {visible.map((row) =>
              editingId === row.id ? (
                <tr role="row" key={row.id} className="bg-blue-50/40">
                  <td role="cell" data-label="種別" className="px-4 py-2">
                    <select aria-label="種別"
                      value={edit.category}
                      onChange={(e) =>
                        setEdit({ ...edit, category: e.target.value as ItemRow["category"] })
                      }
                      className="rounded-md border border-gray-300 p-1.5 text-sm"
                    >
                      {availableCategories.map(category=><option key={category.code} value={category.code}>{category.name}</option>)}
                    </select>
                  </td>
                  <td role="cell" data-label="正式名称" className="px-4 py-2">
                    <input aria-label="正式名称"
                      value={edit.name}
                      onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                      className="w-full rounded-md border border-gray-300 p-1.5 text-sm"
                    />
                  </td>
                  <td role="cell" data-label="別名" className="px-4 py-2">
                    <input aria-label="別名"
                      value={edit.aliases}
                      onChange={(e) => setEdit({ ...edit, aliases: e.target.value })}
                      className="w-full rounded-md border border-gray-300 p-1.5 text-sm"
                      placeholder="カンマ区切り"
                    />
                  </td>
                  <td role="cell" data-label="表示順" className="px-4 py-2">
                    <input aria-label="表示順"
                      type="number"
                      value={edit.sort_order}
                      onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) })}
                      className="w-20 rounded-md border border-gray-300 p-1.5 text-sm"
                    />
                  </td>
                  <td role="cell" data-label="状態" className="px-4 py-2 text-gray-400">-</td>
                  <td role="cell" data-label="操作" className="whitespace-nowrap px-4 py-2 text-right">
                    <button
                      onClick={() => saveEdit(row.id)}
                      disabled={busy}
                      className="mr-2 font-medium text-blue-600 hover:underline"
                    >
                      保存
                    </button>
                    <button onClick={() => setEditingId(null)} className="text-gray-500 hover:underline">
                      キャンセル
                    </button>
                  </td>
                </tr>
              ) : (
                <tr role="row" key={row.id} className={row.is_active ? "" : "bg-gray-50 text-gray-400"}>
                  <td role="cell" data-label="種別" className="whitespace-nowrap px-4 py-2">{CATEGORY_LABELS[row.category]??row.category}</td>
                  <td role="cell" data-label="正式名称" className="px-4 py-2 font-medium">{row.name}</td>
                  <td role="cell" data-label="別名" className="px-4 py-2 text-xs text-gray-600">
                    {row.aliases.length > 0 ? row.aliases.join("、") : "-"}
                  </td>
                  <td role="cell" data-label="表示順" className="px-4 py-2">{row.sort_order}</td>
                  <td role="cell" data-label="状態" className="px-4 py-2">
                    <button
                      onClick={() => call(`/api/admin/items/${row.id}`, "PATCH", { is_active: !row.is_active })}
                      disabled={busy}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        row.is_active ? "bg-green-100 text-green-800" : "bg-gray-200 text-gray-600"
                      }`}
                    >
                      {row.archived_at ? "復元する" : row.is_active ? "有効" : "無効"}
                    </button>
                  </td>
                  <td role="cell" data-label="操作" className="whitespace-nowrap px-4 py-2 text-right">
                    <button
                      onClick={() => {
                        setEditingId(row.id);
                        setEdit({
                          category: row.category,
                          name: row.name,
                          aliases: row.aliases.join(", "),
                          sort_order: row.sort_order,
                        });
                      }}
                      className="mr-2 font-medium text-blue-600 hover:underline"
                    >
                      編集
                    </button>
                    <button
                      onClick={() => {
                        if (window.confirm(`「${row.name}」を一覧と新規選択から外します。過去の予定・在庫履歴は残り、後から復元できます。よろしいですか?`)) {
                          call(`/api/admin/items/${row.id}`, "DELETE");
                        }
                      }}
                      disabled={busy}
                      className="font-medium text-red-600 hover:underline"
                    >
                      削除
                    </button>
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-gray-500">
        申請の機器商品/コンテンツ名は、kintone登録前にこのマスターで正式名称へ自動補正されます
        (完全一致・別名一致・軽微な表記ゆれのみ。曖昧な場合は入力値のまま登録し履歴に警告が残ります)。
      </p>
    </div>
  );
}
