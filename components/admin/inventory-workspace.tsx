"use client";
import { RepairManager } from "./repair-manager";
import { adminRecord } from '@/lib/inventory/admin-reservation';
import{inventoryDisplayGroup,groupedInventoryLanes}from'@/lib/inventory/display-groups';
import{useEffect,useMemo,useState}from'react';
import{InventorySyncStatus}from'./inventory-sync-status';
import{supportsScreen,screenUsage,screenDays,currentStockRows}from'@/lib/inventory/shared-screen';
import{InventoryProductTabs}from'./inventory-product-tabs';import {InventoryDeleted} from './inventory-deleted';
import type{InventoryModel}from'@/lib/inventory/model';import{stockOn}from'@/lib/inventory/board';import{InventoryBoard}from'./inventory-board';import{InventoryControls}from'./inventory-controls';
import {bookingDestination,destinationRange} from "@/lib/inventory/booking-destination";
import {InventoryToolbar} from './inventory-toolbar';
import type {ReactNode} from 'react';
export function InventoryWorkspace({model,product,booking,today,business,businessName,localEditor,...range}:{
 model:InventoryModel;start:string;end:string;dates:string[];product?:string;booking?:string;period:string;customEnd?:string;
 today:string;business:string;businessName:string;localEditor?:(key:string,onClose:()=>void)=>ReactNode;
}){
 const target=useMemo(()=>bookingDestination(model.records,booking,!!localEditor),[model.records,booking,localEditor]);
 const focus=useMemo(()=>destinationRange(target,range.period,today),[target,range.period,today]);
 const {start,end,dates,period,customEnd}=focus??range;
 const initialProduct=target?.itemId??product;
 const[activeProduct,setActiveProduct]=useState(initialProduct);
 useEffect(()=>setActiveProduct(initialProduct),[initialProduct,start,end,booking]);
 useEffect(()=>{const back=()=>setActiveProduct(new URL(window.location.href).searchParams.get('product')??undefined);window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back);},[]);
 const screen=model.accessories?.find(i=>i.inventory_role==='background_screen');
 const sharedBackgroundDays=useMemo(()=>model.items.some(i=>supportsScreen(i.name))?screenDays(screen,model.records,dates):undefined,[screen,model.records,model.items,dates]);
 const {selected,members,tabs}=useMemo(()=>inventoryDisplayGroup(model.items,activeProduct),[model.items,activeProduct]);
 const {bookings,lanes,problem}=useMemo(()=>{
  const ids=new Set(members.map(i=>i.id));
  const bookings=model.records.filter(r=>ids.has(r.itemId)).map(r=>r.booking);
  try{return {bookings,lanes:groupedInventoryLanes(members,dates,model.records.map(adminRecord)),problem:''};}
  catch(e){return {bookings,lanes:[],problem:e instanceof Error?e.message:'在庫表を表示できませんでした。'};}
 },[members,dates,model.records]);
 const toolbar=<InventoryToolbar business={business} businessName={businessName} today={today} start={start} period={period} customEnd={customEnd} product={activeProduct} model={model} localEditor={localEditor}/>;
 if(!selected)return <>{toolbar}<p>商品マスタに在庫商品を登録してください。</p></>;
 if(problem)return <>{toolbar}<p role="alert">{problem}</p></>;
 const wrapping=members.find(i=>i.id!==selected.id),wrappingStock=wrapping?stockOn(wrapping,start):null;
 const stock=stockOn(selected,start),pending=new Set(bookings.filter(b=>b.unitNumber==null&&b.from<=end&&b.to>=start).map(b=>b.group)).size;const conflicts=lanes.filter(l=>l.kind==='overflow').length;
 const allItems=[...model.items,...(model.accessories??[])];const backgroundDays=supportsScreen(selected.name)?sharedBackgroundDays:undefined;const screenOver=backgroundDays?.filter(d=>d.remaining!==null&&d.remaining<0)??[];
 return <>
 {toolbar}
 <InventorySyncStatus jobs={model.syncJobs??[]}/>
 <InventoryProductTabs items={tabs.filter(i=>i.is_active!==false||i.id===selected.id||model.records.some(r=>r.itemId===i.id&&r.booking.to>=start))} selected={selected.id} onSelect={(id,href)=>{setActiveProduct(id);if(new URL(window.location.href).searchParams.get('product')!==id)window.history.pushState(null,'',href);}} start={start} period={period} customEnd={customEnd}/>
 <div className="inventory-summary-layout"><div className="inventory-product-heading mb-3 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-base font-semibold">{selected.name}</h2><p className="mt-1 text-xs text-slate-500">{start} 〜 {end} · 在庫 {stock&&(!wrapping||wrappingStock)?stock.total+(wrappingStock?.total??0):'—'}台{wrapping&&`（通常 ${stock?.total??'—'}台・ラッピング ${wrappingStock?.total??'—'}台）`} ／ 内予備 {stock?.reserve??'—'}台</p></div><div className="flex flex-wrap gap-3 text-xs text-slate-600"><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-100"/>本登録</span><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-amber-100"/>仮押さえ</span><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-orange-200"/>配送情報待ち</span><span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-slate-200"/>予備・対象外</span></div></div>
 <div className="inventory-stock-summary mb-3 flex flex-wrap gap-2 text-xs"><RepairManager key={selected.id} items={members} records={model.records} version={model.version} today={today}/><span className="rounded-lg border bg-white px-3 py-1.5 text-slate-600">通常在庫 <strong>{stock?.usable??'—'}台</strong></span>{wrapping&&<span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900">ラッピング <strong>{wrappingStock?.usable??'—'}台</strong></span>}<span className={`rounded-lg border px-3 py-1.5 ${pending?'border-amber-200 bg-amber-50 text-amber-900':'bg-white text-slate-600'}`}>未割当 <strong>{pending}件</strong></span>{conflicts>0&&<span role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-rose-800">番号・日程の競合 {conflicts}件</span>}<span className="hidden rounded-lg border bg-white px-3 py-1.5 text-slate-500 sm:inline-flex">空き番号を自動選択 · 手動変更可</span>{supportsScreen(selected.name)&&<span className="inventory-screen-chip hidden rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-1.5 text-indigo-900">背景 {((screen?stockOn(screen,start)?.total:undefined)??'未設定')}枚 · 確保 {screenUsage(model.records,start)}枚</span>}</div></div>
 {pending>0&&<p className="mb-2 text-[11px] text-amber-900">未割当は番号の確保完了ではありません。予定をクリックして番号を選ぶか、編集画面で機器番号を選択してください。</p>}
 {supportsScreen(selected.name)&&<p className="inventory-screen-summary mb-3 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">背景スクリーン（大小共通）：保有 {(screen?stockOn(screen,start)?.total:undefined)??'未設定'}枚 ／ 開始日の確保 {screenUsage(model.records,start)}枚。<span className="hidden sm:inline">貸出する予定で数量を指定してください。</span></p>}
 {supportsScreen(selected.name)&&screenOver.length>0&&<p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">背景スクリーンが共通在庫を超える日があります（{screenOver[0].date}ほか）。保有数・貸出予定を確認してください。</p>}
 {selected.is_active===false&&<p className="my-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">削除済みレンタル品の予定です。新しい貸出には選択できません。編集する場合はレンタル品マスタから復元してください。</p>}
 {booking&&!target&&<p role="status" className="my-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">この申請の在庫枠は見つかりませんでした。申請詳細で貸出品と在庫の紐付けをご確認ください。</p>}
 <InventoryBoard initialTarget={target&&members.some(i=>i.id===target.itemId)?target:undefined} localBusiness={localEditor?business:undefined} localEditor={localEditor} key={selected.id} item={selected} items={model.items} dates={dates} anchor={start} lanes={lanes} staff={model.staff} version={model.version} requests={model.allRecords} backgroundDays={backgroundDays}/>
 <InventoryDeleted version={model.version} records={model.allRecords.filter(r=>r.deleted&&members.some(i=>i.id===r.itemId)&&r.booking.from<=end&&r.booking.to>=start&&!r.booking.awaitingRequestId)}/>
 <details className="my-3 rounded-xl border bg-white p-3">
  <summary className="cursor-pointer text-xs text-slate-600">商品マスタ・関連資料</summary>
  <a className="mt-3 inline-block text-sm text-indigo-700 underline" href={business==='tezukuru'?'/admin/rental-items':'/admin/items'}>商品を追加・編集</a>
  {business==='tezukuru'&&<><p className="mt-2 text-xs text-slate-500">貸出セットの在庫です。教材の個数は申請内容で別に管理します。</p>
    <a className="mt-2 inline-block text-sm text-indigo-700 underline" href="https://docs.google.com/spreadsheets/d/1bEbV3bJvGIBhRdKnf3KwBIoJo-2EA-uXRNx2szq6Qx0/edit" target="_blank" rel="noreferrer">元スプレッドシート</a>
    {!!model.notes?.length&&<ul className="mt-3 space-y-2 text-xs text-slate-600" aria-label="元シートの配送・休業メモ">{[...new Map(model.notes.map(n=>[`${n.text}:${n.from}:${n.to}`,n])).values()].map(n=><li key={`${n.text}:${n.from}:${n.to}`} className="rounded-lg bg-slate-50 p-2">{n.from}〜{n.to} · {n.text}</li>)}</ul>}
  </>}
 </details>
 <details className="my-3 rounded-xl border bg-white p-3"><summary className="cursor-pointer text-xs text-slate-600">在庫数・予備数の設定</summary><InventoryControls key={selected.id} items={allItems} staff={model.staff} stocks={currentStockRows(allItems,start)} plans={allItems.flatMap(i=>i.schedule??[])} initialItemId={selected.id} includeHolds={false}/></details>
 </>;
}
