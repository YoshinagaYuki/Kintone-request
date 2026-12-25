import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AppRouterContext} from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {ApplyForm} from '../components/apply/apply-form';
import {AllmightApplyForm} from '../components/apply/allmight-apply-form';
// tsx uses the classic JSX transform for the repository's Next.js JSX-preserve setting.
(globalThis as any).React=React;
const formTypes=[{id:'test',name:'てずくーる',is_tezukuru:true,has_rental_plan:true,select_fields:[],fmt_template:'',input_guide:'',notes:''}];
const rentalPlans=[{id:'plan',name:'検証用プラン',is_active:true,description:'',sort_order:0}];
const inventory={staff:[],deliveryRequired:true,pickupRequired:true,onBack(){},async onSubmit(){}};
function render(element:React.ReactElement){return renderToStaticMarkup(React.createElement(AppRouterContext.Provider,{value:{} as any},element));}
test('manual Tezukuru confirmation exposes its required rental plan and removes legacy fee field',()=>{
 const html=render(React.createElement(ApplyForm,{formTypes,rentalPlans,productItems:[],minimumOrderQuantity:100,inventory}));
 assert.match(html,/検証用プラン/);assert.match(html,/rentalPlanId/);assert.doesNotMatch(html,/shippingFee/);
});
test('public Tezukuru shows delivery policy instead of a fee input',()=>{
 const html=render(React.createElement(ApplyForm,{formTypes,rentalPlans,productItems:[],minimumOrderQuantity:100}));
 assert.doesNotMatch(html,/shippingFee/);assert.match(html,/１都３県以外は有料/);assert.doesNotMatch(html,/検証用プラン/);assert.doesNotMatch(html,/すでに借りている/);
});
test('editing an existing new-rental Tezukuru request keeps the plan selectable',()=>{
 const html=render(React.createElement(ApplyForm,{formTypes,rentalPlans,productItems:[],minimumOrderQuantity:100,mode:'edit',initialValues:{rentalStatus:'new_rental',rentalPlanId:'plan'}}));
 assert.match(html,/<option value="plan" selected="">検証用プラン/);
});
test('Allmight removes public fee input while preserving internal fee controls',()=>{
 const common={formTypeId:'allmight',productOptions:['JET Cola']};
 assert.doesNotMatch(render(React.createElement(AllmightApplyForm,{...common,inventory:{...inventory,staff:[],equipments:['JET Cola']}})),/shippingFee/);
 assert.doesNotMatch(render(React.createElement(AllmightApplyForm,common)),/shippingFee/);
});
test('public Allmight derives locked delivery and collection dates from the manually selected usage period',()=>{
 const html=render(React.createElement(AllmightApplyForm,{formTypeId:'a',productOptions:['JET Cola'],initialValues:{usageStart:'2026-11-21',usageEnd:'2026-11-22',deliveryDate:'2099-01-01',pickupDate:'2099-01-01'}}));
 assert.match(html,/deliveryDate[^>]*readOnly=""[^>]*value="2026-11-20"/);
 assert.match(html,/pickupDate[^>]*readOnly=""[^>]*value="2026-11-23"/);
 assert.match(html,/希望日と理由/);assert.match(html,/確約不可/);
});

import {InventoryMatchPicker} from '../components/admin/inventory-match-picker';
test('hold matching opens on the requested master product and retains selected holds from other product filters',()=>{
 const candidates=[{id:'a',item_id:'a',item_name:'JET Cola',staff_name:'担当',store_name:'候補A',start_date:'2026-11-21',end_date:'2026-11-22',quantity:1},{id:'b',item_id:'b',item_name:'クレーンゲーム',staff_name:'担当',store_name:'候補B',start_date:'2026-11-21',end_date:'2026-11-22',quantity:1}];
 const props={requestId:'r',candidates,items:[{id:'a',name:'JET Cola'},{id:'b',name:'クレーンゲーム'}],masterLabel:'商品マスタ',initialItemId:'a'};
 const filtered=render(React.createElement(InventoryMatchPicker,{...props,selected:[]}));assert.match(filtered,/商品マスタで絞り込み/);assert.match(filtered,/候補A/);assert.doesNotMatch(filtered,/候補B/);
 const selected=render(React.createElement(InventoryMatchPicker,{...props,selected:['b']}));assert.match(selected,/候補B/);
});

