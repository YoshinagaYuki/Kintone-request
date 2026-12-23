import {test} from 'node:test';import assert from 'node:assert/strict';
import {rentalRecipients,assignedStaffRecipient,RENTAL_REQUIRED_CC} from '../lib/mail/rental-notification-policy';
import {newRequestSubject,newRequestBody} from '../lib/notify/new-request-mail-content';
import {canonicalCopySource} from '../lib/inventory/copy-origin';
import type {InventoryRecord} from '../lib/inventory/model';
test('assigned staff uses the named staff master email even when the legacy notice switch is off',()=>{assert.equal(assignedStaffRecipient(' 鈴木悠平 ',[{name:'鈴木悠平',email:'staff@example.com',email_notify_enabled:false,is_active:true}]),'staff@example.com');assert.equal(RENTAL_REQUIRED_CC,'rental-info@unity-corp.jp');});
test('unregistered, inactive, duplicate and invalid staff addresses are never replaced by the applicant address',()=>{for(const members of [[],[{name:'鈴木悠平',email:'bad'}],[{name:'鈴木悠平',email:'staff@example.com',is_active:false}],[{name:'鈴木悠平',email:'one@example.com'},{name:'鈴木悠平',email:'two@example.com'}]])assert.throws(()=>assignedStaffRecipient('鈴木悠平',members));});
const content={formTypeName:'オールマイト',applicantName:'申請者',agencyName:'取次店',boothName:'店舗',deliveryDate:'',pickupDate:'2026-12-28',submittedAt:'2026-11-27T09:03:00Z',adminUrl:'https://example.com/admin/requests/id',staffNameInput:'鈴木悠平'};
test('internal and extension mail informs staff without asking them for approval',()=>{for(const notificationKind of ['internal','extension']as const){const body=newRequestBody({...content,notificationKind});assert.match(body,/承認操作は不要/);assert.match(body,/弊社担当者: 鈴木悠平/);assert.doesNotMatch(newRequestSubject({...content,notificationKind}),/新規申請/);}});
const rec=(key:string,kind:'hold'|'request',number:number,id='source'):InventoryRecord=>({itemId:'small',booking:{key,id,kind,group:key,unitNumber:number,staff:'staff',store:'store',managementNo:'1035',status:'registered',start:'2026-10-31',end:'2026-11-29',delivery:'2026-10-30',pickup:'2026-11-30',from:'2026-10-30',to:'2026-11-30',href:''}});
test('1035 legacy duplicate resolves to the registered request and preserves its physical number',()=>{const old=rec('hold:old','hold',2),registered=rec('request:new:0','request',8);const source=canonicalCopySource({records:[old,registered]},old);assert.equal(source.booking.key,'request:new:0');assert.equal(source.booking.unitNumber,8);assert.equal(old.booking.unitNumber,2);});
test('conflicting registered invoices and different dates never guess the source',()=>{const old=rec('hold:old','hold',2),a=rec('request:a:0','request',8),b=rec('request:b:0','request',9,'different');assert.throws(()=>canonicalCopySource({records:[old,a,b]},old));a.booking.end='2026-11-30';assert.throws(()=>canonicalCopySource({records:[old,a]},old));});

test('rental mail keeps applicants, adds the confirmed staff and mailing list once in CC',()=>{
 const applicant='customer@example.com',staff='staff@example.com';
 const addresses=[applicant,'second@example.com'];
 const confirmed=assignedStaffRecipient('担当者',[{name:'担当者',email:staff},{name:'別人',email:'other@example.com'}]);
 assert.deepEqual(rentalRecipients(addresses,confirmed),{to:addresses,cc:[RENTAL_REQUIRED_CC,staff]});
 assert.deepEqual(rentalRecipients(addresses),{to:addresses,cc:[RENTAL_REQUIRED_CC]});
 assert.deepEqual(rentalRecipients([...addresses,RENTAL_REQUIRED_CC.toUpperCase()],applicant.toUpperCase()),{to:addresses,cc:[RENTAL_REQUIRED_CC]});
 assert.deepEqual(rentalRecipients([RENTAL_REQUIRED_CC]),{to:[RENTAL_REQUIRED_CC],cc:[]});
});
test('the verified staff member has an independent slot and cannot inject a list',()=>{
 assert.equal(rentalRecipients(Array.from({length:20},(_,i)=>i+'@example.com'),'staff@example.com').to.length,20);
 assert.throws(()=>rentalRecipients(['a@example.com'],'staff@example.com,other@example.com'));
});

import {parseApplicantRecipients} from '../lib/email-recipients';
import {localDetailsInput} from '../lib/inventory/local-business';
test('To and CC survive custom forms without changing tracking recipients',()=>{
 const d=localDetailsInput({applicant_email:'a@example.com\nb@example.com',applicant_cc:'c@example.com\nd@example.com',slip_cc:'slip@example.com'});
 assert.deepEqual(rentalRecipients(d.applicant_email.split(','),'staff@example.com',d.applicant_cc),{
 to:['a@example.com','b@example.com'],cc:[RENTAL_REQUIRED_CC,'staff@example.com','c@example.com','d@example.com']});
 assert.equal(d.slip_cc,'slip@example.com');
});
test('deduplicate To, CC, verified staff and the mailing list, preserving primary To',()=>{
 const staff='staff@example.com',primary='a@example.com';
 assert.deepEqual(rentalRecipients([primary,staff],staff,[primary,staff,RENTAL_REQUIRED_CC,'extra@example.com'].join(',')),{to:[primary],cc:[RENTAL_REQUIRED_CC,staff,'extra@example.com']});
 assert.deepEqual(rentalRecipients([primary],primary),{to:[primary],cc:[RENTAL_REQUIRED_CC]});
 assert.equal(parseApplicantRecipients(primary,'bad').ok,false);
 assert.equal(parseApplicantRecipients(primary,Array.from({length:20},(_,i)=>i+'@example.com').join(',')).ok,false);
});
