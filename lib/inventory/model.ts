import { readInventorySnapshot } from './snapshot';
import { repairRecords } from './repairs';
import { readCalendarContext } from './calendar-context';
import { readInventoryRows } from './read-pages';
import {withHoldDeadlines} from './hold-deadlines';
import {slotDelivery,applySlotDelivery} from './copy-delivery';
import {calendarRequestVisible,calendarRequestRows,linkedHoldReplaced,calendarCopyRows,markAwaitingRequests} from './calendar-visibility';
import {withoutMonthlyMetadata} from './monthly-billing';
import{withBookingMemos}from'./memos';
import{withHoldWorkflows,shippingInformationEntered}from'./hold-workflow';
import {loadWarehouseClosures} from './warehouse-calendar-server';
import {applyExtensionFlags} from './extension-flags';
import{joinMonthlyImports}from'./monthly-continuity';
import{withShippingRecord,transportFromParsed,transportFromRequest}from'./shipping-record';
import{savedRentalItems}from'./rental-items';
import{linkedKitTracks,normalizeKitSourceEntries}from'./tezukuru-source';
import type{InventoryBusiness}from'./business';
import{omitConfirmedSources}from'./confirmation';
import{linkBookingBundles}from'./booking-bundles';
import type {SupabaseClient} from '@supabase/supabase-js';
import {ganttEntry,type InventoryRequest} from './gantt';
import{applyInventoryCopies}from'./copy-model';
import {extensionView} from './extension-view';
import {matchCapacityItem,type CapacityItem} from './availability';
import {importedBookings,type ImportedEntry} from './sheet-import';
import type {BoardBooking} from './board';
export type InventoryRecord={itemId:string;booking:BoardBooking;deleted?:boolean};
export type BookingEdit={booking_key:string;patch:Record<string,unknown>;deleted:boolean};
export type Assignment={group_key:string;item_id:string;unit_number:number|null};
export type InventorySyncJob={id:string;request_id:string|null;status:string;error:string|null;created_at:string};
export type InventoryModel={adminReservation?:boolean;warehouseClosures?:import('./warehouse-calendar').WarehouseClosure[];notes?:{text:string;source:string;from:string;to:string}[];business?:InventoryBusiness;syncJobs?:InventorySyncJob[];accessories?:CapacityItem[];items:CapacityItem[];staff:{id:string;name:string}[];records:InventoryRecord[];allRecords:InventoryRecord[];version:number};
export function applyInventoryEdits(base:InventoryRecord[],edits:BookingEdit[],assignments:Assignment[]):InventoryRecord[]{
 const bundled=linkBookingBundles(base);
 const recordsByKey = new Map(bundled.map(row=>[row.booking.key,row]));
 const editsByKey = new Map(edits.map(edit=>[edit.booking_key,edit]));
 const assigned = new Map(assignments.map(a=>[a.group_key+'\0'+a.item_id,a]));
 const common=new Map<string,{version:number;patch:Record<string,unknown>}>();
 for(const edit of edits){const record=recordsByKey.get(edit.booking_key);const shared=edit.patch.bundleCommon,version=edit.patch.bundleVersion;
  if(record?.booking.kind!=='request'&&record?.booking.bundleKey&&typeof version==='number'&&shared&&typeof shared==='object'&&!Array.isArray(shared)){
   const prior=common.get(record.booking.bundleKey);if(!prior||version>prior.version)common.set(record.booking.bundleKey,{version,patch:shared as Record<string,unknown>});
  }
 }
 return bundled.map(r=>{const edit=editsByKey.get(r.booking.key??''),patch={...edit?.patch,...common.get(r.booking.bundleKey!)?.patch};const itemId=typeof patch.item_id==='string'?patch.item_id:r.itemId;const b={...r.booking};if(typeof patch.staffExternal==='boolean')b.staffExternal=patch.staffExternal;if(patch.transport&&typeof patch.transport==='object')b.transport=patch.transport as import('./shipping-policy').TransportInput;for(const key of ['staff','store','start','end','from','to','delivery','pickup','status','managementNo'] as const)if(typeof patch[key]==='string')b[key]=patch[key] as string;
 for(const key of ['deliveryRequired','pickupRequired','manualUnitOverride','rotationOverride'] as const)if(typeof patch[key]==='boolean')b[key]=patch[key] as boolean;
 if(patch.from||patch.to)b.shippingBase={from:b.from,to:b.to};
 if(itemId!==r.itemId)b.sourceUnitSwitches=undefined;
 if(Array.isArray(patch.unitSwitches)){b.sourceUnitSwitches=undefined;b.unitSwitches=patch.unitSwitches as import('./unit-switches').UnitSwitch[];}
 if(Number.isInteger(patch.screenQuantity))b.screenQuantity=patch.screenQuantity as number;
 const a=assigned.get(b.group+'\0'+itemId);if(a&&a.unit_number!==(b.unitNumber??null))b.sourceUnitSwitches=undefined;b.unitNumber=a?a.unit_number:itemId===r.itemId?b.unitNumber??null:null;
 return {itemId,booking:b,deleted:edit?.deleted??false};});
}
export async function loadInventoryModel(db:SupabaseClient,baseUrl='',business:InventoryBusiness|'all'='allmight',options:{calendar?:boolean}={}):Promise<InventoryModel>{
  const loadRequests=async(signal:AbortSignal)=>{
   const rows:InventoryRequest[]=[];for(let offset=0;offset<=5000;offset+=500){const r=await db.from('requests').select('id,created_at,inventory_parent_request_id,status,management_no,parsed_data,approved_contents,approved_staff_name,approved_staff_external,company_staff_name_input,allmight_delivery_arrangement,allmight_pickup_arrangement,allmight_delivery_time,allmight_pickup_time,allmight_arrangement_updated_at,form_types!inner(kintone_app_id)').in('form_types.kintone_app_id',business==='all'?[10,49]:[business==='tezukuru'?49:10]).is('deleted_at',null).neq('status','rejected').order('id').abortSignal(signal).range(offset,Math.min(offset+499,5000));if(r.error)throw Error('申請を取得できませんでした');rows.push(...(r.data??[]) as InventoryRequest[]);if((r.data?.length??0)<500)break;}if(rows.length>5000)throw Error('申請件数が表示上限を超えています');
   return rows;
  };
  const batchDb=(await import('../supabase/admin')).createAdminClient();
  const { value:[rows,warehouseClosures,context,items,holds,imports,edits,assignments,batches], version }=await readInventorySnapshot(db, signal=>Promise.all([
   loadRequests(signal),
   loadWarehouseClosures(db,signal),
   readCalendarContext(db, ['repairs','stocks','plans','staff','deadlines','extensions','jobs','copies','confirmations','extension_flags','monthly_members'],signal),
   readInventoryRows(() => db.from('item_name_master').select('id,name,aliases,inventory_role,category,is_active,unit_number_start').in('category',business==='all'?['allmight','tezukuru']:[business]).order('sort_order').order('id'),signal),
   readInventoryRows(() => db.from('inventory_holds').select('id,created_at,batch_id,item_id,staff_id,external_staff_name,store_name,quantity,start_date,end_date,delivery_date,pickup_date,occupied_from,occupied_to,booking_status,management_no,background_screen_count,parent_booking_key,staff_members(name),inventory_hold_links(request_id,requests(status,deleted_at))').is('cancelled_at',null).order('id'),signal),
   readInventoryRows(() => db.from('inventory_sheet_entries').select('source_key,source_tab,source_cell,source_raw,source_lane,staff_name,store_name,management_no,start_date,end_date,request_id,hold_id,item_id,state').order('start_date').order('source_key'),signal),
   readInventoryRows(() => db.from('inventory_booking_edits').select('booking_key,patch,deleted').order('booking_key'),signal),
   readInventoryRows(() => db.from('inventory_unit_assignments').select('group_key,item_id,unit_number').order('group_key').order('item_id'),signal),
   readInventoryRows(() => batchDb.from('inventory_hold_batches').select('id,payload').order('id'),signal),
  ]));
  if(context.error || [items,holds,imports,edits,assignments,batches].some(r=>r.error))throw Error('在庫データを完全に取得できませんでした');
  const {staff,stocks,plans,extensions,jobs,copies,confirmations,extension_flags:extensionFlags,monthly_members:monthlyMembers,deadlines}=context.data;
  if(monthlyMembers.length>5000 || monthlyMembers.some(m=>!m.root_request_id))throw Error('月別の在庫情報を取得できませんでした');
  const inactiveIds=new Set(rows.filter(r=>!calendarRequestVisible(r)).map(r=>r.id));
  const manualReservations=new Set(copies.filter(c=>c.state!=='cancelled'&&inactiveIds.has(c.child_request_id)).map(c=>c.child_request_id));
  const requestRows=calendarRequestRows(rows,options.calendar===true,manualReservations),displayRequestIds=new Set(requestRows.map(r=>r.id)),visibleRequestIds=new Set((options.calendar?rows.filter(calendarRequestVisible):rows).map(r=>r.id));
  const monthlyByRequest=new Map(monthlyMembers.map(m=>[m.request_id,m]));
  const sourceEntries=normalizeKitSourceEntries((imports.data??[]) as (ImportedEntry&{source_lane:string})[]);
  const stockByItem=new Map(stocks.map(stock=>[stock.item_id,stock]));
  const batchById=new Map((batches.data??[]).map(batch=>[batch.id,batch.payload]));
  const editByKey=new Map((edits.data??[]).map(e=>[e.booking_key,e]));
  const capacityItems=(items.data??[]).filter(i=>(i.is_active||i.inventory_role==='rental_kit')&&(i.category==='allmight'||i.inventory_role==='rental_kit')).map(i=>({...i,...stockByItem.get(i.id),schedule:plans.filter(p=>p.item_id===i.id)}));const records:InventoryRecord[]=[];
  const itemById=new Map(capacityItems.map(i=>[i.id,i]));
  for(const row of extensionView(requestRows.map(r=>{const monthly=monthlyByRequest.get(r.id);return{...r,parsed_data:{...withoutMonthlyMetadata({...r.parsed_data,...r.approved_contents}),...(monthly?{_monthly_root:monthly.root_request_id,_monthly_index:monthly.position}:{})}};}),extensions)){const app=(row as any).form_types?.kintone_app_id;const tezu=app===49;const sourceKits=linkedKitTracks(sourceEntries.filter(e=>e.request_id===row.id) as (ImportedEntry&{source_lane:string})[]);if(tezu&&sourceKits.length&&!Array.isArray(row.parsed_data?._inventory_kit_names))row.parsed_data={...row.parsed_data,_inventory_kit_names:sourceKits.map(e=>itemById.get(e.itemId)?.name).filter(Boolean)};if(tezu&&Array.isArray(row.parsed_data?._inventory_rental_items))row.parsed_data={...row.parsed_data,_inventory_kit_names:savedRentalItems(row.parsed_data,capacityItems).flatMap(l=>Array.from({length:l.quantity},()=>l.name))};const e=ganttEntry(row,tezu?'tezukuru':'allmight');if(tezu&&e&&!e.items.length)continue;if(!e||!e.items.length)throw Error('日付・商品が未設定の申請があります。申請一覧を確認してください');for(const [slot,name]of e.items.entries()){const item=matchCapacityItem(name,capacityItems.filter(i=>tezu?i.inventory_role==='rental_kit':i.category==='allmight'));const track=sourceKits[slot]?.itemId===item?.id?sourceKits[slot]:undefined;if(!item)throw Error('商品マスタにない機材があります');records.push({itemId:item.id,booking:{key:`request:${e.id}:${slot}`,id:e.id,group:`${row.parsed_data?._monthly_root??e.inventory_root_id??e.id}:${slot}`,kind:'request',slotDelivery:slotDelivery(row.parsed_data??{},slot),staffExternal:(row as any).approved_staff_external===true||row.parsed_data?._inventory_external_staff===true,shippingInformationEntered:shippingInformationEntered(row.parsed_data??{},e.deliveryRequired!==false,e.pickupRequired!==false),holdCreatedAt:row.created_at,deliveryAddress:typeof row.parsed_data?.['配送住所']==='string'?row.parsed_data['配送住所']:undefined,transport:transportFromRequest(row as any),source:tezu&&track?`${name} ${track.segments.map(s=>`${s.number}号（${s.from}〜）`).join(' → ')}`:undefined,unitNumber:tezu?track?.segments[0]?.number:undefined,sourceUnitSwitches:tezu?track?.segments.slice(1).filter(s=>s.from>e.start&&s.from<=e.to).map(s=>({date:s.from,number:s.number})):undefined,staff:e.staff,store:e.store,managementNo:e.management_no??'',status:options.calendar&&manualReservations.has(e.id)?'hold':e.status,...(options.calendar&&manualReservations.has(e.id)?{calendarReservation:true}:{}),from:e.from,to:e.to,start:e.start,end:e.end,deliveryRequired:e.deliveryRequired,pickupRequired:e.pickupRequired,delivery:e.delivery,pickup:e.pickup,href:`${baseUrl}/admin/requests/${e.id}`,extension:!!e.inventory_parent_request_id||Number(row.parsed_data?._monthly_index??0)>0}});}}
  for(const h of (holds.data??[]) as any[]){if(!itemById.has(h.item_id))continue;const links=Array.isArray(h.inventory_hold_links)?h.inventory_hold_links:h.inventory_hold_links?[h.inventory_hold_links]:[];if(linkedHoldReplaced(links,visibleRequestIds,options.calendar===true))continue;if(h.quantity>1000)throw Error('仮押さえ台数が表示上限を超えています');const payload=batchById.get(h.batch_id)?.find((p:any)=>p.id===h.id);for(let slot=0;slot<h.quantity;slot++)records.push({itemId:h.item_id,booking:{key:`hold:${h.id}:${slot}`,id:h.id,group:`hold:${h.id}:${slot}`,kind:'hold',holdPhase:payload?.hold_phase,holdCreatedAt:h.created_at,shippingBase:payload?.shipping_base,transport:payload?.transport,bundleKey:`batch:${h.batch_id??h.id}`,deliveryRequired:h.delivery_date?true:h.occupied_from?false:undefined,pickupRequired:h.pickup_date?true:h.occupied_to?false:undefined,parentKey:h.parent_booking_key??undefined,staff:h.external_staff_name??h.staff_members?.name??'担当者未設定',staffExternal:!!h.external_staff_name,store:h.store_name,screenQuantity:h.background_screen_count??0,managementNo:h.management_no??'',status:h.booking_status??'hold',from:h.occupied_from??[h.start_date,h.delivery_date].filter(Boolean).sort()[0],to:h.occupied_to??[h.end_date,h.pickup_date].filter(Boolean).sort().at(-1),start:h.start_date,end:h.end_date,delivery:h.delivery_date??'',pickup:h.pickup_date??'',href:''}});}
  const inheritedScreenSlots=new Set<string>();
  for(const h of (holds.data??[]) as any[]){if(!itemById.has(h.item_id))continue;const links=Array.isArray(h.inventory_hold_links)?h.inventory_hold_links:h.inventory_hold_links?[h.inventory_hold_links]:[];for(const link of links){if(!link.requests||link.requests.deleted_at||link.requests.status==='rejected')continue;for(let slot=0;slot<h.quantity;slot++){const edit=editByKey.get(`hold:${h.id}:${slot}`);if(edit?.deleted)continue;const count=Number(edit?.patch?.screenQuantity??h.background_screen_count??0);if(!count)continue;const target=records.find(r=>r.booking.kind==='request'&&r.booking.id===link.request_id&&r.itemId===h.item_id&&!inheritedScreenSlots.has(r.booking.key!));if(target){target.booking.screenQuantity=count;inheritedScreenSlots.add(target.booking.key!);}}}}
  const authoritative=records.filter(r=>r.booking.kind==='request').map(r=>r.booking);
  for(const item of capacityItems){const source=sourceEntries.filter(e=>e.item_id===item.id) as (ImportedEntry&{source_lane:string})[];for(const b of importedBookings(source,records.filter(r=>r.itemId===item.id).map(r=>r.booking),authoritative)){const entry=source.find(e=>e.source_key===b.id)!;const digits=entry.source_lane.normalize('NFKC').match(/\d+/g);const raw=entry.source_lane.normalize('NFKC').trim();const n=/^\d+(?:\.0)?$/.test(raw)?Number(raw):digits?Number(digits.at(-1)):0;records.push({itemId:item.id,booking:{...b,key:`sheet:${b.id}`,unitNumber:n>0?n:null}});}}
  const allRecords=applyExtensionFlags(linkBookingBundles(applyInventoryCopies(joinMonthlyImports(records,edits.data??[],assignments.data??[],applyInventoryEdits(records,edits.data??[],assignments.data??[])),calendarCopyRows(copies,displayRequestIds,options.calendar===true),assignments.data??[])).map(r=>withShippingRecord(applySlotDelivery(r),itemById.get(r.itemId)?.name??'',warehouseClosures)),capacityItems,extensionFlags);const memoLinks=[...confirmations,...(holds.data??[]).flatMap((h:any)=>(Array.isArray(h.inventory_hold_links)?h.inventory_hold_links:h.inventory_hold_links?[h.inventory_hold_links]:[]).flatMap((l:any)=>Array.from({length:h.quantity},(_,slot)=>({source_key:`hold:${h.id}:${slot}`,request_id:l.request_id}))))];const workflowRecords=withHoldWorkflows(withBookingMemos(allRecords,edits.data??[],memoLinks),edits.data??[]);const memoRecords=options.calendar?markAwaitingRequests(workflowRecords,memoLinks,new Set(rows.filter(r=>!visibleRequestIds.has(r.id)).map(r=>r.id))):workflowRecords;const visibleRecords=withHoldDeadlines(omitConfirmedSources(memoRecords,[{parsed_data:{_inventory_confirmation_keys:confirmations.filter(c=>visibleRequestIds.has(c.request_id)).map(c=>c.source_key)}}]),deadlines);visibleRecords.push(...repairRecords(context.data.repairs,capacityItems));return {warehouseClosures,notes:sourceEntries.filter(e=>itemById.has(e.item_id)&&e.state==='skipped'&&e.source_raw?.includes('\"annotation\": true')).map(e=>({text:e.store_name,source:`${e.source_tab} ${e.source_cell}`,from:e.start_date,to:e.end_date})),business:business==='all'?undefined:business,syncJobs:jobs.filter(j=>!j.request_id||displayRequestIds.has(j.request_id)),items:capacityItems.filter(i=>!i.inventory_role||i.inventory_role==='rental_kit'),accessories:capacityItems.filter(i=>i.inventory_role==='background_screen'),staff,allRecords:visibleRecords,records:visibleRecords.filter(r=>!r.deleted),version};
}
