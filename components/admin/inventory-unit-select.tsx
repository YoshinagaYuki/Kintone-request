"use client";
import{useContext,useMemo,useEffect,useState}from'react';
import {InventoryUnitOptionsContext} from './inventory-unit-options-context';
import {manualSlotSchedule} from '@/lib/inventory/manual-assignment';
import {inventoryUnitOptions,manualUnitOptions} from '@/lib/inventory/unit-options';
const pending=new Map<string,Promise<any>>();
export type InventoryUnitChoice=number|null|'auto';
export function InventoryUnitSelect({itemId,from,to,group='',value,onChange,label='機器番号',disabled=false,version=0,manualRange,manualSelection=false}:{manualSelection?:boolean;manualRange?:{from:string;to:string};version?:number;itemId:string;from:string;to:string;group?:string;value:InventoryUnitChoice;onChange:(value:InventoryUnitChoice)=>void;label?:string;disabled?:boolean}){
 const context=useContext(InventoryUnitOptionsContext);
 const local=useMemo(()=>{if(!context||!itemId||!from||!to)return null;try{const strict=inventoryUnitOptions(context.model,itemId,from,to,context.schedule.filter(s=>s.group_key!==group));if(!manualRange)return strict;const hard=inventoryUnitOptions(context.model,itemId,manualRange.from,manualRange.to,manualSlotSchedule(context.model.records).filter(s=>s.group_key!==group));return manualUnitOptions(strict,hard);}catch{return null;}},[context,itemId,from,to,group,manualRange?.from,manualRange?.to]);
 const[units,setUnits]=useState<{number:number;available:boolean;reason:string;reserve?:boolean;bufferOnly?:boolean}[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState('');
 useEffect(()=>{if(local){setLoading(false);setError('');return;}let active=true;setUnits([]);setError('');if(!itemId||!from||!to){setLoading(false);return;}setLoading(true);const url='/api/admin/inventory/units?'+new URLSearchParams({item_id:itemId,from,to,group,version:String(version),...(manualRange?{manual_from:manualRange.from,manual_to:manualRange.to}:{})});let request=pending.get(url);if(!request){request=fetch(url).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error);return data;}).finally(()=>pending.delete(url));pending.set(url,request);}request.then(data=>{if(active)setUnits(data.units);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[itemId,from,to,group,version,local,manualRange?.from,manualRange?.to]);
 const options=local??units;
 const bufferOnly=manualSelection && manualRange && options.some(u=>u.number===value && u.bufferOnly);
 return <label className="block text-xs font-medium text-slate-600">{label}<select aria-label={label} className="mt-1 block w-full rounded-lg border p-2 text-sm text-slate-900" disabled={disabled||(!local&&loading)} value={value??''} onChange={e=>onChange(e.target.value==='auto'?'auto':e.target.value?Number(e.target.value):null)}><option value="auto">自動選択（保存時に空き番号を確保）</option><option value="">未割当（後で番号を指定）</option>{typeof value==='number'&&!options.some(u=>u.number===value)&&<option value={value}>{value}号</option>}{options.map(u=><option key={u.number} value={u.number} disabled={!u.available&&u.number!==value}>{u.number}号{u.reserve?' · 予備':''}{u.reason?` · ${u.reason}`:''}</option>)}</select>{!local&&loading&&<span className="text-[10px]">確保期間の空きを確認中…</span>}{
   bufferOnly
    ? <span role="status" className="mt-1 block text-xs font-normal leading-5 text-amber-800">余裕期間のみ重複します。保存時の確認で「OK」を押すと、{value}号機を指定できます。</span>
    : <span className="mt-1 block text-[10px] font-normal text-slate-500">保存時に番号が重なる場合は、空き番号へ自動で振り替えます。</span>
  }{error&&<span role="alert" className="text-red-700">{error}</span>}</label>;
}
