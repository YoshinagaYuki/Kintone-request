"use client";
import type {BoardBooking} from '@/lib/inventory/board';
import type {InventoryRecord} from '@/lib/inventory/model';
import {HoldDeadlineActions} from './hold-deadline-actions';
export function InventoryHoldWorkflow({booking,records,version,category,onSaved,allowCancel=true}:{booking:BoardBooking;records:InventoryRecord[];version:number;category?:string;allowCancel?:boolean;onSaved:()=>void}){
 if(booking.status==='registered')return <p className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">本登録</p>;
 if(booking.status!=='hold')return null;
 const linked=records.filter(r=>!r.deleted&&(r.booking.key===booking.key||!!booking.bundleKey&&r.booking.bundleKey===booking.bundleKey));
 return <HoldDeadlineActions key={`${booking.key}:${version}`} category={category} records={linked} version={version} allowRelease={allowCancel} onSaved={onSaved}/>;
}
