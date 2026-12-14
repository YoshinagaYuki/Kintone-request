import type {KintoneRecord} from '../kintone/mapper';
import type {KintoneRawRecord} from '../kintone/client';
import type {LocalBooking} from './custom-category';
import {localShippingRecord,assertLocalShippingSaved} from './local-shipping';
export type LocalShippingPorts={issue:()=>Promise<string>;persist:(patch:Record<string,unknown>)=>Promise<void>;find:(number:string)=>Promise<KintoneRawRecord[]>;read:(id:string)=>Promise<{record:KintoneRawRecord;revision:string}>;create:(record:KintoneRecord)=>Promise<{recordId:string}>;update:(id:string,record:KintoneRecord,revision:string)=>Promise<unknown>};
export async function executeLocalShipping(input:{booking:LocalBooking;itemName:string;businessName:string;staffName:string;managementNo?:string|null;shippingRecordId?:string|null;slotNames?:string[]},ports:LocalShippingPorts){
 let number=input.managementNo??'';
 if(!number){number=await ports.issue();await ports.persist({management_no:number});}
 const expected=localShippingRecord(input.booking,number,input.itemName,input.businessName,input.staffName,input.slotNames),existing=await ports.find(number);
 if(existing.length>1)throw Error('配送管理に同じ管理番号が複数あります');
 let recordId=String(existing[0]?.$id?.value??'');
 if(recordId){
  if(!String(existing[0]['補足欄']?.value??'').includes(`[rental-local:${input.booking.id}]`))throw Error('管理番号の転記先がこの案件と一致しません');
  const current=await ports.read(recordId);await ports.update(recordId,expected,current.revision);
 }else{
  if(input.shippingRecordId)throw Error('連携済みの配送レコードが見つかりません。重複防止のため確認が必要です');
  recordId=(await ports.create(expected)).recordId;
 }
 await ports.persist({shipping_record_id:recordId});
 const saved=await ports.read(recordId);assertLocalShippingSaved(expected,saved.record);
 return {recordId,managementNo:number};
}
