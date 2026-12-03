import { validDate } from "./gantt";
import { normalizeForCompare, similarity } from "@/lib/item-normalizer";
export type HoldCandidate = { id: string; item_id: string; item_name: string; staff_name: string; store_name: string; start_date: string; end_date: string; quantity: number };
export function rankCandidates(holds: HoldCandidate[], request: { start: string; end: string; staff: string; store: string; items: string[] }) {
  if (!validDate(request.start) || !validDate(request.end) || request.end < request.start) return [];
  const diff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
  return holds.filter(h => validDate(h.start_date) && validDate(h.end_date) && diff(h.start_date, request.start) <= 7 && diff(h.end_date, request.end) <= 7)
    .map(h => ({ ...h, score: (normalizeForCompare(h.staff_name) === normalizeForCompare(request.staff) && request.staff ? 40 : 0) + similarity(h.store_name, request.store) * 40 + (request.items.includes(h.item_name) ? 20 : 0) - diff(h.start_date, request.start) - diff(h.end_date, request.end) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** Changing the item filter must never silently clear already linked holds. */
export function filterHoldCandidates(candidates:HoldCandidate[],itemId:string,selected:string[]){return candidates.filter(c=>!itemId||c.item_id===itemId||selected.includes(c.id));}

export function holdLinkError(message:string){
 if(message.includes('selected quantity exceeds matching requested equipment'))return '申請の商品・台数と、選択した仮押さえが一致していません。商品を変更する場合は「申請内容を修正」で保存してから、仮押さえを選び直してください。';
 if(message.includes('hold already linked'))return 'この仮押さえは別の申請に紐付いています。最新の内容を確認して選び直してください。';
 if(message.includes('request is processing'))return 'この申請は登録処理中です。処理が終わってから紐付けを保存してください。';
 if(message.includes('hold unavailable'))return '選択した仮押さえは取り消されたか、利用できない状態です。最新の候補から選び直してください。';
 return '紐付けを保存できませんでした。最新の申請と仮押さえの状態を確認してください。';
}
