import type {SupabaseClient} from '@supabase/supabase-js';
/** Use persisted admin-operation provenance, never applicant-editable payload flags. */
export async function isInventoryCreatedRequest(db:SupabaseClient,id:string):Promise<boolean>{
 const results=await Promise.all([
  db.from('inventory_confirmation_sources').select('request_id').eq('request_id',id).limit(1),
  db.from('inventory_copy_requests').select('child_request_id').eq('child_request_id',id).limit(1),
  db.from('monthly_billing_members').select('request_id').eq('request_id',id).neq('position',0).limit(1),
  db.from('inventory_extensions').select('child_request_id').eq('child_request_id',id).limit(1),
 ]);
 if(results.some(r=>r.error))throw Error('申請の入力元を確認できないため通知を中止しました');
 return results.some(r=>!!r.data?.length);
}
export const silentNotificationKind=(kind?:string)=>kind==='internal'||kind==='extension';
