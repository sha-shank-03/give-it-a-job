// The jobs an assistant can do. None of them can approve, pay, send, export or delete anything.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { billName, billTotal, morningBrief, quoteName, reasons, sortBills, sortQuotes } from "./brief.ts";
import { agentFolder, flagged, isHostile, mustCall, OfficeError, openOffice, type Bill, type Finding, type Office, type Side } from "./office.ts";
import { count, dayName, list, plainText, spoken } from "./words.ts";

type Schema = { type: "object"; properties: Record<string, { type: "integer" | "string"; description: string }>; required?: string[]; additionalProperties: false };
export type Tool = { name: string; title: string; description: string; inputSchema: Schema; writes?: boolean; costs?: boolean; run: (office: Office, args: Record<string, unknown>) => Promise<string> | string };

const nothing: Schema = { type: "object", properties: {}, additionalProperties: false };
const LONGEST_LIST = 12;

const needBills = (o: Office) => { if (!o.bills) throw new OfficeError(o.problems.find((p) => p.startsWith("Supplier")) ?? "Supplier bills can't be opened."); return o.bills; };
const needQuotes = (o: Office) => { if (!o.quotes) throw new OfficeError(o.problems.find((p) => p.startsWith("Customer")) ?? "Customer quotes can't be opened."); return o.quotes; };
/** Small models often send "8", "bill 8" or "#8". Anything with one clear number is accepted. */
function id(value: unknown, what: string): number {
  const found = String(value ?? "").match(/\d+/g);
  if (found?.length !== 1 || /-\s*\d|\d\.\d/.test(String(value))) throw new OfficeError(`Which ${what}? Give its number, as shown by ${what === "bill" ? "check_bills" : "check_quotes"}.`);
  return Number(found[0]);
}
const matches = (name: string, wanted: unknown) => { const w = plainText(wanted).toLowerCase(); return !w || name.toLowerCase().includes(w); };
const point = (f: Finding) => `- ${f.title}.${isHostile(f) ? " The words are left out here on purpose. They were ignored." : ` ${plainText(f.detail, 280)}`}`;
const some = <T,>(items: T[], say: (x: T) => string) => items.slice(0, LONGEST_LIST).map((x) => `- ${say(x)}`).join("\n") + (items.length > LONGEST_LIST ? `\n- and ${items.length - LONGEST_LIST} more, on the review page` : "");
const tooMuch = (b: Bill) => (b.at_risk === "0" ? "" : spoken(b.at_risk, b.reading.currency) === billTotal(b) ? ", and all of it may be too much" : `, and ${spoken(b.at_risk, b.reading.currency)} of that may be too much`);
const why = (findings: Finding[]) => reasons(findings, 4);

async function unread(o: Office) { return { bills: (await o.bills?.scan())?.waiting.length ?? 0, quotes: (await o.quotes?.scan())?.waiting.length ?? 0 }; }

/** Runs an agent's own "read" command, which sends new files to Claude with the person's own account. */
function readWithClaude(side: Side, folder: string): Promise<string> {
  return new Promise((done) => {
    const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(agentFolder(side), "src/cli.ts"), "read", "--folder", folder], { cwd: agentFolder(side), stdio: ["ignore", "ignore", "pipe"] });
    let error = "";
    child.stderr.on("data", (chunk: Buffer) => { error = (error + chunk.toString()).slice(-600); });
    child.on("error", (e) => done(e.message));
    child.on("close", (code) => done(code ? plainText(error, 300) || "Some files couldn't be read." : ""));
  });
}

