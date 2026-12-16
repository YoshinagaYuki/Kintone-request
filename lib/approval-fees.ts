import type {KintoneRecord} from './kintone/mapper';
export const DELIVERY_FEE_KEY='_approved_delivery_fee';
export const RENTAL_FEE_KEY='_internal_rental_fee';
export function parseFee(value:unknown,label:string){if(value===''||value===null)return null;if(typeof value!=='string'&&typeof value!=='number')throw Error(`${label}は0以上の整数で入力してください`);const text=String(value).trim();if(!/^\d{1,9}$/.test(text))throw Error(`${label}は0〜999999999円の整数で入力してください`);return String(Number(text));}
export function approvalFees(data:Record<string,unknown>,body:Record<string,unknown>){const result={...data};for(const [field,key,label]of [['delivery_fee',DELIVERY_FEE_KEY,'配送費'],['rental_fee',RENTAL_FEE_KEY,'レンタル費用']]as const)if(body[field]!==undefined){const fee=parseFee(body[field],label);if(fee===null)delete result[key];else result[key]=fee;}return result;}
export const EQUIPMENT_AMOUNT_CODES=['利用金額','利用金額_0','利用金額_1','利用金額_2','利用金額_3'] as const;
export function approvedRentalTarget(data:Record<string,unknown>,delivery:unknown){
 if(data[RENTAL_FEE_KEY]==null)return null;
 const rental=Number(parseFee(data[RENTAL_FEE_KEY],'機器代'));
 const shipping=Number(parseFee(delivery==null||delivery===''?'0':delivery,'配送費'));
 const total=rental+shipping;if(!Number.isSafeInteger(total)||total>999999999)throw Error('税抜合計を確認してください');return String(total);
}
/** Calculated totals are read-only. Adjust the writable discount so total = rental + delivery. */
export function applyApprovalFees(record:KintoneRecord,data:Record<string,unknown>,appId=10){
 if(data[DELIVERY_FEE_KEY]!=null)record['配送費']={value:parseFee(data[DELIVERY_FEE_KEY],'配送費')??''};
 if(appId!==10)return;
 const target=approvedRentalTarget(data,record['配送費']?.value);if(target===null)return;
 let equipment=0;for(const code of EQUIPMENT_AMOUNT_CODES){const v=record[code]?.value;if(v===undefined||v===null||v==='')continue;const n=Number(v);if(!Number.isFinite(n))throw Error('機器代の計算値を確認してください');equipment+=n;}
 const shipping=Number(record['配送費']?.value||0);
 record['調整額']={value:String(equipment+shipping-Number(target))};
}

/** An application text edit must not erase approval-only amounts or trust client metadata. */
export function savedApprovalFees(data:Record<string,unknown>){return Object.fromEntries([DELIVERY_FEE_KEY,RENTAL_FEE_KEY].filter(key=>data[key]!==undefined).map(key=>[key,data[key]]));}

/** Do not submit an untouched blank as a request to clear an agreed amount. */
export function changedApprovalFees(
  initial: { approvedDeliveryFee?: string; approvedRentalFee?: string },
  delivery: string,
  rental: string,
) {
  return {
    ...(delivery !== (initial.approvedDeliveryFee ?? "") && { delivery_fee: delivery }),
    ...(rental !== (initial.approvedRentalFee ?? "") && { rental_fee: rental }),
  };
}
