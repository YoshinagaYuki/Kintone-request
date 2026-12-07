import {readBillingPreference,validateBillingPreference} from '../billing-preference';
import type {MonthlyBill} from './monthly-billing';
/** Honor the applicant's exact invoice rows; never expand the final usage date. */
export function requestedMonthlyBills(parsed:Record<string,unknown>):MonthlyBill[]{
 if(!parsed._billing_request&&!parsed['請求分割希望'])return [];
 const input=readBillingPreference(parsed._billing_request);
 const rows=validateBillingPreference(input,String(parsed._inventory_usage_start||parsed['利用開始日']||''),String(parsed._inventory_usage_end||parsed['利用最終日']||''));
 return rows.map((r,i)=>({...r,sales:'',delivery:i||parsed._inventory_delivery_required===false?'':String(parsed['配送日付']||''),pickup:i<rows.length-1||parsed._inventory_pickup_required===false?'':String(parsed['集荷日付']||'')}));
}
