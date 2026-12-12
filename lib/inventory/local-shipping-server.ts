import 'server-only';
import {createAdminClient} from '../supabase/admin';
import {issueManagementNumber} from '../kintone/numbering';
import {findRecords,getRecord,registerRecord,updateRecord} from '../kintone/client';
import {executeLocalShipping} from './local-shipping-flow';
import type {LocalBooking} from './custom-category';
export async function syncLocalShipping(id:string){
 const db=createAdminClient(),token=crypto.randomUUID();
 const claim=await db.rpc('claim_local_shipping',{p_id:id,p_token:token});if(claim.error)throw Error('配送連携の開始に失敗しました');if(!claim.data)return;
 const {booking:b,item_name,business_name,staff_name}=claim.data as {booking:LocalBooking;item_name:string;business_name:string;staff_name:string};
 const app=Number(process.env.KINTONE_APP_ID_SHIPPING??11);
 const persist=async(patch:Record<string,unknown>)=>{const result=await db.from('inventory_local_shipping_jobs').update({...patch,updated_at:new Date().toISOString()}).eq('booking_id',id).eq('lease_token',token).select('booking_id');if(result.error||!result.data?.length)throw Error('配送連携の保存権限を確認できません');};
 try{
  await executeLocalShipping({booking:b,itemName:item_name,businessName:business_name,staffName:staff_name,managementNo:claim.data.job.management_no,shippingRecordId:claim.data.job.shipping_record_id},{issue:issueManagementNumber,persist,find:number=>findRecords(app,`管理番号 = "${number}" limit 2`,['$id','補足欄']),read:id=>getRecord(app,id),create:record=>registerRecord(app,record),update:(id,record,revision)=>updateRecord(app,id,record,revision)});
  await persist({status:'succeeded',synced_revision:b.revision,lease_until:null,lease_token:null,error:null});
 }catch{
  await persist({status:'failed',error:'配送管理へ反映できませんでした。保存内容は保持されています。時間をおいて再連携してください。',lease_until:new Date(Date.now()+180000).toISOString(),lease_token:null});
  throw Error('申請は保存しましたが、配送連携が完了していません。再連携してください');
 }
}
