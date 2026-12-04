import {validDate} from './gantt';
export type PuzzleEntry={key:string;store:string;managementNo:string;start:string;end:string;from:string;to:string;status:string;kind:string};
export type PuzzleGroup={key:string;group:string;itemId:string;number:number|null;movable:boolean;entries:PuzzleEntry[]};
export type PuzzleMove={key:string;number:number};
const overlap=(a:string,b:string,c:string,d:string)=>a<=d&&c<=b;
export function unitPuzzlePreview(groups:PuzzleGroup[],moves:PuzzleMove[]){
 if(!moves.length||moves.length>50||new Set(moves.map(m=>m.key)).size!==moves.length)throw Error('移動する予定は1〜50件で指定してください');
 const numbers=new Map<string,number>(),changed=new Set<string>();
 for(const m of moves){const g=groups.find(g=>g.key===m.key);if(!g||!g.movable||!Number.isInteger(m.number)||m.number<1||m.number>250)throw Error('移動先の機器番号を確認してください');numbers.set(g.key,m.number);if(m.number!==g.number)changed.add(g.key);}
 const conflicts:{a:string;b:string;number:number}[]=[],warnings:string[]=[];
 for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++){
  const a=groups[i],b=groups[j],n=numbers.get(a.key)??a.number;
  if(!changed.has(a.key)&&!changed.has(b.key)||n==null||n!==(numbers.get(b.key)??b.number)||a.itemId!==b.itemId||a.group===b.group)continue;
  let hard=false,buffer=false;
  for(const x of a.entries)for(const y of b.entries){
   const xf=x.status==='blocked'?x.from:x.start,xt=x.status==='blocked'?x.to:x.end,yf=y.status==='blocked'?y.from:y.start,yt=y.status==='blocked'?y.to:y.end;
   if(![xf,xt,yf,yt].every(validDate))throw Error('予定の日付を確認してください');
   if(overlap(xf,xt,yf,yt))hard=true;else if(overlap(x.from,x.to,y.from,y.to))buffer=true;
  }
  if(hard)conflicts.push({a:a.key,b:b.key,number:n});else if(buffer)warnings.push(`${n}号：${a.entries[0].store} ／ ${b.entries[0].store}の納品・集荷・輸送・点検期間が重なります。移動・配送を担当者が確認してください。`);
 }
 return{conflicts,warnings:[...new Set(warnings)],changed:[...changed]};
}
