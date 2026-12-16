'use client';
import {useEffect,useState} from 'react';
import {usePathname,useSearchParams} from 'next/navigation';
import {inventoryViewHref,inventoryViewKey,inventoryDestinationHref,inventoryReturnHref} from '@/lib/inventory/view-navigation';
export function InventoryViewMemory(){
 const path=usePathname(),search=(useSearchParams()?.toString()??'');
 useEffect(()=>{const href=inventoryViewHref(path+'?'+search),key=href&&inventoryViewKey(href);if(key)try{sessionStorage.setItem(key,href!);sessionStorage.setItem('inventory:last-view',href!);}catch{}window.dispatchEvent(new Event('inventory:view-changed'));},[path,search]);
 return null;
}
export function useInventoryReturnHref(fallback:string,explicit=false){
 const path=usePathname(),[href,setHref]=useState(fallback);
 useEffect(()=>{const update=()=>{const key=inventoryViewKey(fallback);let saved:string|null=null;try{saved=key?sessionStorage.getItem(key):null;}catch{}setHref((explicit?inventoryDestinationHref:inventoryReturnHref)(window.location.pathname+window.location.search,saved,fallback));};update();window.addEventListener('inventory:view-changed',update);window.addEventListener('popstate',update);return()=>{window.removeEventListener('inventory:view-changed',update);window.removeEventListener('popstate',update);};},[fallback,path,explicit]);
 return href;
}

/** The shared mobile entry returns to the last inventory business and selected content. */
export function useLastInventoryReturnHref(){
 const path=usePathname(),[href,setHref]=useState('/admin/inventory/allmight');
 useEffect(()=>{const update=()=>{try{const saved=sessionStorage.getItem('inventory:last-view');setHref(saved&&inventoryViewHref(saved)||'/admin/inventory/allmight');}catch{}};update();window.addEventListener('inventory:view-changed',update);return()=>window.removeEventListener('inventory:view-changed',update);},[path]);
 return href;
}
