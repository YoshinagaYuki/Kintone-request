export type ItemCategory={code:string;name:string};
export function categoryName(value:unknown){if(typeof value!=='string')throw Error('種別名を入力してください');const name=value.normalize('NFKC').trim().replace(/\s+/g,' ');if(!name||name.length>60||/[\x00-\x1f\x7f]/.test(name))throw Error('種別名は1〜60文字で入力してください');return name;}
export function categoryLabel(categories:ItemCategory[],code:string){return categories.find(c=>c.code===code)?.name??code;}
