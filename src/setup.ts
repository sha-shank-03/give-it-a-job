// Downloads the two agents at the tested versions, and makes the folders for the person's own files or the sample ones.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { AGENTS, agentFolder, deskClass, OfficeError, STARTER, type Side } from "./office.ts";

const SIDES = Object.keys(AGENTS) as Side[];

function run(command: string, args: string[], cwd?: string): string {
  const done = spawnSync(command, args, { cwd, encoding: "utf8", shell: process.platform === "win32" && command === "npm" });
  if (done.error) throw new OfficeError(`${command} isn't installed, or can't be started. Install it and try again.`);
  if (done.status !== 0) throw new OfficeError(`${command} ${args[0]} failed: ${(done.stderr || done.stdout).trim().split("\n").slice(-3).join(" ")}`);
  return done.stdout.trim();
}
export const versionOf = (side: Side): string | null => (existsSync(join(agentFolder(side), ".git")) ? run("git", ["rev-parse", "HEAD"], agentFolder(side)) : null);

export function getAgents(say: (text: string) => void) {
  for (const side of SIDES) {
    const { name, url, commit } = AGENTS[side], home = agentFolder(side);
    if (!existsSync(home)) {
      say(`Downloading the ${name}...`);
      run("git", ["clone", "--quiet", url, home]);
      run("git", ["checkout", "--quiet", commit], home);
    } else if (versionOf(side) !== commit) {
      if (run("git", ["status", "--porcelain"], home)) throw new OfficeError(`You changed files in ${home}, so it was left alone. Move your changes somewhere else, then run setup again.`);
      say(`Updating the ${name}...`);
      run("git", ["fetch", "--quiet", "origin"], home);
      run("git", ["checkout", "--quiet", commit], home);
      rmSync(join(home, "node_modules"), { recursive: true, force: true });
    }
    if (!existsSync(join(home, "node_modules"))) { say(`Installing what the ${name} needs...`); run("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund"], home); }
  }
}

export async function makeOffice(folder: string) {
  mkdirSync(folder, { recursive: true });
  if (!existsSync(join(folder, "office.json"))) writeFileSync(join(folder, "office.json"), `${JSON.stringify(STARTER, null, 2)}\n`);
  const settings = JSON.parse(readFileSync(join(folder, "office.json"), "utf8")) as Partial<typeof STARTER>;
  (await deskClass("bills")).init(resolve(folder, settings.bills_folder ?? STARTER.bills_folder));
  (await deskClass("quotes")).init(resolve(folder, settings.quotes_folder ?? STARTER.quotes_folder));
}

type DemoBill = { id: number; findings: { level: string }[]; review_hash: string };
type DemoBills = { scan(): Promise<unknown>; addReading(file: string, first: unknown, by: string, second?: unknown): number; bills(): DemoBill[]; approveClean(items: DemoBill[], person: string): unknown; close(): void };
type DemoQuotes = { scan(): Promise<{ waiting: { id: number; name: string }[] }>; addReading(id: number, first: unknown, by: string, second?: unknown): unknown; items(): { id: number; name: string; review_hash: string }[]; saveMessage(id: number, message: unknown, by: string): unknown; approve(id: number, choice: { review_hash: string; person: string }): Promise<unknown>; close(): void };

export const DEMO_DAY = "2026-12-22";
const PERSON = "Sam (sample)";

/** A believable morning. The agents' own demos have all 26 bills and all 26 requests. */
const DEMO_BILLS = ["01", "02", "03", "04", "05", "06", "07", "08", "11", "12", "13", "15"];
const DEMO_REQUESTS = ["01", "02", "03", "07", "20"];

/** Fills a folder with made-up bills and requests. The readings were recorded earlier, so no account is needed. */
export async function makeDemo(folder: string, everything = false) {
  if (existsSync(folder)) {
    // Only a folder this command made is ever replaced.
    const mine = existsSync(join(folder, ".sample-office"));
    if (!mine && readdirSync(folder).length) throw new OfficeError(`${folder} wasn't made by the demo, so it was left alone. Use --folder to pick another place.`);
    rmSync(folder, { recursive: true, force: true });
  }
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, ".sample-office"), "Made by the demo. Everything in this folder is made up and is replaced each time the demo runs.\n");
  writeFileSync(join(folder, "office.json"), `${JSON.stringify({ ...STARTER, today: DEMO_DAY }, null, 2)}\n`);
  const load = (path: string) => (existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as unknown) : undefined);
  const on = (day: string) => ({ now: () => new Date(`${day}T09:00:00Z`) });

  const suppliers = join(folder, STARTER.bills_folder), billSamples = join(agentFolder("bills"), "samples");
  mkdirSync(suppliers);
  cpSync(join(billSamples, "settings.json"), join(suppliers, "settings.json"));
  const chosen = (from: string, names: string[]) => readdirSync(from).filter((f) => everything || names.includes(f.slice(0, 2))).sort();
  const files = chosen(join(billSamples, "bills"), DEMO_BILLS);
  for (const file of files) cpSync(join(billSamples, "bills", file), join(suppliers, "bills", file));
  const Bills = await deskClass("bills");
  const bills = new Bills(suppliers, on(DEMO_DAY)) as unknown as DemoBills;
  try {
    await bills.scan();
    const reading = (file: string, kind: string) => load(join(billSamples, "readings", `${file}.${kind}.json`));
    for (const file of files) {
      bills.addReading(file, reading(file, "first"), "Claude (recorded)", reading(file, "second"));
      // November was dealt with last month, so the brief starts with December.
      if (file.startsWith("07-")) bills.approveClean(bills.bills(), PERSON);
    }
  } finally { bills.close(); }

  const customers = join(folder, STARTER.quotes_folder), quoteSamples = join(agentFolder("quotes"), "samples");
  mkdirSync(customers);
  for (const name of ["settings.json", "price-list.csv"]) cpSync(join(quoteSamples, name), join(customers, name));
  for (const name of chosen(join(quoteSamples, "requests"), DEMO_REQUESTS)) cpSync(join(quoteSamples, "requests", name), join(customers, "requests", name), { recursive: true });
  const Quotes = await deskClass("quotes");
  const read = async (day: string, work: (desk: DemoQuotes) => Promise<void>) => { const desk = new Quotes(customers, on(day)) as unknown as DemoQuotes; try { await work(desk); } finally { desk.close(); } };
  await read("2026-11-27", async (desk) => {
    for (const w of (await desk.scan()).waiting) desk.addReading(w.id, load(join(quoteSamples, "readings", `${w.name}.first.json`)), "Claude (recorded)", load(join(quoteSamples, "readings", `${w.name}.second.json`)));
    // One quote was approved a while ago and is about to run out.
    const first = desk.items()[0]!;
    await desk.approve(first.id, { review_hash: first.review_hash, person: PERSON });
  });
  await read(DEMO_DAY, async (desk) => {
    for (const item of desk.items().slice(1)) { const reply = load(join(quoteSamples, "replies", `${item.name}.json`)); if (reply) desk.saveMessage(item.id, reply, "Claude (recorded)"); }
  });
}
export const isDemo = (folder: string) => basename(folder) === "demo-office" || existsSync(join(folder, ".sample-office"));
