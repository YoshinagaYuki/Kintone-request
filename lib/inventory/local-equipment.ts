import type {LocalBooking} from './custom-category';
export type LocalEquipmentLine={item_id:string;quantity:number;numbers:(number|null)[]};
export function bookingLines(b:Pick<LocalBooking,'item_id'|'quantity'|'unit_numbers'|'equipment_lines'>):LocalEquipmentLine[]{return b.equipment_lines?.length?b.equipment_lines:[{item_id:b.item_id,quantity:b.quantity,numbers:b.unit_numbers??[]}];}
export function equipmentLinesInput(value:unknown):LocalEquipmentLine[]{
 if(value==null)return[];if(!Array.isArray(value)||value.length>20)throw Error('貸出商品の入力内容を確認してください');
 const seen=new Map<string,Set<number>>();let total=0;
 return value.map(r=>{if(!r||typeof r!=='object'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(r.item_id)||!Number.isInteger(r.quantity)||r.quantity<1||r.quantity>1000||!Array.isArray(r.numbers)||r.numbers.length>r.quantity)throw Error('貸出商品・台数を確認してください');total+=r.quantity;if(total>1000)throw Error('貸出台数が上限を超えています');const numbers=r.numbers.map((n:unknown)=>{if(n===null||n==='auto'||n==='unassigned')return null;if(!Number.isInteger(n)||Number(n)<1||Number(n)>250)throw Error('機器番号を確認してください');const occupied=seen.get(r.item_id)??new Set<number>();if(occupied.has(Number(n)))throw Error('同じ商品の機器番号が重複しています');occupied.add(Number(n));seen.set(r.item_id,occupied);return Number(n);});return{item_id:r.item_id,quantity:r.quantity,numbers};});
}
