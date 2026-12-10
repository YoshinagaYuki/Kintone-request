export const QUICK_PAGES=[
 {href:'/admin/inventory/allmight',label:'オールマイトの在庫',group:'毎日の操作',keywords:'カレンダー 予定 確保 あひる スティック JET'},
 {href:'/admin/inventory/tezukuru',label:'てずくーるの在庫',group:'毎日の操作',keywords:'カレンダー 予定 教材 キット'},
 {href:'/admin/requests',label:'申請一覧',group:'毎日の操作',keywords:'承認 本登録 管理番号 内容 修正'},
 {href:'/admin/company-portals',label:'企業別の申請URL',group:'毎日の操作',keywords:'リンク お客様 会社'},
 {href:'/admin/items',label:'商品マスタ・料金',group:'商品と担当者',keywords:'コンテンツ 単価 金額 追加'},
 {href:'/admin/rental-items',label:'てずくーるのレンタル品',group:'商品と担当者',keywords:'貸出 セット マスタ'},
 {href:'/admin/plans',label:'レンタルプラン',group:'商品と担当者',keywords:'プラン マスタ'},
 {href:'/admin/staff',label:'担当者・確認設定',group:'商品と担当者',keywords:'スタッフ メール CC 承認'},
 {href:'/admin/shipping-days',label:'配送日数を調べる',group:'配送と設定',keywords:'西濃 佐川 JITBOX 輸送'},
 {href:'/admin/warehouse-closures',label:'倉庫の休業日',group:'配送と設定',keywords:'出荷 休日 カレンダー'},
 {href:'/admin/settings',label:'基本設定・資料',group:'配送と設定',keywords:'設定 書類 登録'},
 {href:'/admin/home-screen',label:'起動時の画面',group:'配送と設定',keywords:'ホーム スマホ 最初'},
 {href:'/admin/email-templates',label:'メール本文・資料選択',group:'配送と設定',keywords:'通知 テンプレート'},
] as const;
export function normalizedSearch(value:string){return value.normalize('NFKC').toLocaleLowerCase('ja-JP').trim().replace(/\s+/g,' ');}
export function quickPages(query:string){const tokens=normalizedSearch(query).split(' ').filter(Boolean);return QUICK_PAGES.filter(p=>tokens.every(t=>normalizedSearch(p.label+' '+p.keywords+' '+p.group).includes(t)));}
/** Strip PostgREST filter grammar and wildcard operators from literal keyword search. */
export function requestSearchTerm(value:unknown){return typeof value==='string'?value.normalize('NFKC').slice(0,80).replace(/[,()%_*"\\]/g,' ').trim().replace(/\s+/g,' '):'';}
export function requestSearchHref(query:string,status?:string){const params=new URLSearchParams();if(query)params.set('q',query);if(status)params.set('status',status);return '/admin/requests'+(params.size?'?'+params.toString():'');}
