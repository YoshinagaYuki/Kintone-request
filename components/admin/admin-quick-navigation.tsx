'use client';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {quickNavigationIndex,quickPages,requestSearchHref} from '@/lib/admin-quick-navigation';
import {useInventoryReturnHref,useLastInventoryReturnHref} from './inventory-view-memory';
function Icon({kind}:{kind:'search'|'inventory'|'requests'|'settings'}){return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{kind==='search'?<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></>:kind==='inventory'?<><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18M8 15h3M8 18h7"/></>:kind==='requests'?<><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></>:<><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/></>}</svg>;}
function ScheduleLink({href,children,close}:{href:string;children:React.ReactNode;close:()=>void}){
 const destination=useInventoryReturnHref(href,true);
 return <Link data-command-result href={destination} prefetch={false} onClick={close}>{children}</Link>;
}
export function AdminQuickNavigation({categories}:{categories:{code:string;name:string}[]}){
 const index=useMemo(()=>quickNavigationIndex(categories),[categories]);
 const path=usePathname(),dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),title=useId();const [query,setQuery]=useState(''),[recent,setRecent]=useState<string[]>([]);
 const inventoryHref=useLastInventoryReturnHref();
 useEffect(()=>{try{const saved=JSON.parse(sessionStorage.getItem('admin:recent-pages')??'[]');const valid=Array.isArray(saved)?saved.filter((href:unknown)=>index.some(p=>p.href===href)).slice(0,4):[];const next=index.some(p=>p.href===path)?[path,...valid.filter(h=>h!==path)].slice(0,4):valid;setRecent(next);sessionStorage.setItem('admin:recent-pages',JSON.stringify(next));}catch{}dialog.current?.close();},[path,index]);
 useEffect(()=>{function shortcut(event:KeyboardEvent){if(path==='/admin/login'||event.isComposing)return;if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){if(dialog.current?.open){event.preventDefault();dialog.current.close();return;}if(document.querySelector('dialog[open],[aria-modal="true"]'))return;event.preventDefault();setQuery('');dialog.current?.showModal();input.current?.focus();}}document.addEventListener('keydown',shortcut);return()=>document.removeEventListener('keydown',shortcut);},[path]);
 if(path==='/admin/login')return null;
 const open=()=>{setQuery('');dialog.current?.showModal();input.current?.focus();};
 const matches=quickPages(query,index),pages=query.trim()?matches:[...recent.map(h=>index.find(p=>p.href===h)!).filter(Boolean),...index.filter(p=>!recent.includes(p.href))];
 const close=()=>dialog.current?.close();
 return <>
 <button type="button" onClick={open} className="admin-quick-launch" aria-label="画面を探す"><Icon kind="search"/><span>画面を探す</span><kbd>⌘ / Ctrl K</kbd></button>
 <nav className="admin-bottom-nav" aria-label="よく使う画面"><Link href={inventoryHref} aria-current={path.includes('/inventory/')?'page':undefined}><Icon kind="inventory"/><span>在庫表</span></Link><Link href="/admin/requests" aria-current={path.startsWith('/admin/requests')?'page':undefined}><Icon kind="requests"/><span>申請</span></Link><button type="button" onClick={open}><Icon kind="search"/><span>探す</span></button><Link href="/admin/settings" aria-current={path==='/admin/settings'?'page':undefined}><Icon kind="settings"/><span>設定</span></Link></nav>
 <dialog ref={dialog} aria-labelledby={title} className="admin-command-dialog" onClick={e=>{if(e.target===e.currentTarget){const rect=e.currentTarget.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();}}} onKeyDown={e=>{if(e.isPropagationStopped()||e.nativeEvent.isComposing)return;const links=Array.from(e.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-command-result]'));if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const index=links.indexOf(document.activeElement as HTMLAnchorElement);links[(index+(e.key==='ArrowDown'?1:links.length-1)+links.length)%links.length]?.focus();}else if(e.key==='Enter'&&e.target===input.current){e.preventDefault();links[0]?.click();}}}>
 <div className="admin-command-heading"><div><p>QUICK ACCESS</p><h2 id={title}>どこへ移動しますか？</h2></div><button type="button" onClick={close} aria-label="画面検索を閉じる">閉じる <kbd>Esc</kbd></button></div>
 <div className="admin-command-search"><Icon kind="search"/><input ref={input} type="search" aria-label="画面・機能を検索" placeholder="在庫、料金、配送… または管理番号・店舗名" value={query} onChange={e=>setQuery(e.target.value)} maxLength={80}/>{query&&<button type="button" onClick={()=>{setQuery('');input.current?.focus();}}>クリア</button>}</div>
 <div className="admin-command-results">{query.trim()&&<Link data-command-result href={requestSearchHref(query.trim())} onClick={close} className="admin-command-request"><Icon kind="requests"/><div><strong>申請を「{query.trim()}」で検索</strong><span>管理番号・店舗名・担当者・入力者から探す</span></div><span aria-hidden="true">↗</span></Link>}{!query&&<p className="admin-command-caption">{recent.length?'最近使った画面・よく使う機能':'よく使う機能'}</p>}{pages.map(page=>{
  const content=<><div className="admin-command-symbol" aria-hidden="true">{page.group==='毎日の操作'?'↗':page.group==='商品と担当者'?'◇':'◷'}</div><div><strong>{page.label}</strong><span>{page.group}</span></div>{path===page.href?<small>現在の画面</small>:<span aria-hidden="true">→</span>}</>;
  return page.href.startsWith('/admin/inventory/')
    ?<ScheduleLink key={page.href} href={page.href} close={close}>{content}</ScheduleLink>
    :<Link key={page.href} data-command-result href={page.href} prefetch={false} onClick={close}>{content}</Link>;
 })}{query&&matches.length===0&&<p className="admin-command-caption">上の申請検索から案件を探せます。</p>}</div>
 <footer>↑ ↓ で選択 <span>Enter で移動</span><span>Esc で閉じる</span></footer>
 </dialog></>;
}
