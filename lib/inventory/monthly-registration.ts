export type MonthlyRegistrationPorts={find?:()=>Promise<string[]>;claim:()=>Promise<boolean>;create:()=>Promise<{recordId:string}>;reset:()=>Promise<void>;definitelyRejected:(error:unknown)=>boolean};
export async function createMonthlyRecord(ports:MonthlyRegistrationPorts){
 const existing=await ports.find?.()??[];if(existing.length>1)throw Error('同じ月別登録のkintoneレコードが複数あります');if(existing.length)return{recordId:existing[0]};
 if(!await ports.claim())throw Error('前回の月別登録の結果を確認できません。重複発行を防ぐため、kintone側の登録結果を確認してください');
 try{return await ports.create();}catch(e){if(ports.definitelyRejected(e))await ports.reset();throw e;}
}
