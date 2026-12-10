import type {KintoneRawRecord} from '../kintone/client';
export const CARRIER_TRACKING_SITES={seino:{label:'西濃運輸',url:'https://track.seino.co.jp/cgi-bin/gnpquery.pgm'},sagawa:{label:'佐川急便',url:'https://k2k.sagawa-exp.co.jp/p/sagawa/web/okurijoinput.jsp'},jitbox:{label:'JITBOX',url:'https://boxtoi.jitbox.co.jp/boxtoi/inquiry'}} as const;
export type ShipmentDirection={carrier:string;number:string;url:string};
export type ShipmentTracking={delivery:ShipmentDirection;pickup:ShipmentDirection;found:boolean;ambiguous?:boolean};
export function safeTrackingUrl(value:string){try{const url=new URL(value);if(url.protocol==='https:'&&Object.values(CARRIER_TRACKING_SITES).some(site=>url.hostname===new URL(site.url).hostname)&&!url.username&&!url.password)return url.href;}catch{}return '';}
export function carrierTrackingLink(carrier:keyof typeof CARRIER_TRACKING_SITES,number:string){const site=CARRIER_TRACKING_SITES[carrier];const digits=number.normalize('NFKC').replace(/[-\s]/g,'');return carrier==='seino'&&/^\d{10}$/.test(digits)?`${site.url}?GNPNO1=${digits}`:site.url;}
export function shipmentTracking(records:KintoneRawRecord[]):ShipmentTracking{
 const empty=()=>({carrier:'',number:'',url:''});
 if(records.length!==1)return {delivery:empty(),pickup:empty(),found:records.length>0,...(records.length>1?{ambiguous:true}:{})};
 const r=records[0],text=(key:string)=>typeof r[key]?.value==='string'?String(r[key].value).trim():'';
 return {found:true,delivery:{carrier:text('carrier_ship'),number:text('tracking_no_ship'),url:safeTrackingUrl(text('tracking_url_ship'))},pickup:{carrier:text('carrier_pickup'),number:text('tracking_no_pickup'),url:safeTrackingUrl(text('tracking_url_pickup'))}};
}
export const SHIPMENT_TRACKING_FIELDS=['管理番号','carrier_ship','tracking_no_ship','tracking_url_ship','carrier_pickup','tracking_no_pickup','tracking_url_pickup'];
/** Never combine different shipments or directions. Warehouse record wins as a whole. */
export async function fetchShipmentTracking(number:string,businessApp:number,shippingApp:number,find:(app:number,query:string,fields:string[])=>Promise<KintoneRawRecord[]>){
 if(!/^\d{1,20}$/.test(number))throw Error('管理番号を確認してください');
 const query=`管理番号 = "${number}" limit 2`;
 const warehouse=await find(shippingApp,query,SHIPMENT_TRACKING_FIELDS);
 return shipmentTracking(warehouse.length?warehouse:await find(businessApp,query,SHIPMENT_TRACKING_FIELDS));
}
export type StoredShipment={tracking:ShipmentTracking;checked_at:string;source:'kintone'|'rental'};
export async function readShipmentTracking(cached:StoredShipment|null,refresh:boolean,ports:{now:()=>string;fetch:()=>Promise<ShipmentTracking>;save:(tracking:ShipmentTracking,checkedAt:string)=>Promise<StoredShipment>}){
 const checkedAt=ports.now();
 if(cached&&(cached.source==='rental'||!refresh&&Date.parse(checkedAt)-Date.parse(cached.checked_at)<5*60*1000))return {...cached,stale:false};
 try{const tracking=await ports.fetch();if(tracking.ambiguous)return {tracking,checked_at:checkedAt,source:'kintone' as const,stale:false,warning:'同じ管理番号が複数あります。追跡番号を特定できません。'};
 // Do not replace an existing shipment with an unverified absence.
 if(!tracking.found&&cached)return {...cached,stale:true,warning:'連携先に該当情報が見つからないため、保存済みの情報を表示しています。'};
 const stored=await ports.save(tracking,checkedAt);return {...stored,stale:false};
 }catch(error){if(cached)return {...cached,stale:true,warning:'最新情報を取得できないため、保存済みの情報を表示しています。'};throw error;}
}
