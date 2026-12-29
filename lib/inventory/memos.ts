import type{InventoryRecord,BookingEdit}from'./model';
export function inventoryMemo(value:unknown){if(typeof value!=='string'||value.length>2000)throw Error('メモは2000文字以内で入力してください');return value.trim();}
export function withBookingMemos(records:InventoryRecord[],edits:BookingEdit[],links:{source_key:string;request_id:string}[]=[]){const byKey=new Map(edits.filter(e=>typeof e.patch.memo==='string').map(e=>[e.booking_key,e.patch.memo as string]));
 const inherited=new Map<string, Set<string>>();
 for (const link of links) {
  const note=byKey.get(link.source_key);
  if(!note)continue;
  const group=inherited.get(link.request_id)??new Set<string>();
  group.add(note);
  inherited.set(link.request_id,group);
 }
 return records.map(r=>{
  const direct=byKey.get(r.booking.key??'');
  const notes=r.booking.kind==='request'?inherited.get(r.booking.id):undefined;
  return {...r,booking:{...r.booking,memo:direct??(notes?[...notes].join('\n'):'')}};
 });
}
const normalized=(text:string)=>text.normalize('NFKC').toLocaleLowerCase('ja').trim();
// One normalized entry per booking, built only once a search is actually used.
// A new records/catalog snapshot gets its own index, with no cross-user storage.
export function bookingMemoSearch(records:InventoryRecord[],names:Map<string,string>){
  let index:{record:InventoryRecord;text:string}[]|undefined;
  return (query:string)=>{
    const words=normalized(query).split(/\s+/).filter(Boolean);
    if(!words.length)return [];
    index??=records.filter(r=>!r.deleted && r.booking.status!=="blocked").map(record=>{
      const {memo,staff,store,managementNo}=record.booking;
      return {record,text:normalized([memo,staff,store,managementNo,names.get(record.itemId)].filter(Boolean).join(" "))};
    }).sort(({record:a},{record:b})=>b.booking.start.localeCompare(a.booking.start)||a.booking.store.localeCompare(b.booking.store,"ja"));
    return index.filter(r=>words.every(word=>r.text.includes(word))).map(r=>r.record);
  };
}
export function searchBookingMemos(records:InventoryRecord[],query:string,names:Map<string,string>){
  return bookingMemoSearch(records,names)(query);
}
