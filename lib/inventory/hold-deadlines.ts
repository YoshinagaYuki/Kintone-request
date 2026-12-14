import type {InventoryRecord} from './model';
export type HoldDeadline={case_key:string;source_keys:string[];deadline_date:string|null;review_state:'open'|'checking';revision:number;updated_at:string};
export function withHoldDeadlines(records:InventoryRecord[],deadlines:HoldDeadline[]):InventoryRecord[]{
 return records.map(r=>{const state=deadlines.filter(d=>d.case_key===(r.booking.bundleKey??r.booking.key)||d.source_keys.includes(r.booking.key??'')||r.booking.monthlySourceKeys?.some(k=>d.source_keys.includes(k))).sort((a,b)=>b.updated_at.localeCompare(a.updated_at))[0];return state?{...r,booking:{...r.booking,holdDeadlineDate:state.deadline_date??undefined,holdReviewState:state.review_state}}:r;});
}
export const japanDay=(ms:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date(ms));
