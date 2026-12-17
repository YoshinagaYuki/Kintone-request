import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPhoneNumber } from "../lib/phone";

test("format domestic numbers by number plan, independent of shipment address", () => {
  for (const [input, expected] of [
    ["08076841631", "080-7684-1631"],
    ["0323451234", "03-2345-1234"],
    ["0473548765", "047-354-8765"],
    ["0471123456", "04-7112-3456"],
    ["0470221234", "0470-22-1234"],
    ["0499212345", "04992-1-2345"],
    ["（０６）６１２３　４５６７", "06-6123-4567"],
    ["０９０ー１２３４ー５６７８", "090-1234-5678"],
    ["05012345678", "050-1234-5678"],
    ["0120123456", "0120-123-456"],
    ["08001234567", "0800-123-4567"],
  ]) {
    assert.equal(formatPhoneNumber(input, "千葉県柏市"), expected);
    assert.equal(formatPhoneNumber(expected), expected);
  }
});

test("leave partial numbers, notes and international numbers alone", () => {
  for (const value of ["", "0807684163", "03123", "03-2345-1234 内線5", "+81323451234", "09012345678/08012345678", "未定"]) {
    assert.equal(formatPhoneNumber(value), value);
  }
});
