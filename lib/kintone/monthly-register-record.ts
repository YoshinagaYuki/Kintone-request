import 'server-only';
import {createAdminClient} from '../supabase/admin';
import {registerRecord,findRecords,KintoneApiError} from './client';
import type {KintoneRecord} from './mapper';
import {createMonthlyRecord} from '../inventory/monthly-registration';
/** A timed-out create is recovered by its marker, or stopped for review; never blindly create twice. */
export async function registerMonthlyRecord(app:number,requestId:string,record:KintoneRecord){
 const db=createAdminClient(),marker=`monthly-billing:${requestId}`;if(app===10)record.external_project_id={value:marker};
 return createMonthlyRecord({find:app===10?async()=>(await findRecords(app,`external_project_id = "${marker}" limit 2`,['$id'])).map(r=>String(r.$id.value)):undefined,
 claim:async()=>{const r=await db.from('monthly_billing_members').update({registration_attempted:true}).eq('request_id',requestId).eq('registration_attempted',false).select('request_id').maybeSingle();if(r.error)throw Error('月別登録の開始状態を確認できません');return !!r.data;},
 create:()=>registerRecord(app,record),reset:async()=>{await db.from('monthly_billing_members').update({registration_attempted:false}).eq('request_id',requestId);},definitelyRejected:e=>e instanceof KintoneApiError&&e.status>=400&&e.status<500});
}
