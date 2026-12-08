/* Amounts are owned by Rental Management. No product names or rate tables belong in this file. */
(function () {
  'use strict';
  var MONEY = ['利用金額','利用金額_0','利用金額_1','利用金額_2','利用金額_3','配送費','調整額'];
  function managedId(record) {
    var marker = String(record.external_project_id && record.external_project_id.value || '');
    var match = /^(?:rental-management|monthly-billing|inventory-extension):([0-9a-f-]{36})$/i.exec(marker);
    return match ? match[1] : '';
  }
  function show(event) {
    var record = event.record, id = managedId(record);
    if (id && /\.edit\.show$/.test(event.type)) MONEY.forEach(function (code) { if (record[code]) record[code].disabled = true; });
    var mobile = event.type.indexOf('mobile.') === 0;
    var root = mobile ? kintone.mobile.app.getHeaderSpaceElement() : kintone.app.record.getHeaderMenuSpaceElement();
    if (!root || root.querySelector('[data-rental-management-money]')) return event;
    var box = document.createElement('div'); box.setAttribute('data-rental-management-money','true');
    box.style.cssText = 'padding:10px 14px;margin:8px 0;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;font-size:13px;line-height:1.7;';
    var text = document.createElement('span');
    text.textContent = id ? '金額はレンタル管理で確定・連携しています。機器代＋配送費に一致するよう調整額を自動設定します。 ' : '通常料金の自動計算はレンタル管理に統一しました。新規登録・金額変更はレンタル管理から行ってください。 ';
    var link = document.createElement('a'); link.textContent = 'レンタル管理を開く';
    link.href = 'https://kintone-request.vercel.app' + (id ? '/admin/requests/'+id+'/edit' : '/admin/inventory/allmight');
    link.target = '_blank'; link.rel = 'noopener noreferrer'; box.appendChild(text); box.appendChild(link); root.appendChild(box);
    return event;
  }
  kintone.events.on(['app.record.create.show','app.record.edit.show','app.record.detail.show','mobile.app.record.create.show','mobile.app.record.edit.show','mobile.app.record.detail.show'], show);
})();
