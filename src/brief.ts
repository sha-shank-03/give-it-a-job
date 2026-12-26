// Works out what needs the person today. Plain code picks the order and copies the figures, so no AI model does sums here.
import { flagged, mustCall, type Bill, type Finding, type Office, type Quote } from "./office.ts";
import { count, dayName, daysUntil, list, plainText, spoken } from "./words.ts";

const SOON = 7;
const MOST = 3;

export const billName = (b: Bill) => `${plainText(b.reading.supplier.name, 40) || "an unnamed supplier"}, bill ${b.id}`;
export const quoteName = (q: Quote) => `${plainText(q.quote.customer.company || q.quote.customer.name || q.name, 40)}, request ${q.id}`;
export const billTotal = (b: Bill) => spoken(b.reading.total, b.reading.currency);
const worst = (findings: { level: string }[]) => (findings.some((f) => f.level === "stop") ? 0 : findings.some((f) => f.level === "check") ? 1 : 2);

/** What is wrong, as part of a sentence. A few titles only make sense as headings, so those get their own words. */
const IN_A_SENTENCE: Record<string, string> = { also_asked: "they also ask you something", duplicate: "you already have this bill", orders_in_bill: "it has hidden orders for an AI", orders_in_request: "it has orders for an AI in it" };
export const reasons = (findings: Finding[], most = 2) => {
  const all = [...new Set(flagged(findings).map((f) => IN_A_SENTENCE[f.code] ?? `${f.title.charAt(0).toLowerCase()}${f.title.slice(1)}`))];
  return plainText(list(all.slice(0, most)), 160);
};

/** Says the first few and how many more there are, so a busy day can still be listened to. */
function some<T>(items: T[], say: (item: T) => string): string {
  const more = items.length - MOST;
  return items.slice(0, more === 1 ? MOST + 1 : MOST).map((x) => `- ${say(x)}`).join("\n") + (more > 1 ? `\n- and ${more} more` : "");
}

export function sortBills(bills: Bill[], today: string) {
  const open = bills.filter((b) => b.status === "needs_review");
  const call = open.filter(mustCall);
  const decide = open.filter((b) => !mustCall(b) && flagged(b.findings).length).sort((a, b) => worst(a.findings) - worst(b.findings));
  const fine = open.filter((b) => !flagged(b.findings).length);
  const left = (b: Bill) => daysUntil(b.reading.due_date, today);
  const due = fine.filter((b) => left(b) !== null && left(b)! <= SOON).sort((a, b) => left(a)! - left(b)!);
  return { open, call, decide, fine, due, unsent: bills.filter((b) => b.status === "approved") };
}

export function sortQuotes(quotes: Quote[], today: string) {
  const open = quotes.filter((q) => q.status === "waiting");
  const by = (a: Quote, b: Quote) => a.received.localeCompare(b.received);
  const ending = quotes.filter((q) => { const left = q.status === "ready" ? daysUntil(q.quote.valid_until, today) : null; return left !== null && left >= 0 && left <= SOON; }).sort((a, b) => a.quote.valid_until.localeCompare(b.quote.valid_until));
  return { open, stuck: open.filter((q) => flagged(q.quote.findings).length).sort((a, b) => worst(a.quote.findings) - worst(b.quote.findings) || by(a, b)), fine: open.filter((q) => !flagged(q.quote.findings).length).sort(by), ending };
}


const longDay = (day: string, weekday = true) => new Intl.DateTimeFormat("en-GB", { ...(weekday ? { weekday: "long" } : {}), day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(day));

export function morningBrief(office: Pick<Office, "bills" | "quotes" | "problems" | "today" | "settings">, unread: { bills: number; quotes: number }): string {
  const { today } = office, parts: string[] = [];
  let needs = 0;
  if (office.bills) {
    const b = sortBills(office.bills.bills(), today);
    needs += b.call.length + b.decide.length + b.due.length;
    if (b.call.length) parts.push(`Don't pay ${b.call.length === 1 ? "this one" : `these ${b.call.length}`} yet. Phone the supplier on a number you already have.\n${some(b.call, (x) => `${billName(x)}: ${reasons(x.findings)}. ${billTotal(x)}.`)}`);
    if (b.decide.length) parts.push(`${count(b.decide.length, "bill has a problem", "bills have a problem")} to look at.\n${some(b.decide, (x) => `${billName(x)}: ${reasons(x.findings)}. ${billTotal(x)}.`)}`);
    if (b.due.length) parts.push(`${count(b.due.length, "bill looks fine and is", "bills look fine and are")} due now or within ${SOON} days.\n${some(b.due, (x) => { const late = daysUntil(x.reading.due_date, today)! < 0; return `${billName(x)}: ${billTotal(x)}, ${late ? "was " : ""}due ${dayName(x.reading.due_date, today)}.`; })}`);
    const later = b.fine.length - b.due.length;
    if (later) parts.push(`${count(later, "more bill looks fine", "more bills look fine")} and can wait.`);
    if (b.unsent.length) parts.push(`${count(b.unsent.length, "approved bill hasn't", "approved bills haven't")} been exported to your accounts yet.`);
  }
  if (office.quotes) {
    const q = sortQuotes(office.quotes.items(), today);
    needs += q.open.length + q.ending.length;
    if (q.fine.length) parts.push(`${count(q.fine.length, "customer quote is", "customer quotes are")} ready for your yes.\n${some(q.fine, (x) => `${quoteName(x)}: ${spoken(x.quote.total, x.quote.currency)}.`)}`);
    if (q.stuck.length) parts.push(`${count(q.stuck.length, "customer request needs", "customer requests need")} a closer look first.\n${some(q.stuck, (x) => `${quoteName(x)}: ${reasons(x.quote.findings)}.`)}`);
    if (q.ending.length) parts.push(`${count(q.ending.length, "approved quote runs", "approved quotes run")} out within ${SOON} days. Chase ${q.ending.length === 1 ? "it" : "them"} if they haven't answered.\n${some(q.ending, (x) => `${quoteName(x)}: ${spoken(x.quote.total, x.quote.currency)}, ends ${dayName(x.quote.valid_until, today)}.`)}`);
  }
  const fresh = [...(unread.bills ? [count(unread.bills, "new bill")] : []), ...(unread.quotes ? [count(unread.quotes, "new customer request")] : [])];
  if (fresh.length) parts.push(`${list(fresh)} ${unread.bills + unread.quotes === 1 ? "hasn't" : "haven't"} been read yet.`);
  parts.push(...office.problems);
  if (office.settings.today) parts.push(`This is a sample office with made-up data. It is always ${longDay(today, false)} here.`);
  const nothing = !needs && !fresh.length && !office.problems.length;
  if (nothing) return ["Nothing needs you today.", ...parts].join("\n\n");
  const opening = needs ? `${count(needs, "thing needs", "things need")} you today, ${longDay(today)}.` : "Nothing is waiting for a decision.";
  return [opening, ...parts, ...(needs ? ["To say yes or no, open your review pages with npm run review."] : [])].join("\n\n");
}
