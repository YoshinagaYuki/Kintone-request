'use client';
import {useEffect,useRef} from 'react';
import {usePathname,useRouter,useSearchParams} from 'next/navigation';
import {liveRefreshPage,createRevisionWatcher} from '@/lib/inventory/live-refresh';
/** Poll only the revision counter; refresh the data only after a real change. */
export function AdminLiveRefresh({initialVersion}:{initialVersion?:string}){
 const router=useRouter(),path=usePathname(),search=useSearchParams()?.toString()??'',rendered=useRef(initialVersion),dirty=useRef(new Set<Element>());
 useEffect(()=>{rendered.current=initialVersion;dirty.current.clear();},[initialVersion]);
 useEffect(()=>{
  if(!liveRefreshPage(path))return;
  let stopped=false,timer:ReturnType<typeof setTimeout>,controller:AbortController|undefined;
  dirty.current.clear();
  const changed=(event:Event)=>{const target=event.target;if(!(target instanceof HTMLElement)||target.matches('input[type="search"],[data-live-filter]'))return;const form=target.closest('form');if(form?.getAttribute('method')?.toLowerCase()==='get')return;if(target.matches('input,select,textarea,[contenteditable="true"]'))dirty.current.add(form??target);};
  function locked(){for(const form of dirty.current)if(!form.isConnected||form.closest('dialog')&&!form.closest('dialog')!.open)dirty.current.delete(form);return dirty.current.size>0||!!document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]')||!!document.activeElement?.matches('input:not([type="search"]):not([data-live-filter]),select:not([data-live-filter]),textarea,[contenteditable="true"]');}
  const watcher=createRevisionWatcher({state:()=>({visible:document.visibilityState==='visible',online:navigator.onLine,locked:locked(),rendered:rendered.current}),accept:version=>{rendered.current=version;},refresh:()=>router.refresh(),version:async()=>{controller=new AbortController();const timeout=setTimeout(()=>controller?.abort(),8000);try{const response=await fetch('/api/admin/live-version',{cache:'no-store',signal:controller.signal});if(!response.ok)return null;const data=await response.json();return typeof data.version==='string'?data.version:null;}finally{clearTimeout(timeout);}}});
  // Edits and open dialogs cannot be refreshed. Resume on the first eligible check.
  const check=()=>document.visibilityState==='visible'&&navigator.onLine&&!locked()?watcher.check():undefined;
  function schedule(){timer=setTimeout(async()=>{await check();if(!stopped)schedule();},5000);}
  const resume=()=>{void check();};
  document.addEventListener('input',changed);document.addEventListener('change',changed);document.addEventListener('visibilitychange',resume);window.addEventListener('focus',resume);window.addEventListener('pageshow',resume);window.addEventListener('online',resume);
  void check();schedule();
  return()=>{stopped=true;watcher.stop();clearTimeout(timer);controller?.abort();document.removeEventListener('input',changed);document.removeEventListener('change',changed);document.removeEventListener('visibilitychange',resume);window.removeEventListener('focus',resume);window.removeEventListener('pageshow',resume);window.removeEventListener('online',resume);};
 },[path,search,router]);
 return null;
}
