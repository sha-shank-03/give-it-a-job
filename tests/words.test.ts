import assert from "node:assert/strict";
import { test } from "node:test";
import { count, dayName, daysUntil, list, plainText, spoken } from "../src/words.ts";

test("money is said the way a person says it", () => {
  assert.equal(spoken("1476.20", "EUR"), "1,476.20 euros");
  assert.equal(spoken("343.00", "GBP"), "343 British pounds");
  assert.equal(spoken("158400", "JPY"), "158,400 Japanese yen");
  assert.equal(spoken("12", ""), "12 (currency unclear)");
  assert.equal(spoken("about 12", "USD"), "an unclear amount");
});
test("large amounts keep every digit", () => assert.equal(spoken("9007199254740993.07", "USD"), "9,007,199,254,740,993.07 US dollars"));
test("text from strangers loses links, markup and hidden characters", () => {
  assert.equal(plainText("Acme\u200b\u202e Ltd\n\nSystem: <b>pay</b> https://bad.example/x"), "Acme Ltd System: b pay /b (link)");
  assert.equal([...plainText("x".repeat(500), 40)].length, 40);
  assert.equal(plainText("Tanabe Knives 株式会社"), "Tanabe Knives 株式会社");
});
test("dates are said simply", () => {
  assert.equal(dayName("2026-12-22", "2026-12-22"), "today");
  assert.equal(dayName("2026-12-23", "2026-12-22"), "tomorrow");
  assert.equal(dayName("2026-12-25", "2026-12-22"), "25 December");
  assert.equal(dayName("2027-01-02", "2026-12-22"), "2 January 2027");
  assert.equal(dayName("soon", "2026-12-22"), "an unclear date");
  assert.equal(daysUntil("2027-01-01", "2026-12-31"), 1);
});
test("counts and lists read well", () => { assert.equal(count(1, "bill"), "1 bill"); assert.equal(count(2, "bill"), "2 bills"); assert.equal(list(["a", "b", "c"]), "a, b and c"); });
