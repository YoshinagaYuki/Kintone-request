export function liveRefreshPage(path:string){return /^\/admin\/businesses\/[a-z0-9-]+$/.test(path)||/^\/admin\/inventory\/(allmight|tezukuru|custom_[a-f0-9]{32})$/.test(path)||/^\/admin\/requests(?:\/[\w-]+)?$/.test(path);}
export function shouldRefreshView({visible,online,locked,remote,rendered}:{visible:boolean;online:boolean;locked:boolean;remote:string;rendered:string|undefined}){return visible&&online&&!locked&&rendered!==undefined&&remote!==rendered;}
export function createRevisionWatcher(ports:{state:()=>{visible:boolean;online:boolean;locked:boolean;rendered:string|undefined};version:()=>Promise<string|null>;accept:(version:string)=>void;refresh:()=>void}){
 let busy=false,stopped=false;
 return {stop(){stopped=true;},async check(){
  const before=ports.state();if(stopped||busy||!before.visible||!before.online)return;
  busy=true;
  try{const remote=await ports.version();if(stopped||remote===null)return;const state=ports.state();if(state.rendered===undefined){ports.accept(remote);return;}if(shouldRefreshView({...state,remote})){ports.accept(remote);ports.refresh();}}
  catch{/* Keep the current page; the next check can retry. */}finally{busy=false;}
 }};
}
