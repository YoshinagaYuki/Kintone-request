"use client";
import {useRef,useState} from 'react';
import {warehouseReport} from '@/lib/inventory/warehouse-report';
import type {DeliveryRow} from '@/lib/inventory/deliveries';
export function WarehouseReport({rows,today,businessName}:{rows:DeliveryRow[];today:string;businessName:string}){
 const dialog=useRef<HTMLDialogElement>(null),[anchor,setAnchor]=useState(today),[only,setOnly]=useState(false),[message,setMessage]=useState('');
 const report=warehouseReport(rows,anchor,only);
 async function copy(){try{await navigator.clipboard.writeText(report.text);setMessage(`${report.count}件をコピーしました。チャットワークに貼り付けて送れます。`);}catch{setMessage('コピーできませんでした。下の文章を選択してコピーしてください。');}}
 return <><button type="button" className="inventory-action" onClick={()=>{setAnchor(today);setOnly(false);setMessage('');dialog.current?.showModal();}}>倉庫共有リストを作成</button>
 <dialog ref={dialog} aria-label="倉庫共有リスト" className="inventory-list-dialog max-w-2xl"><div className="inventory-list-header flex items-center justify-between gap-4"><div><h2 className="font-semibold">倉庫共有リスト</h2><p className="mt-1 text-xs text-slate-500">{businessName} · 月〜日・1案件2行</p></div><button type="button" onClick={()=>dialog.current?.close()} className="rounded-lg border px-3 py-2 text-sm">閉じる</button></div>
 <div className="inventory-list-body space-y-4"><label className="block text-sm">対象週（日付を選択）<input type="date" required value={anchor} onChange={e=>{if(e.target.value){setAnchor(e.target.value);setMessage('');}}} className="ml-3 rounded-lg border px-3 py-2"/></label><p className="text-sm text-slate-600">{report.monday} 〜 {report.sunday} ／ {report.count}件</p><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={only} onChange={e=>{setOnly(e.target.checked);setMessage('');}}/>月曜日以降の追記分だけ</label><p className="text-xs leading-6 text-slate-500">対象週の月曜日以降に登録された予定は「※○月○日に追記」と記載します（日本時間）。仮押さえ等は【未確定】、住所が未入力の場合は「要確認」と表示します。送信前にご確認ください。</p>
 <textarea aria-label="コピー用の納品リスト" readOnly value={report.text} placeholder="この週に該当する納品予定はありません。" rows={12} className="w-full rounded-xl border bg-slate-50 p-3 text-sm leading-7" onFocus={e=>e.currentTarget.select()}/><button type="button" disabled={!report.count} onClick={()=>void copy()} className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-40">{only?'追記分':'リスト'}をコピー</button><p role="status" className="text-sm text-indigo-700">{message}</p></div></dialog></>;
}
