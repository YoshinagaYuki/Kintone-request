import { test } from "node:test";
import assert from "node:assert/strict";
import { applicantMode, internalLocalHold, inventoryApplicant } from "../lib/inventory/applicant-mode";

test("internal registration uses the signed-in operator even with an old unchecked draft", () => {
  assert.deepEqual(applicantMode({operatorName:" 管理者 ",skipApplicantContact:false},true,false),
    {operator:"管理者",omitApplicantContact:true});
});

test("public forms and customer review keep contact requirements", () => {
  assert.equal(applicantMode({operatorName:"管理者",skipApplicantContact:true},false,false).omitApplicantContact,false);
  assert.equal(applicantMode({},true,false).omitApplicantContact,false);
  assert.equal(applicantMode({skipApplicantContact:true,applicantEmail:"customer@example.com"},true,true).omitApplicantContact,false);
  assert.equal(applicantMode({skipApplicantContact:true,applicantPhone:"090"},false,true).omitApplicantContact,false);
});

test("editing an internal registration preserves its original operator", () => {
  assert.deepEqual(applicantMode({operatorName:"別の担当者",skipApplicantContact:true},true,true),
    {operator:undefined,omitApplicantContact:true});
});

test("old and current inventory forms receive the same signed-in name", () => {
  for (const display_name of [" 管理者 ", " ", null]) {
    const email = "admin@example.com";
    const initial = inventoryApplicant({ display_name, email });
    assert.equal(initial.applicantName, display_name?.trim() || email);
    assert.equal(initial.skipApplicantContact, true);
    assert.equal(applicantMode(initial, true, false).operator, initial.applicantName);
  }
});

test("local operator defaults only apply to internal holds without customer contact", () => {
  for (const booking_status of ["hold", "waiting_shipping"]) {
    assert.equal(internalLocalHold({booking_status}), true);
    assert.equal(internalLocalHold({booking_status, source_application_id:"customer"}), false);
    assert.equal(internalLocalHold({booking_status, details:{applicant_email:"customer@example.com"}}), false);
  }
  assert.equal(internalLocalHold({booking_status:"registered"}), false);
});
