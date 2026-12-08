import {applyApprovalFees,DELIVERY_FEE_KEY,RENTAL_FEE_KEY} from '../approval-fees';
import {loadRentalPricing} from '../allmight/price-catalog';
import {mapInventoryChangedFields} from './change-mapping';
import{applyInventoryArrangements}from'./charter';
import{normalizeRecordItems}from'../item-normalizer';
import{applyRentalUsageDates}from'./confirmation-shipping';
import{rentalNote}from'./rental-items';
import'server-only';
import type{SupabaseClient}from'@supabase/supabase-js';import{getRecord,findRecords}from'../kintone/client';import{type FieldMapping,type KintoneRecord}from'../kintone/mapper';import{getVersionedConfig}from'../form-types';import{applyAllmightPricing}from'../allmight/pricing';import{SHIPPING_FIELD_MAPPING,EQUIPMENT_CODE_FIELDS,resolveEquipmentCode}from'../kintone/shipping-mapping';import type{PreparedRecordUpdate}from'./sync-model';import{ALLMIGHT_FMT_LABELS as L,equipmentLabel}from'../allmight-fmt';
export async function prepareInventoryKintoneChange(db:SupabaseClient,request:any,parsed:Record<string,unknown>):Promise<PreparedRecordUpdate[]>{
 if(!request.kintone_record_id)return[];if(request.status!=='registered')throw Error('kintone登録処理が完了してから編集してください');if(!/^\d+$/.test(request.management_no??''))throw Error('申請の管理番号を確認してください');
 const config=await getVersionedConfig(db,request.form_type_id,request.form_type_version);const mapping=(config?.field_mapping??request.form_types?.field_mapping)as FieldMapping;if(!mapping?.mappings)throw Error('申請時点のkintoneマッピングがありません');
 const changed=new Set(Object.keys(parsed).filter(k=>JSON.stringify(parsed[k]??'')!==JSON.stringify(request.parsed_data?.[k]??'')));
 const shippingChanges=([['delivery','_inventory_delivery_required','手配種別'],['pickup','_inventory_pickup_required','集荷_手配種別']] as const).filter(([,key])=>changed.has(key)&&(parsed[key]===false||request.parsed_data?.[key]===false));
 const arrangementChanged=changed.has('_inventory_transport');
 const selected=mapping.mappings.filter(m=>changed.has(m.fmt_label)).map(m=>((m.fmt_label===L.deliveryDate&&parsed['_inventory_delivery_required']===false)||(m.fmt_label===L.pickupDate&&parsed['_inventory_pickup_required']===false))?{...m,required:false}:m);const rentalChanged=request.form_types?.kintone_app_id===49&&changed.has('レンタル品一覧');const usageChanged=request.form_types?.kintone_app_id===49&&['_inventory_usage_start','_inventory_usage_end'].some(k=>changed.has(k));const feesChanged=changed.has(DELIVERY_FEE_KEY)||changed.has(RENTAL_FEE_KEY);if(!selected.length&&!shippingChanges.length&&!rentalChanged&&!usageChanged&&!arrangementChanged&&!feesChanged)return[];
 const mapped=mapInventoryChangedFields(parsed,selected);if(!mapped.ok)throw Error(mapped.errors.join(' / '));const app=request.form_types?.kintone_app_id===49?49:10;const source=await getRecord(app,String(request.kintone_record_id));const patch:KintoneRecord={...mapped.record};if(rentalChanged)patch['文字列__複数行_']={value:rentalNote(String(source.record['文字列__複数行_']?.value??''),String(parsed['レンタル品一覧']??''))};for(const[kind,key,code]of shippingChanges){patch[code]={value:parsed[key]===false?'手配不要':'通常配送'};if(parsed[key]===false)patch[kind==='delivery'?'納品_日付':'集荷_日付']={value:''};}
 for(const m of selected)if(!parsed[m.fmt_label])patch[m.kintone_code]={value:''};
 applyInventoryArrangements(patch,parsed);
 if(app===10)await normalizeRecordItems(db,'オールマイト',patch);
 const pricingChanged=[L.usageStart,L.usageEnd,...Array.from({length:5},(_,i)=>equipmentLabel(i+1))].some(k=>changed.has(k));
 if(pricingChanged&&app===10){const current:KintoneRecord={};for(const[k,v]of Object.entries(source.record))if(typeof v.value==='string')current[k]={value:v.value};Object.assign(current,patch);const result=applyAllmightPricing(current,await loadRentalPricing(db));if(result.warnings.length&&parsed[RENTAL_FEE_KEY]==null)throw Error('料金を確定できません：'+result.warnings.join(' / '));for(const code of ['利用日数','利用金額','利用金額_0','利用金額_1','利用金額_2','利用金額_3'])if(current[code])patch[code]=current[code];}
 if(app===10&&(pricingChanged||feesChanged||parsed[RENTAL_FEE_KEY]!=null)){
  const merged:KintoneRecord={};for(const[k,v]of Object.entries(source.record))if(typeof v.value==='string'||v.value===null)merged[k]={value:String(v.value??'')};Object.assign(merged,patch);
  applyApprovalFees(merged,parsed,10);for(const code of ['配送費','調整額'])if(merged[code])patch[code]=merged[code];patch.external_project_id={value:`rental-management:${request.id}`};
 }
 if(app===49)applyRentalUsageDates(patch,parsed);
 const updates:PreparedRecordUpdate[]=[];function prepare(app:number,id:string,record:Record<string,{value:unknown}>,desired:KintoneRecord){const before:KintoneRecord={},after:KintoneRecord={};for(const[k,v]of Object.entries(desired)){if(JSON.stringify(record[k]?.value??'')===JSON.stringify(v.value))continue;const old=record[k]?.value??'';if(typeof old!=='string'&&!Array.isArray(old))throw Error('更新対象のkintone項目型を確認してください');before[k]={value:old as string|string[]};after[k]=v;}if(Object.keys(after).length)updates.push({app,id,before,after});}
 prepare(app,String(request.kintone_record_id),source.record,patch);
 const shippingPatch:KintoneRecord={};for(const m of SHIPPING_FIELD_MAPPING)if(patch[m.from])shippingPatch[m.to]=patch[m.from];for(const pair of EQUIPMENT_CODE_FIELDS)if(shippingPatch[pair.equipmentField]){const name=String(shippingPatch[pair.equipmentField].value);const code=resolveEquipmentCode(name);if(name&&!code)throw Error('配送機器のコードを確認してください');shippingPatch[pair.codeField]={value:code??''};}
 if(Object.keys(shippingPatch).length){const found=await findRecords(11,`管理番号 = "${request.management_no}"`,['$id']);if(found.length!==1)throw Error('配送管理の同じ管理番号が1件に特定できません。申請の配送連携を確認してください');const id=String(found[0].$id?.value??'');const shipping=await getRecord(11,id);prepare(11,id,shipping.record,shippingPatch);}
 return updates;
}
