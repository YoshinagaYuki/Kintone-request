import type {ShippingRequirements} from './shipment-requirements';
import {addDays,validDate} from './gantt';
import {initialInventoryDates,type InventoryDates} from './date-defaults';
import type {ShippingRange} from './range-picker';
/** Rental dates are authoritative. Explicit shipping edits survive rental changes. */
export function rentalHoldDates(rental:ShippingRange,shipping:ShippingRange,manual:readonly string[]=[],requirements?:ShippingRequirements):InventoryDates{
 const start=rental.delivery,end=rental.pickup;
 const delivery=manual.includes('delivery')?shipping.delivery:validDate(start)?addDays(start,-1):'';
 const pickup=manual.includes('pickup')?shipping.pickup:validDate(end)?addDays(end,1):'';
 const {deliveryRequired=true,pickupRequired=true}=requirements??{};
 return {...initialInventoryDates(start,end,delivery,pickup,start,end,deliveryRequired,pickupRequired),delivery:deliveryRequired?delivery:'',pickup:pickupRequired?pickup:''};
}
export function rentalHoldError(d:InventoryDates){
 if(!validDate(d.start)||!validDate(d.end))return 'レンタル開始日と終了日を選択してください';
 if((d.deliveryRequired!==false&&!validDate(d.delivery))||(d.pickupRequired!==false&&!validDate(d.pickup)))return '配送日と集荷日を入力してください';
 if([d.start,d.end,d.delivery,d.pickup].filter(Boolean).some(v=>v<'2000-01-01'||v>'2100-12-31'))return '2000〜2100年の日付を選んでください';
 if(d.end<d.start)return 'レンタル終了日は開始日以降にしてください';
 if(d.delivery>d.start)return '配送日はレンタル開始日以前にしてください';
 if(d.pickup&&d.pickup<d.end)return '集荷日はレンタル終了日以降にしてください';
 return '';
}