test('public Allmight places billing after usage, and exposes requested installment rows without sales inputs',()=>{
 const html=render(React.createElement(AllmightApplyForm,{formTypeId:'a',productOptions:['JET Cola'],initialValues:{usageStart:'2027-01-29',usageEnd:'2027-03-05',billingParts:[{month:'2027-01',start:'2027-01-29',end:'2027-02-28'},{month:'2027-03',start:'2027-03-01',end:'2027-03-05'}]}}));
 assert.ok(html.indexOf('基本情報')<html.indexOf('利用期間'));assert.ok(html.indexOf('利用期間')<html.indexOf('請求・配送について'));
 assert.match(html,/請求行を追加/);assert.match(html,/請求2 開始日/);assert.doesNotMatch(html,/売上/);assert.match(html,/翌月末にお支払い/);
 const single=render(React.createElement(AllmightApplyForm,{formTypeId:'a',productOptions:[],initialValues:{usageStart:'2027-01-01',usageEnd:'2027-01-31'}}));assert.doesNotMatch(single,/請求を分割しますか/);
 assert.match(single,/請求対象年/);assert.match(single,/請求対象月/);assert.doesNotMatch(single,/売上/);
 const dec=render(React.createElement(AllmightApplyForm,{formTypeId:'a',productOptions:[],initialValues:{usageStart:'2027-01-01',usageEnd:'2027-01-31',billingMonth:'2026年12月分'}}));
 assert.match(dec,/2026年12月分 → 2027年1月末お支払い予定/);
});
test('matching provides a direct request edit link and clearly identifies the requested product',()=>{
 const html=render(React.createElement(InventoryMatchPicker,{requestId:'r',candidates:[],selected:[],items:[],masterLabel:'商品マスタ',requestedItems:['あひるサンダー','あひるサンダー'],editHref:'/admin/requests/r/edit'}));
 assert.match(html,/href="\/admin\/requests\/r\/edit"/);assert.match(html,/申請内容を修正/);assert.match(html,/あひるサンダー × 2台/);
 const readonly=render(React.createElement(InventoryMatchPicker,{requestId:'r',candidates:[],selected:[],items:[],masterLabel:'商品マスタ',requestedItems:['あひるサンダー']}));assert.doesNotMatch(readonly,/href="\/admin\/requests\/r\/edit"/);
});

test("three brands share the same ordered shipping controls, with automatic dates on public forms", () => {
  const initialValues = {
    usageStart: "2027-01-01", usageEnd: "2027-01-03",
    deliveryDate: "2026-12-28", pickupDate: "2027-01-08"
  };
  const equipment = {formTypeId: "test", productOptions: ["テスト"], initialValues};
  const forms = [
    React.createElement(AllmightApplyForm, equipment),
    React.createElement(ApplyForm, {formTypes, rentalPlans, productItems: [], minimumOrderQuantity: 0, initialValues}),
    React.createElement(AllmightApplyForm, {...equipment, submission: {endpoint: "/api/business-applications", business: "ryogames"}})
  ];
  for (const form of forms) {
    const html=render(form);
    let index=0;
    for (const part of ["入力者情報", "基本情報", "利用期間", "請求・配送について", "貸出内容", "＋ 商品を追加", "納品日", "受領者氏名", "配送先と同じ", "集荷日", "引渡者氏名", "伝票番号連絡先", "緊急時責任者", "配送先の氏名・電話番号をコピー","申請する"]) {
      const next=html.indexOf(part,index);
      assert.ok(next>=index, part);
      index=next+part.length;
    }
    assert.match(html,/deliveryDate[^>]*readOnly=""[^>]*value="2026-12-31"/);
    assert.match(html,/pickupDate[^>]*readOnly=""[^>]*value="2027-01-04"/);
  }
});
test("staff edits retain both separate shipping dates and original rental dates on Tezukuru",()=>{
  const html=render(React.createElement(ApplyForm,{formTypes,rentalPlans,productItems:[],minimumOrderQuantity:0,mode:"edit",initialValues:{
    usageStart:"2027-01-01",usageEnd:"2027-01-02",deliveryDate:"2026-12-28",pickupDate:"2027-01-08"
  }}));
  assert.match(html,/usageStart[^>]*value="2027-01-01"/);
  assert.match(html,/usageEnd[^>]*value="2027-01-02"/);
  assert.match(html,/deliveryDate[^>]*value="2026-12-28"/);
  assert.match(html,/pickupDate[^>]*value="2027-01-08"/);
  assert.doesNotMatch(html,/(?:deliveryDate|pickupDate)[^>]*readOnly=""/);
});

test("inventory holds share final registration and return actions, with no duplicate edit fees", () => {
  const equipment = {formTypeId:"test", productOptions:["テスト"], inventory:{...inventory,equipments:["テスト"]}};
  const forms = [
    React.createElement(ApplyForm,{formTypes,rentalPlans,productItems:[],minimumOrderQuantity:0,inventory}),
    React.createElement(AllmightApplyForm,equipment),
  ];
  for (const form of forms) {
    const html = render(form);
    assert.match(html,/本登録して管理番号を発行/);
    assert.match(html,/予定の編集に戻る/);
    assert.match(html,/商品のお引き渡しについて/);
    assert.doesNotMatch(html,/申請する<\/button>/);
    assert.doesNotMatch(html,/aria-label="配送費"/);
  }
  const custom = render(React.createElement(AllmightApplyForm,{
    ...equipment,mode:"edit",inventory:{...equipment.inventory,editRequest:true,backToRequest:true}
  }));
  assert.match(custom,/編集内容を保存/);
  assert.match(custom,/申請詳細に戻る/);
  assert.doesNotMatch(custom,/aria-label="配送費"|本登録して管理番号を発行/);
});

