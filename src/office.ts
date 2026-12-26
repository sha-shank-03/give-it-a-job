// Finds the two agents and opens their records. Everything here looks; the only thing it writes is a draft email.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The exact versions this pack was tested with. */
export const AGENTS = {
  bills: { name: "invoice-agent", url: "https://github.com/sha-shank-03/invoice-agent.git", commit: "c1651d70ac6b816579defa69e14449717bfda5c2" },
  quotes: { name: "quote-agent", url: "https://github.com/sha-shank-03/quote-agent.git", commit: "068ebc6040ac9d00530f9bfa887edd981f9aab94" },
} as const;
export type Side = keyof typeof AGENTS;
export const agentFolder = (side: Side) => join(process.env.JOB_AGENTS_FOLDER ?? join(ROOT, "agents"), AGENTS[side].name);

export type Finding = { code: string; level: "stop" | "check" | "note"; title: string; detail: string; ask?: string; line?: string | null; blocks?: boolean };
export type Bill = {
  id: number; status: "needs_review" | "approved" | "rejected" | "exported"; at_risk: string; findings: Finding[];
  reading: { supplier: { name: string }; invoice_number: string; invoice_date: string; due_date: string; currency: string; total: string };
};
export type Quote = {
  id: number; name: string; status: "waiting" | "ready" | "declined"; received: string; number: string | null; message: { subject: string; body: string; by: string };
  quote: { currency: string; total: string; valid_until: string; customer: { name: string; company: string }; findings: Finding[]; questions: { text: string }[]; lines: { state: string; name: string; asked: string; quantity: string; unit: string; amount: string }[] };
};
type Draft = { recipient: string; subject: string; body: string };
export type BillsDesk = { bills(): Bill[]; bill(id: number): Bill; draft(id: number): Draft | null; plainDraft(id: number): Draft; scan(): Promise<{ waiting: unknown[]; refused: { name: string; why: string }[] }>; close(): void };
export type QuotesDesk = { items(): Quote[]; item(id: number): Quote; scan(): Promise<{ waiting: unknown[]; refused: { name: string; why: string }[] }>; close(): void };

export type Settings = { bills_folder: string; quotes_folder: string; paid_reading: boolean; today: string };
export const STARTER: Settings = { bills_folder: "suppliers", quotes_folder: "customers", paid_reading: false, today: "" };

/** A problem the person can fix. Its message is shown to them as it is. */
export class OfficeError extends Error { override name = "OfficeError"; }

export function loadSettings(folder: string): Settings {
  const path = join(folder, "office.json");
  if (!existsSync(path)) throw new OfficeError("The office isn't set up yet. Run npm run setup in the give-it-a-job folder first.");
  let given: Partial<Settings>;
  try { given = JSON.parse(readFileSync(path, "utf8")) as Partial<Settings>; } catch { throw new OfficeError("office.json isn't valid JSON. Fix it and try again."); }
  return {
    bills_folder: resolve(folder, String(given.bills_folder ?? STARTER.bills_folder)), quotes_folder: resolve(folder, String(given.quotes_folder ?? STARTER.quotes_folder)),
    // Only a real true counts, so a typo can't switch on something that costs money.
    paid_reading: given.paid_reading === true, today: /^\d{4}-\d{2}-\d{2}$/.test(String(given.today ?? "")) ? String(given.today) : "",
  };
}

export type Office = { folder: string; settings: Settings; today: string; bills: BillsDesk | null; quotes: QuotesDesk | null; problems: string[]; close(): void };

export async function deskClass(side: Side): Promise<{ new (folder: string, options?: { now?: () => Date }): BillsDesk & QuotesDesk; init(folder: string): string }> {
  const path = join(agentFolder(side), "src/desk.ts");
  if (!existsSync(path)) throw new OfficeError(`The ${AGENTS[side].name} isn't here yet. Run npm run setup in the give-it-a-job folder first.`);
  return ((await import(pathToFileURL(path).href)) as { Desk: Awaited<ReturnType<typeof deskClass>> }).Desk;
}

const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Opens both desks. If one can't be opened, the other still works and the reason is passed on. */
export async function openOffice(folder: string): Promise<Office> {
  const settings = loadSettings(folder), problems: string[] = [];
  const now = settings.today ? () => new Date(`${settings.today}T09:00:00Z`) : undefined;
  const open = async (side: Side, home: string) => {
    try {
      const desk = new (await deskClass(side))(home, now ? { now } : {});
      try { if (side === "bills") desk.bills(); else desk.items(); } catch (error) { desk.close(); throw error; }
      return desk;
    } catch (error) { problems.push(`${side === "bills" ? "Supplier bills" : "Customer quotes"} can't be opened. ${(error as Error).message}`); return null; }
  };
  const bills = await open("bills", settings.bills_folder), quotes = await open("quotes", settings.quotes_folder);
  return { folder, settings, today: settings.today || localDate(new Date()), bills, quotes, problems, close() { bills?.close(); quotes?.close(); } };
}

/** Findings that mean "phone them, don't write back". The same list the invoice agent uses. */
const CALL_FIRST = ["bank_changed", "lookalike_supplier", "orders_in_bill", "tax_id_changed"];
/** These findings repeat words that were written to trick an AI. The words themselves are never passed on. */
const HOSTILE = ["orders_in_bill", "orders_in_request"];
export const mustCall = (bill: Bill) => bill.findings.some((f) => CALL_FIRST.includes(f.code));
export const isHostile = (f: Finding) => HOSTILE.includes(f.code);
export const flagged = (findings: Finding[]) => findings.filter((f) => f.level !== "note");
