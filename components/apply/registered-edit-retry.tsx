'use client';
import {useState} from 'react';
export function RegisteredEditRetry({jobId,onComplete}:{jobId:string;onComplete:()=>void}){
 const[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <section className="my-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm"><p>変更内容は保存済みです。kintoneへの反映を再試行できます。</p><button type="button" disabled={busy} className="mt-2 min-h-11 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50" onClick={async()=>{setBusy(true);setError('');try{const response=await fetch(`/api/admin/inventory/changes/${jobId}/retry`,{method:'POST'}),result=await response.json();if(!response.ok||result.status!=='succeeded')throw Error(result.error??'連携処理中です。少し待って再試行してください');onComplete();}catch(e){setError(e instanceof Error?e.message:'再試行できませんでした');}finally{setBusy(false);}}}>{busy?'反映中…':'kintone連携を再試行'}</button>{error&&<p role="alert" className="mt-2 text-rose-800">{error}</p>}</section>;
}
