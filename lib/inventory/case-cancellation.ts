import type {KintoneRawRecord} from '../kintone/client';
export type CancellationTarget={app:number;id:string;revision:string;record:KintoneRawRecord};
/** Never select a deletion target solely by a caller-supplied record id. */
export function cancellationTargets(number:string,source:{app:number;id:string}|undefined,records:{app:number;record:KintoneRawRecord}[],localId?:string):CancellationTarget[]{
 if(!/^\d{1,20}$/.test(number))throw Error('管理番号を確認してください');
 const targets:CancellationTarget[]=[];
 for(const {app,record} of records){
  if(String(record['管理番号']?.value??'')!==number)throw Error('管理番号が一致しません');
  const id=String(record.$id?.value??''),revision=String(record.$revision?.value??'');
  if(!/^\d+$/.test(id)||!/^\d+$/.test(revision))throw Error('削除対象を確認できません');
  if(app!==11&&(!source||source.app!==app||source.id!==id))throw Error('申請の転記先が一致しません');
  if(localId&&app===11&&!String(record['補足欄']?.value??'').includes(`[rental-local:${localId}]`))throw Error('配送レコードがこの案件と一致しません');
  if(targets.some(t=>t.app===app))throw Error('同じ管理番号が複数あります。確認が必要です');
  targets.push({app,id,revision,record});
 }
 return targets;
}
export async function executeCancellation(targets:CancellationTarget[],ports:{read:(app:number,id:string)=>Promise<{record:KintoneRawRecord;revision:string}|null>;remove:(targets:CancellationTarget[])=>Promise<unknown>}){
 const existing:CancellationTarget[]=[];
 for(const t of targets){const current=await ports.read(t.app,t.id);if(!current)continue;if(current.revision!==t.revision||String(current.record['管理番号']?.value)!==String(t.record['管理番号']?.value))throw Error('kintoneの内容が変更されています。削除を止めました。管理者に確認してください');existing.push(t);}
 if(existing.length)await ports.remove(existing);
 for(const t of targets)if(await ports.read(t.app,t.id))throw Error('kintoneの削除結果を確認できません。再試行してください');
}

export function cancellationFailure(error:unknown){
 const status=error&&typeof error==='object'&&'status'in error?error.status:undefined;
 if(status===403)return 'kintoneが削除を拒否しています（権限不足・403）。連携キーのレコード削除権限を確認してください。権限の変更後に再試行できます。';
 if(status===409||error instanceof Error&&error.message.includes('内容が変更'))return 'kintoneの登録内容が変更されています。取り違えを防ぐため削除を止めました。管理者が対象を確認する必要があります。';
 return 'kintoneの削除を完了できませんでした。通信状態と連携設定を確認して再試行してください。';
}
