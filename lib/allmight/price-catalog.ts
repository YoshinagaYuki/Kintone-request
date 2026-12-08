import type {SupabaseClient} from '@supabase/supabase-js';
import type {PricingRow} from './pricing';
export const PRICE_KEYS=['d3','d14','d21','month','extra'] as const;
export function validateRentalPricing(value:unknown):PricingRow{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('料金表を確認してください');
 const result:PricingRow={};for(const k of PRICE_KEYS){const v=(value as Record<string,unknown>)[k];if(v===null||v===undefined||v==='')continue;if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>999999999)throw Error('料金は0〜999999999円の整数で入力してください');result[k]=v;}return result;
}
/** Product master owns prices; code contains only the calculation algorithm. */
export async function loadRentalPricing(db:SupabaseClient){
 const r=await db.from('item_name_master').select('name,rental_pricing').eq('category','allmight');if(r.error)throw Error('商品マスタの料金表を取得できません');
 return Object.fromEntries((r.data??[]).map(i=>[i.name,validateRentalPricing(i.rental_pricing??{})]));
}