export const TOOLS: Tool[] = [
  {
    name: "morning_brief", title: "Morning brief",
    description: "What needs the business owner today: bills to stop or decide, payments due, customer quotes waiting, and quotes about to run out. Use for 'good morning', 'what needs me today', 'brief me' or 'anything urgent?'. Read the answer out as it is.",
    inputSchema: nothing, run: async (o) => { const fresh = await unread(o); return morningBrief(o, fresh); },
  },
  {
    name: "check_bills", title: "Check supplier bills",
    description: "Lists supplier bills that are waiting and what is wrong with each one, such as overcharges, duplicates or a changed bank account. Use for questions about bills, invoices, suppliers or what the owner has to pay.",
    inputSchema: { type: "object", properties: { supplier: { type: "string", description: "Only bills from this supplier. Leave out for all of them." } }, additionalProperties: false },
    run: (o, args) => {
      const all = needBills(o).bills().filter((b) => matches(plainText(b.reading.supplier.name, 200), args.supplier));
      const about = plainText(args.supplier) ? ` from ${plainText(args.supplier)}` : "";
      const { open, call, decide, fine } = sortBills(all, o.today);
      if (!open.length) return `No bills${about} are waiting. ${all.length ? `${count(all.length, "bill has", "bills have")} already been decided.` : "None have been read yet."}`;
      const extra = [...call, ...decide].filter((b) => b.at_risk !== "0");
      return [
        `${count(open.length, "bill is", "bills are")} waiting${about}. ${count(fine.length, "looks", "look")} fine.`,
        ...(call.length ? [`Don't pay these yet. Phone the supplier on a number you already have.\n${some(call, (b) => `${billName(b)}: ${why(b.findings)}. ${billTotal(b)}.`)}`] : []),
        ...(decide.length ? [`These have a problem.\n${some(decide, (b) => `${billName(b)}: ${why(b.findings)}. ${billTotal(b)}${tooMuch(b)}.`)}`] : []),
        ...(fine.length ? [`These look fine.\n${some(fine, (b) => `${billName(b)}: ${billTotal(b)}, due ${b.reading.due_date ? dayName(b.reading.due_date, o.today) : "date not given"}.`)}`] : []),
        ...(extra.length ? ["Ask about a bill by its number for the details."] : []),
      ].join("\n\n");
    },
  },
  {
    name: "bill_details", title: "One bill in detail",
    description: "Explains one supplier bill: who it is from, the total, when it is due, and exactly what was found. Needs the bill's number from check_bills or morning_brief.",
    inputSchema: { type: "object", properties: { bill: { type: "integer", description: "The bill's number, such as 8." } }, required: ["bill"], additionalProperties: false },
    run: (o, args) => {
      const desk = needBills(o), b = desk.bill(id(args.bill, "bill"));
      const state = { needs_review: "It is waiting for the owner's decision.", approved: "The owner has approved it.", rejected: "The owner has rejected it.", exported: "It was approved and exported to the accounts." }[b.status];
      const next = b.status !== "needs_review" ? "" : mustCall(b) ? "Next step: phone the supplier on a number you already have. Don't use the number or email on this bill." : b.findings.some((f) => f.ask) ? "Next step: ask the supplier. draft_supplier_email prepares the email." : flagged(b.findings).length ? "Next step: look at the bill on the review page." : "Next step: approve it on the review page if you're happy with it.";
      return [
        `Bill ${b.id} is from ${plainText(b.reading.supplier.name, 40) || "an unnamed supplier"}, invoice ${plainText(b.reading.invoice_number, 30) || "with no number"}. The total is ${billTotal(b)}${b.reading.due_date ? `, due ${dayName(b.reading.due_date, o.today)}` : ""}. ${state}`,
        ...(b.findings.length ? [`What was found:\n${b.findings.map(point).join("\n")}`] : ["Nothing was flagged."]),
        ...(b.at_risk !== "0" ? [`Possibly too much: ${spoken(b.at_risk, b.reading.currency)}.`] : []), ...(next ? [next] : []),
      ].join("\n\n");
    },
  },
  {
    name: "draft_supplier_email", title: "Draft an email to a supplier", writes: true,
    description: "Prepares an email asking a supplier about a problem on their bill, such as an overcharge. It only saves a draft. It never sends anything. Needs the bill's number.",
    inputSchema: { type: "object", properties: { bill: { type: "integer", description: "The bill's number, such as 8." } }, required: ["bill"], additionalProperties: false },
    run: (o, args) => {
      const desk = needBills(o), number = id(args.bill, "bill");
      // A draft someone already wrote is shown again, never replaced.
      // When a bill shows signs of fraud, plainDraft refuses, and an older draft isn't offered either.
      const d = (mustCall(desk.bill(number)) ? null : desk.draft(number)) ?? desk.plainDraft(number);
      return `Here is the draft. It is saved, and nothing was sent.\n\nTo: ${plainText(d.recipient, 100) || "add the supplier's email yourself"}\nSubject: ${plainText(d.subject, 150)}\n\n${d.body.slice(0, 3000)}`;
    },
  },
  {
    name: "check_quotes", title: "Check customer quotes",
    description: "Lists customers' price requests and the quotes prepared for them: what each is worth, which are ready for the owner's yes, and what is still open. Use for questions about customers, quotes, enquiries or orders.",
    inputSchema: { type: "object", properties: { customer: { type: "string", description: "Only requests from this customer. Leave out for all of them." } }, additionalProperties: false },
    run: (o, args) => {
      const all = needQuotes(o).items().filter((q) => matches(plainText(`${q.quote.customer.company} ${q.quote.customer.name}`, 400), args.customer));
      const about = plainText(args.customer) ? ` from ${plainText(args.customer)}` : "";
      const { open, stuck, fine } = sortQuotes(all, o.today);
      const done = all.filter((q) => q.status === "ready");
      const approved = done.length ? [`Already approved.\n${some(done, (q) => `${quoteName(q)}: quote ${q.number}, ${spoken(q.quote.total, q.quote.currency)}, valid until ${dayName(q.quote.valid_until, o.today)}.`)}`] : [];
      if (!open.length) return [`No customer requests${about} are waiting.`, ...approved].join("\n\n");
      const priced = (q: (typeof open)[number]) => (q.quote.lines.some((l) => l.state === "priced") ? spoken(q.quote.total, q.quote.currency) : "not priced yet");
      return [
        `${count(open.length, "customer request is", "customer requests are")} waiting${about}. ${count(fine.length, "is", "are")} ready for the owner's yes.`,
        ...(fine.length ? [`Ready.\n${some(fine, (q) => `${quoteName(q)}: ${priced(q)}.`)}`] : []),
        ...(stuck.length ? [`Look at these first.\n${some(stuck, (q) => `${quoteName(q)}: ${why(q.quote.findings)}. ${priced(q)}.`)}`] : []), ...approved,
      ].join("\n\n");
    },
  },
  {
    name: "quote_details", title: "One quote in detail",
    description: "Explains one customer request: what they want, each price, the total, open questions, and the reply that is ready. Needs the request's number from check_quotes or morning_brief.",
    inputSchema: { type: "object", properties: { request: { type: "integer", description: "The request's number, such as 3." } }, required: ["request"], additionalProperties: false },
    run: (o, args) => {
      const q = needQuotes(o).item(id(args.request, "request")), { quote } = q;
      const priced = quote.lines.filter((l) => l.state === "priced"), openLines = quote.lines.filter((l) => l.state === "open");
      const state = { waiting: "It is waiting for the owner's decision.", ready: `The owner approved it as quote ${q.number}. It is valid until ${dayName(quote.valid_until, o.today)}.`, declined: "The owner declined it." }[q.status];
      return [
        `Request ${q.id} is from ${plainText(quote.customer.company || quote.customer.name || q.name, 40)}. ${priced.length ? `The quote comes to ${spoken(quote.total, quote.currency)}.` : "Nothing is priced yet."} ${state}`,
        ...(priced.length ? [`Priced:\n${some(priced, (l) => `${plainText(l.quantity, 20)} ${plainText(l.unit, 20)} of ${plainText(l.name, 80)}: ${spoken(l.amount, quote.currency)}.`)}`] : []),
        ...(openLines.length ? [`Still open:\n${some(openLines, (l) => plainText(l.asked, 100))}`] : []),
        ...(quote.findings.length ? [`What was found:\n${quote.findings.slice(0, LONGEST_LIST).map(point).join("\n")}`] : ["Nothing was flagged."]),
        // A request that tries to give an AI orders doesn't get its words passed on through the reply either.
        ...(q.status === "waiting" && !quote.findings.some(isHostile) ? [`The reply that is ready, not sent:\n${q.message.body.slice(0, 1500)}`] : []),
      ].join("\n\n");
    },
  },
  {
    name: "read_new_files", title: "Read new bills and requests", writes: true, costs: true,
    description: "Reads new supplier bills and customer requests that were added to the folders. Use only when the owner asks to read or process new files. This uses the owner's Claude account, so it works only if they switched it on.",
    inputSchema: nothing,
    run: async (o) => {
      const before = await unread(o), total = before.bills + before.quotes;
      if (!total) return "There is nothing new to read.";
      const what = list([...(before.bills ? [count(before.bills, "new bill")] : []), ...(before.quotes ? [count(before.quotes, "new customer request")] : [])]);
      if (!o.settings.paid_reading) return `${what} ${total === 1 ? "is" : "are"} waiting to be read. Reading here is switched off, because it uses your Claude account and costs money. Either open the give-it-a-job folder in Claude Code and ask it to read them, or set paid_reading to true in office.json.`;
      const errors = (await Promise.all([before.bills ? readWithClaude("bills", o.settings.bills_folder) : "", before.quotes ? readWithClaude("quotes", o.settings.quotes_folder) : ""])).filter(Boolean);
      const after = await unread(o), read = total - after.bills - after.quotes;
      return [`Read ${read} of ${count(total, "new file")}.`, ...errors.map((e) => `Problem: ${e}`), ...(read ? ["Ask for the brief to hear what was found."] : [])].join(" ");
    },
  },
];

/** Opens the records, does one job and closes them again, so the answer is always up to date. */
export async function useTool(name: string, args: Record<string, unknown>, folder: string): Promise<{ text: string; failed: boolean }> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { text: `There is no job called ${plainText(name)}. The jobs are ${list(TOOLS.map((t) => t.name))}.`, failed: true };
  let office: Office | null = null;
  try {
    office = await openOffice(folder);
    return { text: await tool.run(office, args), failed: false };
  } catch (error) {
    const e = error as Error;
    // The agents' own messages are written for the person. Anything else is a fault, so only its first line is shown.
    return { text: e.name === "DeskError" || e.name === "OfficeError" ? plainText(e.message, 400) : `Something went wrong: ${plainText(e.message.split("\n")[0], 200)}`, failed: true };
  } finally { office?.close(); }
}
