const uuid=(value:unknown)=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const uncertain='通信が途切れたため、保存結果を確認できません。入力内容は残っています。通信が回復したら、在庫表への反映状況を確認してください。';
/** Only this endpoint checks the original operation/hash BEFORE calculating or writing again. */
function canReplay(url:string,payload:unknown){return url==='/api/admin/inventory/bundles'&&!!payload&&typeof payload==='object'&&uuid((payload as Record<string,unknown>).operation_id);}
async function send(url:string,payload:unknown){
 const replay=canReplay(url,payload),body=JSON.stringify(payload);
 for(let attempt=0;attempt<(replay?2:1);attempt++){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),70000);
  try{
   const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body,signal:controller.signal});
   if(response.status===401||response.status===403||response.redirected&&/\/admin\/login(?:[/?]|$)/.test(response.url))throw new Error('ログイン状態を確認できません。入力内容を控えてから、別のタブで管理画面へログインし直してください。');
   if(replay&&attempt===0&&[502,503,504].includes(response.status))continue;
   let data:any;try{data=await response.json();}catch{if(replay&&attempt===0&&(response.ok||response.status>=500))continue;throw new Error(uncertain);}
   if(!data||typeof data!=='object'||Array.isArray(data)){if(replay&&attempt===0&&response.ok)continue;throw new Error(uncertain);}
   return {response,data};
  }catch(error){
   // Fetch/response-body failures may happen AFTER the server committed. Reuse the SAME operation ID.
   const network=error instanceof TypeError||error instanceof Error&&(error.name==='AbortError'||error.name==='TimeoutError');
   if(network&&replay&&attempt===0)continue;
   if(network)throw new Error(uncertain+(replay?' 同じ内容のまま「変更を保存」を押すと、同じ保存処理の結果を確認できます。':''));
   throw error;
  }finally{clearTimeout(timeout);}
 }
 throw Error(uncertain);
}
export async function postInventorySave(url:string,payload:unknown){
 let body=payload;
 for(let attempt=0;attempt<4;attempt++){
  const {response,data}=await send(url,body);
  if(response.status===409&&data.code==='shipping_warning'&&attempt<3){if(!window.confirm(data.error))return{response,data:{...data,error:'保存を見送りました。入力内容は残っています。'}};body={...(body as Record<string,unknown>),shipping_ack:data.warningKey};continue;}
  if(response.status===409&&data.code==='inventory_stale'&&attempt<2)continue;
  return {response,data};
 }
 throw Error('保存できませんでした。入力内容は残っています。もう一度保存してください');
}
