"use client";
import {PendingCaseCancellations} from './inventory-case-cancel';
import {WarehouseReport} from './warehouse-report';
import {withHoldDeadlines,type HoldDeadline} from '@/lib/inventory/hold-deadlines';
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {localBoardRecords,localBoardLanes} from '@/lib/inventory/local-board';
import {bookingLines} from '@/lib/inventory/local-equipment';
import {InventoryBoard} from './inventory-board';
import {InventoryProductTabs} from './inventory-product-tabs';
import {InventoryPeriodForm} from './inventory-period-form';
import {InventoryDeliveries} from './inventory-deliveries';
import {InventoryHoldList} from './inventory-hold-list';
import {InventoryHoldForm} from './inventory-hold-form';
import {InventoryUnitOptionsProvider} from './inventory-unit-options-context';
import {LocalBookingEditor} from './local-booking-editor';
import {LocalConfirmationForm} from './local-confirmation-form';
import {InventoryControls,type StockRow} from './inventory-controls';
import {stockOn} from '@/lib/inventory/board';
import {deliveryRows} from '@/lib/inventory/deliveries';
import {shiftMonth} from '@/lib/inventory/calendar';
import {addDays,validDate} from '@/lib/inventory/gantt';
import type {LocalBooking} from '@/lib/inventory/custom-category';
import type {StockSchedule} from '@/lib/inventory/availability';
type Item={id:string;name:string;is_active?:boolean;unit_number_start?:number};
export function CustomInventory({category,businessName,version,items,stocks,plans,bookings,staff,initial,shippingJobs=[],application,deadlines=[]}:{category:string;businessName:string;version:number;items:Item[];stocks:StockRow[];plans:StockSchedule[];bookings:LocalBooking[];staff:Item[];initial:{product?:string;start?:string;reserve?:string;period?:string;end?:string;booking?:string};businessSettings?:{public_slug:string;shipping_enabled:boolean}|null;shippingJobs?:{booking_id:string;management_no:string|null;status:string;error:string|null}[];application?:Partial<LocalBooking>|null;deadlines?:HoldDeadline[]}){
 const router=useRouter(),dialog=useRef<HTMLDialogElement>(null),[selected,setSelected]=useState<{booking:LocalBooking;slot:number}|null>(null),[empty,setEmpty]=useState<{date:string;number:number|null}|null>(null);
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date());
 const product=items.find(i=>i.id===initial.product)??items[0];
 const start=validDate(initial.start)&&initial.start>='2000-01-01'&&initial.start<='2100-01-01'?initial.start:today;
 const period=['quarter','half','year'].includes(initial.period??'')?initial.period!:'quarter',months=period==='year'?12:period==='half'?6:3,end=validDate(initial.end)?initial.end:addDays(shiftMonth(start,months),-1),count=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
 const history=shiftMonth(start,-1),historyCount=Math.round((Date.parse(start)-Date.parse(history))/86400000),dates=Array.from({length:Math.max(0,Math.min(366,count))+historyCount},(_,i)=>addDays(history,i));
 const capacityItems=items.map(i=>({...i,category,...stocks.find(s=>s.item_id===i.id),schedule:plans.filter(p=>p.item_id===i.id)})),item=capacityItems.find(i=>i.id===product.id)!,records=withHoldDeadlines(localBoardRecords(bookings,staff,shippingJobs),deadlines),model={items:capacityItems,staff,records,allRecords:records,version},stock=stockOn(item,start);
 const pending=new Set(records.filter(r=>r.itemId===item.id&&r.booking.unitNumber==null&&r.booking.from<=end&&r.booking.to>=start).map(r=>r.booking.bundleKey)).size;
 function close(){dialog.current?.close();setSelected(null);setEmpty(null);const url=new URL(window.location.href);for(const key of ['application','reserve','booking'])url.searchParams.delete(key);window.history.replaceState(null,'',url);router.refresh();}
 function edit(key:string){const [,id,slot]=key.split(':'),b=bookings.find(b=>b.id===id);if(b){setEmpty(null);setSelected({booking:b,slot:Number(slot)||0});dialog.current?.showModal();}}
 useEffect(()=>{if(initial.booking)edit(`local:${initial.booking}:0`);},[initial.booking]);
 useEffect(()=>{if(initial.reserve==='1'){setEmpty({date:today,number:null});dialog.current?.showModal();}},[initial.reserve]);
 let lanes;try{lanes=localBoardLanes(item,dates,records);}catch(e){return <p role="alert">{e instanceof Error?e.message:'在庫表を表示できません'}</p>;}
 if(count<1||count>366)return <p role="alert">表示期間は開始日以降、最大366日で指定してください。</p>;
 return <><PendingCaseCancellations/><div className="inventory-page-heading mb-4 flex flex-wrap items-center justify-between gap-3"><div><p className="workspace-kicker"><span/>貸出スケジュール</p><h1 className="text-2xl font-bold tracking-tight text-slate-900">{businessName} 在庫管理表</h1><p className="mt-1 text-xs text-slate-500">貸出・仮押さえ・返却予定を、ひとつのスケジュールで。</p></div><div className="inventory-toolbar"><div className="inventory-quick-actions"><InventoryDeliveries business={category} endpoint="/api/admin/inventory/local-deliveries" rows={deliveryRows(records,items)} today={today}/><WarehouseReport rows={deliveryRows(records,items)} today={today} businessName={businessName}/><InventoryHoldList model={model} today={today} onEdit={edit}/></div><InventoryPeriodForm key={`${start}:${period}:${end}`} start={start} period={period} end={initial.end} product={product.id} presets={[{key:'quarter',label:'3ヶ月'},{key:'half',label:'6ヶ月'},{key:'year',label:'12ヶ月'}]}/></div></div>
 <InventoryProductTabs items={items} selected={product.id} start={start} period={period} customEnd={initial.end}/>
 <div className="inventory-summary-layout"><div className="inventory-product-heading mb-3 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-base font-semibold">{product.name}</h2><p className="mt-1 text-xs text-slate-500">{start} 〜 {end} · 在庫 {stock?.total??'—'}台 ／ 内予備 {stock?.reserve??'—'}台</p></div><div className="flex flex-wrap gap-3 text-xs text-slate-600">{[['bg-emerald-100','本登録'],['bg-amber-100','仮押さえ'],['bg-orange-200','配送情報待ち'],['bg-slate-200','予備・対象外']].map(([color,label])=><span key={label}><i className={`mr-1 inline-block h-2.5 w-2.5 rounded-sm ${color}`}/>{label}</span>)}</div></div><div className="inventory-stock-summary mb-3 flex flex-wrap gap-2 text-xs"><span className="rounded-lg border bg-white px-3 py-1.5 text-slate-600">通常在庫 <strong>{stock?.usable??'—'}台</strong></span><span className="rounded-lg border bg-white px-3 py-1.5 text-slate-600">未割当 <strong>{pending}件</strong></span><span className="hidden rounded-lg border bg-white px-3 py-1.5 text-slate-500 sm:inline-flex">空き番号を自動選択 · 手動変更可</span></div></div>
 <InventoryUnitOptionsProvider model={model}><InventoryBoard key={product.id} item={item} items={capacityItems} dates={dates} anchor={start} lanes={lanes} staff={staff} requests={records} version={version} onBookingSelect={b=>edit(b.key??'')} onEmptySelect={(date,number)=>{setSelected(null);setEmpty({date,number});dialog.current?.showModal();}}/>
 <dialog ref={dialog} className="inventory-list-dialog max-w-xl" aria-label="予定の編集・番号指定"><div className="inventory-list-header flex items-center justify-between"><h2 className="text-lg font-semibold">{selected?'予定の編集・番号指定':'在庫確保'}</h2><button type="button" className="inventory-close" onClick={close}>閉じる</button></div><div className="inventory-list-body inventory-editor-body bg-white">{selected?<LocalBookingEditor key={`${selected.booking.id}:${selected.booking.revision}`} booking={selected.booking} number={selected.slot} managementNo={shippingJobs.find(j=>j.booking_id===selected.booking.id)?.management_no??''} hasNumber={!!shippingJobs.find(j=>j.booking_id===selected.booking.id)?.management_no} items={capacityItems} staff={staff} records={records} category={category} onClose={close}/>:application?<LocalConfirmationForm bookingKey={`application:${application.source_application_id}`} applicationData={{booking:application as LocalBooking,items,staff,category}} onBack={close} onCompleteNavigate={close}/>:empty?<InventoryHoldForm key={`${product.id}:${empty.date}:${empty.number}`} items={capacityItems} staff={staff} version={version} initialItemId={product.id} initialDate={empty.date} initialNumber={empty.number} localBusiness={category} onSaved={close}/>:null}</div></dialog></InventoryUnitOptionsProvider>
 <details className="my-3 rounded-xl border bg-white p-3"><summary className="cursor-pointer text-xs text-slate-600">在庫数・予備数の設定</summary><InventoryControls key={product.id} items={capacityItems} staff={staff} stocks={stocks} plans={plans} initialItemId={product.id} includeHolds={false}/></details></>;
}
