import 'server-only';
/** 管理表からの社内入力・延長はメールもPushも送らない。 */
export async function notifyStoredRequest(_id:string,_kind:'internal'|'extension'):Promise<void>{}