test("staff edit fields keep agreed amounts and stay out of customer forms",()=>{
  const initialValues={approvedDeliveryFee:"234",approvedRentalFee:"12345"};
  const tezu={formTypes,rentalPlans,productItems:[],minimumOrderQuantity:0,initialValues};
  const equipment={formTypeId:"test",productOptions:["テスト"],initialValues};
  const edit={mode:"edit" as const,requestId:"r"};
  for (const form of [React.createElement(ApplyForm,{...tezu,...edit}),React.createElement(AllmightApplyForm,{...equipment,...edit})]) {
    const html=render(form);
    assert.match(html,/aria-label="配送費"[^>]*value="234"/);
    assert.match(html,/aria-label="レンタル費用"[^>]*value="12345"/);
    assert.match(html,/編集内容を保存/);
  }
  for (const form of [React.createElement(ApplyForm,tezu),React.createElement(AllmightApplyForm,equipment)]) {
    assert.doesNotMatch(render(form),/aria-label="配送費"|aria-label="レンタル費用"|12345/);
  }
});

test("three public forms expose the same visible sections and buttons even when kits are offered",()=>{
  const equipment={formTypeId:"test",productOptions:["テスト"]};
  const tezu={
    formTypes,rentalPlans,minimumOrderQuantity:0,
    productItems:[{id:"a",name:"対象教材",excludedSlots:[]},{id:"b",name:"対象外教材",excludedSlots:[]}],
    rentalItemsOptions:[{id:"kit",name:"貸出セット",rental_product_ids:["a"]},{id:"other",name:"別のセット",rental_product_ids:["b"]}]
  };
  const content=(html:string)=>Array.from(html.matchAll(/<(button|h2)\b[^>]*>([\s\S]*?)<\/\1>/g),
    m=>m[1]+"/"+m[2].replace(/<[^>]+>/g,"").trim());
  const shared=content(render(React.createElement(AllmightApplyForm,equipment)));
  const empty=render(React.createElement(ApplyForm,tezu));
  assert.deepEqual(content(empty),shared);
  assert.deepEqual(content(render(React.createElement(AllmightApplyForm,{
    ...equipment,submission:{endpoint:"/api/business-applications",business:"ryogames"}
  }))),shared);
  assert.match(empty,/キットを選択/);
  assert.doesNotMatch(empty,/＋ レンタル品を選択|対象教材/);
  const filled=render(React.createElement(ApplyForm,{...tezu,initialValues:{
    rentalItems:[{item_id:"kit",quantity:2}],products:[{name:"対象教材",quantity:"0"}]
  }}));
  assert.deepEqual(content(filled),shared);
  assert.match(filled,/value="2" selected="">2台/);
  assert.match(filled,/ほかのキットを追加/);
  assert.match(filled,/対象教材/);
  assert.doesNotMatch(filled,/対象外教材/);
  assert.match(filled,/aria-label="商品1の数量"[^>]*min="0"[^>]*value="0"/);
  assert.match(filled,/name="sns_promotion"/);
});

import {ApplicationPage} from '../components/apply/application-page';
test('public application navigation and review link to real form sections',()=>{
 for(const brand of ['オールマイト','てずくーる',"ЯyoGame'S"]){
  const form=brand==='てずくーる'
   ?React.createElement(ApplyForm,{formTypes,rentalPlans,productItems:[],minimumOrderQuantity:100})
   :React.createElement(AllmightApplyForm,{formTypeId:'allmight',productOptions:['JET Cola']});
  const html=render(React.createElement(ApplicationPage,{brand,children:form}));
  assert.match(html,/送信前のご確認/);
  for(const id of ['apply-applicant','apply-schedule','apply-products','delivery-information','pickup-information','apply-review']){
   assert.ok(html.includes('href="#'+id+'"'),brand+' link '+id);
   assert.equal(html.split('id="'+id+'"').length,2,brand+' target '+id);
  }
  if(brand==='てずくーる')assert.doesNotMatch(html,/rentalPlanId/);
 }
 assert.doesNotMatch(render(React.createElement(ApplyForm,{formTypes,rentalPlans,productItems:[],minimumOrderQuantity:100,inventory})),/送信前のご確認/);
});
