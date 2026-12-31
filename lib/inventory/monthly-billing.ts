import {salesLabel} from "../sales-month";
import {addDays,validDate} from './gantt';
export type MonthlyBill={month:string;start:string;end:string;delivery:string;pickup:string;sales:string};
export function monthlyBills(start:string,end:string,delivery='',pickup=''):MonthlyBill[]{
 if(!validDate(start)||!validDate(end)||start>end)return[];
 const result:MonthlyBill[]=[];let day=start;
 while(day<=end){if(result.length>=24)throw Error('月別登録は24か月までです');const month=day.slice(0,7);const next=addDays(`${month}-28`,4).slice(0,7)+'-01';const last=addDays(next,-1);result.push({month,start:day,end:end<last?end:last,delivery:result.length?'':delivery,pickup:end<=last?pickup:'',sales:''});day=next;}
 return result;
}
type BillingRange = Pick<MonthlyBill, "start" | "end" | "delivery" | "pickup">;

export function canSplitRange({ start, end }: BillingRange) {
  if (!validDate(start) || !validDate(end) || start > end || start < "2000-01-01" || end > "2100-12-31") return false;
  const months = (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
    Number(end.slice(5, 7)) - Number(start.slice(5, 7));
  return months < 24;
}

/** Follow the booking until the administrator edits individual billing rows. */
export function followMonthlyShipping(rows: MonthlyBill[], before: BillingRange, after: BillingRange): MonthlyBill[] {
  if (!rows.length || !canSplitRange(after)) return rows;
  if ((before.start !== after.start || before.end !== after.end) && canSplitRange(before)) {
    const original = monthlyBills(before.start, before.end, before.delivery, before.pickup);
    if (original.length === rows.length && rows.every((row, i) =>
      !row.sales && row.month === original[i].month && row.start === original[i].start &&
      row.end === original[i].end && row.delivery === original[i].delivery && row.pickup === original[i].pickup
    )) return monthlyBills(after.start, after.end, after.delivery, after.pickup);
  }
  if (before.delivery === after.delivery && before.pickup === after.pickup) return rows;
  return rows.map((row, i) => ({
    ...row,
    delivery: i === 0 && row.delivery === before.delivery ? after.delivery : row.delivery,
    pickup: i === rows.length - 1 && row.pickup === before.pickup ? after.pickup : row.pickup,
  }));
}
export function validateMonthlyBills(value:unknown):MonthlyBill[]{
 if(!Array.isArray(value)||value.length<2||value.length>24)throw Error('月別登録は2〜24か月で指定してください');
 const rows:MonthlyBill[]=value.map((r,i)=>{if(!r||!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)||!validDate(r.start)||!validDate(r.end)||r.start>r.end||r.start<'2000-01-01'||r.end>'2100-12-31')throw Error(`${i+1}件目の利用期間を確認してください`);if(typeof r.sales!=='string'||r.sales!==''&&!/^\d{1,9}$/.test(r.sales))throw Error(`${r.month}の売上は0以上の整数で入力してください`);for(const key of ['delivery','pickup'])if(r[key]!==''&&!validDate(r[key]))throw Error('納品・集荷の日付を確認してください');return{month:r.month,start:r.start,end:r.end,delivery:r.delivery,pickup:r.pickup,sales:r.sales===''?'':String(Number(r.sales))};});
 if(new Set(rows.map(r=>r.month)).size!==rows.length)throw Error('同じ請求月を重複して登録できません');
 for(const[r,i]of rows.map((r,i)=>[r,i]as const)){if(i&&r.start!==addDays(rows[i-1].end,1))throw Error('月ごとの利用期間は、重複や空白がないよう続けてください');if(i&&r.delivery||i<rows.length-1&&r.pickup)throw Error('納品は最初の月、集荷は最後の月だけ指定してください');if(r.delivery&&r.delivery>r.start||r.pickup&&r.pickup<r.end)throw Error('納品日は開始日以前、集荷日は終了日以降にしてください');}
 return rows;
}
export function monthlyParsed(base:Record<string,unknown>,row:MonthlyBill,root:string,index:number){const {_internal_rental_fee:wholeReservationFee,...monthlyBase}=base;return{...monthlyBase,_billing_request:'','請求分割希望':'','利用開始日':row.start,'利用最終日':row.end,_inventory_usage_start:row.start,_inventory_usage_end:row.end,'配送日付':row.delivery,'集荷日付':row.pickup,'◯月分として請求':salesLabel(row.month),_inventory_delivery_required:!!row.delivery,_inventory_pickup_required:!!row.pickup,_monthly_root:root,_monthly_index:index,_monthly_sales:row.sales,...(index?{_approved_delivery_fee:'0'}:{})};}

export function withoutMonthlyMetadata<T extends Record<string,unknown>>(data:T):T{return Object.fromEntries(Object.entries(data).filter(([key])=>!key.startsWith('_monthly_'))) as T;}
