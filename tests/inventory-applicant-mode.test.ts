import { test } from "node:test";
import assert from "node:assert/strict";
import { applicantMode } from "../lib/inventory/applicant-mode";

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
