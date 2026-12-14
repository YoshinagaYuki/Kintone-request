"use client";
import {useEffect,useRef,useState} from 'react';
import {japanDay} from '@/lib/inventory/hold-deadlines';
import {holdWorkflow} from '@/lib/inventory/hold-workflow';
import {holdCases,filterHoldCases} from '@/lib/inventory/hold-list';
import type {InventoryModel} from '@/lib/inventory/model';
import {InventoryBookingEditor} from './inventory-booking-editor';
import {HoldDeadlineActions} from './hold-deadline-actions';
const date=(s:string)=>`${s.slice(0,4)}/${Number(s.slice(5,7))}/${Number(s.slice(8))}`;
type Filter='all'|'soon'|'today'|'overdue'|'checking';
export function InventoryHoldList({model,today,onEdit}:{onEdit?:(key:string)=>void;model:InventoryModel;today:string}){
 const dialog=useRef<HTMLDialogElement>(null),list=useRef<HTMLDivElement>(null),[query,setQuery]=useState(''),[past,setPast]=useState(false),[selected,setSelected]=useState(''),[filter,setFilter]=useState<Filter>('all'),[notice,setNotice]=useState(false);
 const [now,setNow]=useState(()=>Date.now());useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
 const currentDay=japanDay(now);
 const rows=holdCases(model.allRecords,model.items),info=(r:typeof rows[number])=>holdWorkflow(r.records.map(r=>r.booking),now);
 const urgent=rows.filter(r=>info(r).dueToday||info(r).overdue),upcoming=filterHoldCases(rows,'',currentDay,false,now).length;
 const visible=filterHoldCases(rows,query,currentDay,past,now).filter(r=>filter==='all'||filter==='soon'&&(info(r).soon||info(r).overdue)||filter==='today'&&info(r).dueToday||filter==='overdue'&&info(r).overdue||filter==='checking'&&info(r).checking).sort((a,b)=>Number(info(b).phase==='hold')-Number(info(a).phase==='hold')||(info(a).due??Infinity)-(info(b).due??Infinity)||a.store.localeCompare(b.store,'ja'));
 const signature=urgent.map(r=>`${r.key}:${info(r).dueDate}`).sort().join('|');
 useEffect(()=>{
  if(!signature||document.querySelector('dialog[open]'))return;
  const key=`hold-deadline-notice:${currentDay}:${signature}`;try{if(sessionStorage.getItem(key))return;}catch{/* Show the reminder when storage is unavailable. */}
  setNotice(true);setFilter('soon');setPast(true);setSelected('');dialog.current?.showModal();try{sessionStorage.setItem(key,'1');}catch{/* The reminder still works without session storage. */}
 },[signature,currentDay,now]);
 const record=model.allRecords.find(r=>r.booking.key===selected&&!r.deleted);
 function close(){dialog.current?.close();setSelected('');}
 function edit(key:string){if(onEdit){close();onEdit(key);}else{setSelected(key);list.current?.scrollTo({top:0});}}
 return <><button type="button" className="inventory-action inventory-action-holds" onClick={()=>{setSelected('');setQuery('');setPast(false);setFilter('all');setNotice(false);dialog.current?.showModal();}}><span>仮押さえ一覧・期限</span><span className="inventory-action-count">{upcoming}件</span>{urgent.length>0&&<span className="rounded bg-rose-700 px-2 py-1 text-xs font-semibold text-white">本日・超過 {urgent.length}件</span>}</button>
 <dialog ref={dialog} aria-labelledby="inventory-hold-title" className={`inventory-list-dialog inventory-stable-list ${record?'max-w-xl':'max-w-3xl'}`} onClose={()=>setSelected('')}>
 <div className="inventory-list-header"><div className="flex items-start justify-between gap-3"><div><h2 id="inventory-hold-title" className="text-lg font-semibold">{record?'仮押さえの編集':notice?'仮押さえ期限のお知らせ':'仮押さえ一覧・期限'}</h2><p className="mt-1 text-xs text-slate-500">{record?'同じ案件の商品を編集します':'全コンテンツ · 期限が近い順 · 期限当日はこの画面を自動表示'}</p></div><button autoFocus type="button" onClick={close} className="inventory-close">閉じる</button></div>
 {record?<button type="button" onClick={()=>setSelected('')} className="mt-3 rounded-lg border px-3 py-2 text-xs">← 一覧へ戻る</button>:<div className="mt-3 space-y-3">{notice&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-900">本日が期限、または期限を超過した仮押さえがあります。下の各案件から解除・期限変更・確認中を選べます。在庫は自動解除しません。</p>}<div className="flex flex-wrap gap-2">{([['all','すべて'],['soon','期限が近い・超過'],['today','本日期限'],['overdue','期限超過'],['checking','確認中']]as const).map(([key,label])=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)} className={`rounded-lg border px-3 py-2 text-xs ${filter===key?'bg-indigo-600 text-white':'bg-white text-slate-600'}`}>{label}</button>)}</div><input aria-label="仮押さえを検索" type="search" placeholder="店舗・担当者・機器を検索" value={query} onChange={e=>setQuery(e.target.value)} className="w-full rounded-xl border bg-slate-50 px-3 py-2.5 text-sm"/><div className="flex items-center justify-between gap-2 text-xs"><span>{visible.length}案件 · {visible.reduce((n,r)=>n+r.records.length,0)}台</span><label className="flex items-center gap-2"><input type="checkbox" checked={past} onChange={e=>setPast(e.target.checked)}/>過去の利用予定も表示</label></div><p className="text-[11px] text-slate-500">期限が近い＝3日以内。初期期限は登録から14日。「確認中」は在庫を保持し、期限の警告も継続します。配送情報待ち・本登録は期限通知の対象外です。</p></div>}</div>
 <div ref={list} className={`inventory-list-body ${record?'inventory-editor-body bg-white':'bg-slate-50/70'}`}>
 {record?<div className="inventory-editor"><InventoryBookingEditor key={record.booking.key} booking={record.booking} itemId={record.itemId} items={model.items} staff={model.staff} version={model.version} requests={model.allRecords} onClose={()=>setSelected('')}/></div>:!visible.length?<p className="rounded-xl border border-dashed bg-white px-4 py-8 text-center text-sm text-slate-500">該当する仮押さえはありません。</p>:<ul className="space-y-3">{visible.map(row=>{const state=info(row),category=model.items.find(i=>i.id===row.records[0].itemId)?.category;return <li key={row.key} className="inventory-case-card"><div className="flex items-start justify-between gap-3"><div><span className={`rounded-md px-2 py-1 text-xs font-semibold ${state.checking?'bg-sky-100 text-sky-800':'bg-amber-50 text-amber-800'}`}>{state.label} · {row.records.length}台</span><h3 className="mt-2 break-words text-sm font-semibold">{row.store||'店舗名未記載'}</h3></div><button type="button" onClick={()=>edit(row.records[0].booking.key!)} className="rounded-lg border bg-white px-3 py-2 text-xs text-indigo-700">予定の編集</button></div><p className="mt-2 text-xs text-slate-600">担当：{row.staff.join('・')} ／ 利用：{date(row.start)}〜{date(row.end)}</p><p className="mt-2 text-xs text-slate-700">{row.equipment.map(e=>`${e.name}×${e.quantity}`).join('、')}</p><HoldDeadlineActions key={`${row.key}:${model.version}`} records={row.records} category={category} version={model.version}/></li>;})}</ul>}
 </div></dialog></>;
}
