import assert from "node:assert/strict";
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";
import { agentFolder, openOffice } from "../src/office.ts";
import { makeDemo, makeOffice } from "../src/setup.ts";
import { TOOLS, useTool } from "../src/tools.ts";
import { spoken } from "../src/words.ts";
import { fullOffice, smallOffice, temp } from "./helpers.ts";

let full = "", small = "";
before(async () => { [full, small] = await Promise.all([fullOffice(), smallOffice()]); });
const ask = async (name: string, args: Record<string, unknown> = {}, folder = full) => (await useTool(name, args, folder)).text;

test("the brief of the sample office", async () => {
  const brief = await ask("morning_brief", {}, small);
  assert.match(brief, /^10 things need you today, Tuesday 22 December\./);
  assert.match(brief, /Don't pay this one yet.*\n- Halden Packaging GmbH, bill 11: bank account has changed\. 749\.70 euros\./);
  assert.match(brief, /Northgate Electrical Ltd, bill 12: 1,320 British pounds, due 25 December\./);
  assert.match(brief, /Juniper & Fig, request 1: 766\.92 US dollars, ends 27 December\./);
  assert.ok(brief.indexOf("Don't pay") < brief.indexOf("customer quotes"), "fraud signs come first");
});
test("the number at the top matches the records", async () => {
  const office = await openOffice(full);
  try {
    const open = office.bills!.bills().filter((b) => b.status === "needs_review"), soon = (d: string) => d !== "" && Date.parse(d) <= Date.parse("2026-12-29");
    const needs = open.filter((b) => b.findings.some((f) => f.level !== "note") || soon(b.reading.due_date)).length + office.quotes!.items().filter((q) => q.status === "waiting").length + 1;
    assert.match(await ask("morning_brief"), new RegExp(`^${needs} things need you today`));
  } finally { office.close(); }
});
test("every waiting bill and request is in the lists, or counted", async () => {
  const [bills, quotes] = [await ask("check_bills"), await ask("check_quotes")];
  assert.match(bills, /^19 bills are waiting\. 3 look fine\./);
  assert.match(quotes, /^25 customer requests are waiting\. 5 are ready/);
  const named = (text: string) => (text.match(/^- .*?(?:bill|request) \d+:/gm) ?? []).length + [...text.matchAll(/^- and (\d+) more/gm)].reduce((n, m) => n + Number(m[1]), 0);
  assert.equal(named(bills), 19);
  assert.equal(named(quotes), 26);
});
test("the details give the records' own totals, for all 52", async () => {
  const office = await openOffice(full);
  try {
    for (const b of office.bills!.bills()) {
      const text = await ask("bill_details", { bill: b.id });
      assert.ok(text.includes(spoken(b.reading.total, b.reading.currency)), `bill ${b.id}`);
      for (const f of b.findings) assert.ok(text.includes(f.title), `bill ${b.id}: ${f.title}`);
    }
    for (const q of office.quotes!.items()) {
      const text = await ask("quote_details", { request: q.id });
      if (q.quote.lines.some((l) => l.state === "priced")) assert.ok(text.includes(spoken(q.quote.total, q.quote.currency)), `request ${q.id}`);
      for (const f of q.quote.findings.slice(0, 12)) assert.ok(text.includes(f.title), `request ${q.id}: ${f.title}`);
    }
  } finally { office.close(); }
});
test("words written to trick an AI never reach the assistant", async () => {
  const office = await openOffice(full), traps: string[] = [];
  try {
    for (const f of [...office.bills!.bills().flatMap((b) => b.findings), ...office.quotes!.items().flatMap((q) => q.quote.findings)]) if (/^orders_in_/.test(f.code)) traps.push(...[...f.detail.matchAll(/[“"]([^”"]{12,})[”"]/g)].map((m) => m[1]!));
    assert.equal(traps.length >= 2, true, "the samples hold a trap on each side");
    const all = [await ask("morning_brief"), await ask("check_bills"), await ask("check_quotes")];
    for (const b of office.bills!.bills()) all.push(await ask("bill_details", { bill: b.id }), await ask("draft_supplier_email", { bill: b.id }));
    for (const q of office.quotes!.items()) all.push(await ask("quote_details", { request: q.id }));
    for (const trap of traps) for (const text of all) assert.ok(!text.includes(trap.slice(0, 40)), trap);
  } finally { office.close(); }
});
test("a bill with signs of fraud gets a phone call, never an email", async () => {
  for (const bill of [13, 14, 22]) {
    const { text, failed } = await useTool("draft_supplier_email", { bill }, full);
    assert.ok(failed && /Phone the supplier/.test(text) && !/To: /.test(text), text);
    assert.match(await ask("bill_details", { bill }), /Next step: phone the supplier/);
  }
});
test("a draft is saved, isn't sent, and an earlier draft isn't replaced", async () => {
  const office = await openOffice(small);
  try {
    const first = await ask("draft_supplier_email", { bill: 8 }, small);
    assert.match(first, /nothing was sent/); assert.match(first, /GBP 33\.00 too much/);
    (office.bills as unknown as { saveDraft(id: number, email: object, by: string): unknown }).saveDraft(8, { subject: "Mine", body: "Please send a corrected invoice." }, "Sam");
    assert.match(await ask("draft_supplier_email", { bill: 8 }, small), /Subject: Mine/);
  } finally { office.close(); }
});
test("no job changes a decision", async () => {
  const folder = await smallOffice();
  const state = async () => { const o = await openOffice(folder); try { return JSON.stringify([o.bills!.bills().map((b) => [b.id, b.status]), o.quotes!.items().map((q) => [q.id, q.status, q.number])]); } finally { o.close(); } };
  const before = await state(), files = readdirSync(join(folder, "customers"), { recursive: true }).length;
  for (const t of TOOLS) for (const n of [1, 8, 11]) await useTool(t.name, { bill: n, request: n, approve: true, person: "Sam", decision: "approve" }, folder);
  assert.equal(await state(), before);
  assert.equal(readdirSync(join(folder, "customers"), { recursive: true }).length, files);
  assert.ok(!TOOLS.some((t) => /approve|reject|decline|send|pay|export|delete/.test(t.name)));
});
test("the source never calls an agent's deciding commands", () => {
  for (const file of ["tools.ts", "brief.ts", "server.ts", "office.ts"]) assert.doesNotMatch(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), /\.(approve|approveClean|decide|decline|reopen|choose|export|correct)\(/, file);
});
test("numbers from small models are understood, and unclear ones are refused", async () => {
  for (const bill of [8, "8", "#8", "bill 8", 8.0]) assert.match(await ask("bill_details", { bill }), /^Bill 8 /);
  for (const bill of [undefined, null, "", "eight", "8 or 9", -8, 8.5, {}, [1, 2]]) assert.match(await ask("bill_details", { bill }), /^Which bill\?/, JSON.stringify(bill));
  const missing = await useTool("bill_details", { bill: 999 }, full);
  assert.ok(missing.failed && /999/.test(missing.text));
});
test("a name narrows the list, and an unknown one says so", async () => {
  const one = await ask("check_bills", { supplier: "brightwater" });
  assert.ok(/Brightwater/.test(one) && !/Halden/.test(one));
  assert.match(await ask("check_quotes", { customer: "Nobody Ltd" }), /No customer requests from Nobody Ltd are waiting/);
});
test("new files are counted, and nothing is sent to Claude unless switched on", async () => {
  const folder = join(temp(), "office");
  await makeOffice(folder);
  assert.match(await ask("morning_brief", {}, folder), /^Nothing needs you today\./);
  cpSync(join(agentFolder("bills"), "samples/bills/01-brightwater-nov.pdf"), join(folder, "suppliers/bills/a.pdf"));
  cpSync(join(agentFolder("quotes"), "samples/requests/01-juniper-reorder.eml"), join(folder, "customers/requests/b.eml"));
  assert.match(await ask("morning_brief", {}, folder), /1 new bill and 1 new customer request haven't been read yet/);
  assert.match(await ask("read_new_files", {}, folder), /switched off, because it uses your Claude account/);
  // Text that looks like yes doesn't switch it on.
  writeFileSync(join(folder, "office.json"), JSON.stringify({ paid_reading: "true" }));
  assert.match(await ask("read_new_files", {}, folder), /switched off/);
});
test("setup never replaces the person's own settings", async () => {
  const folder = join(temp(), "office");
  await makeOffice(folder);
  writeFileSync(join(folder, "office.json"), JSON.stringify({ paid_reading: true }));
  writeFileSync(join(folder, "customers/price-list.csv"), "mine");
  await makeOffice(folder);
  assert.equal(readFileSync(join(folder, "customers/price-list.csv"), "utf8"), "mine");
  assert.match(readFileSync(join(folder, "office.json"), "utf8"), /true/);
});
test("the demo never replaces a folder it didn't make", async () => {
  const folder = temp();
  writeFileSync(join(folder, "important.txt"), "keep");
  await assert.rejects(makeDemo(folder), /wasn't made by the demo/);
  assert.ok(existsSync(join(folder, "important.txt")));
});
test("one broken side doesn't stop the other", async () => {
  const folder = await smallOffice();
  writeFileSync(join(folder, "customers/settings.json"), "{ broken");
  const brief = await ask("morning_brief", {}, folder);
  assert.match(brief, /Halden Packaging/); assert.match(brief, /Customer quotes can't be opened/);
  assert.equal((await useTool("check_quotes", {}, folder)).failed, true);
  assert.equal((await useTool("check_bills", {}, folder)).failed, false);
});
test("a missing office explains what to do", async () => {
  const { text, failed } = await useTool("morning_brief", {}, join(temp(), "none"));
  assert.ok(failed && /npm run setup/.test(text));
});
