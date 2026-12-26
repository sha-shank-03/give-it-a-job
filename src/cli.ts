#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { AGENTS, agentFolder, loadSettings, OfficeError, openOffice, ROOT, type Side } from "./office.ts";
import { getAgents, makeDemo, makeOffice, versionOf } from "./setup.ts";
import { TOOLS, useTool } from "./tools.ts";

const HELP = `Business skills for the AI assistant you already have.

  npm run setup             Download the two agents and make your folders
  npm run demo              Make a sample office and show its morning brief
  npm run brief             What needs you today
  npm run review            Open the pages where you say yes or no
  npm run connect -- claude Connect Claude Code, in any folder
  npm run connect -- jarvis Connect OpenJarvis or OpenUltron
  npm run connect -- deepseek   Connect DeepSeek Harness
  npm run doctor            Check that everything works

  npm run office -- ask <job> ['{"bill": 8}']
                            Use one job directly: ${TOOLS.map((t) => t.name).join(", ")}
  npm run bills -- <command>    Any command of the invoice agent, with your folder
  npm run quotes -- <command>   Any command of the quote agent, with your folder

Options: --folder <path> (default: my-office)   --demo (use the sample office)

Nothing here can approve, pay or send. A person does that.`;

const print = (text: string) => process.stdout.write(`${text}\n`);
const argv = process.argv.slice(2);
// Everything after "bills" or "quotes" belongs to that agent, so it isn't parsed here.
const forAgent = argv[0] === "bills" || argv[0] === "quotes";
const mine = forAgent ? argv.slice(0, 1) : argv, theirs = forAgent ? argv.slice(1) : [];
const flag = (name: string) => { const i = theirs.indexOf(name); return i === -1 ? undefined : theirs.splice(i, name === "--demo" ? 1 : 2)[name === "--demo" ? 0 : 1]; };
const { values, positionals } = parseArgs({ args: mine, allowPositionals: true, options: { folder: { type: "string" }, demo: { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false } } });
const [command = "help", ...args] = positionals;
const demo = Boolean(flag("--demo")) || values.demo;
const folder = resolve(flag("--folder") ?? values.folder ?? process.env.OFFICE_FOLDER ?? join(ROOT, command === "demo" || demo ? "demo-office" : "my-office"));

/** Runs an agent's own command line with the right folder. */
function agent(side: Side, given: string[]) {
  const settings = loadSettings(folder);
  if (!existsSync(agentFolder(side))) throw new OfficeError("Run npm run setup first.");
  return spawn(process.execPath, ["--disable-warning=ExperimentalWarning", join(agentFolder(side), "src/cli.ts"), ...given, "--folder", side === "bills" ? settings.bills_folder : settings.quotes_folder], { stdio: "inherit" });
}

const serverArgs = ["--disable-warning=ExperimentalWarning", join(ROOT, "src/server.ts"), "--folder", folder];

function connect(to: string | undefined) {
  if (to === "claude") {
    const quoted = [process.execPath, ...serverArgs].map((a) => (/[^\w./:=@-]/.test(a) ? `"${a}"` : a)).join(" ");
    return print(`Inside the give-it-a-job folder, Claude Code finds everything by itself. Say yes when it asks about the server.\n\nTo use it from any folder, run:\n\n  claude mcp add --scope user give-it-a-job -- ${quoted}`);
  }
  if (to === "jarvis" || to === "ultron") {
    const path = join(folder, "jarvis-server.json");
    loadSettings(folder);
    writeFileSync(path, `${JSON.stringify([{ name: "give-it-a-job", command: process.execPath, args: serverArgs }], null, 2)}\n`);
    const name = to === "jarvis" ? "jarvis" : "uv run ultron";
    return print(`Open config.toml in the .openjarvis folder of your home folder. Change or add these lines.
If a section such as [tools] is already there, edit it. Don't add a second one.

[agent]
default_agent = "native_react"

[tools]
enabled = [${TOOLS.map((t) => JSON.stringify(t.name)).join(", ")}]

[tools.mcp]
enabled = true
servers = '${path}'

Then restart it and try:

  ${name} ask "What needs me today?"

Why the [tools] line matters: the usual settings also give the assistant a command line on your computer. Bills and emails come from strangers, so this list leaves that out. Add other tools only if you need them.${to === "ultron" ? "\n\nThis works in OpenUltron's command line and chat page. Its voice orb has a fixed set of tools and can't use this yet." : ""}`);
  }
  if (to === "deepseek" || to === "dsh") {
    const path = join(folder, "deepseek-harness.yml");
    loadSettings(folder);
    // Every value is written as JSON, which YAML reads as it is, so a path with spaces or backslashes stays whole.
    const yaml = ["# Made by npm run connect -- deepseek. It gives DeepSeek Harness the Give It a Job tools.", "- insert:", "    - id: give-it-a-job", "      name: '@deepseek-ai/dsh-mcp-client'", "      config:", "        serverName: give-it-a-job", "        transport: stdio", `        command: ${JSON.stringify(process.execPath)}`, `        args: ${JSON.stringify(serverArgs)}`];
    writeFileSync(path, `${yaml.join("\n")}\n`);
    return print(`Start DeepSeek Harness from the give-it-a-job folder, with the tools added:

  cd "${ROOT.replace(/[\\/]$/, "")}"
  npx @deepseek-ai/dsh web --patch "${path}"

Keep --patch right after "web". Choose the give-it-a-job folder as the workspace, so it finds the three skills. Then ask: What needs me today?

To have the tools every time, save a copy of that file as cordis.patch.yml in the .dsh folder of your home folder. If a file with that name is already there, add these lines to it instead.

Good to know:
- For questions, pick Read Only under the message box. The tools still work in it, and the assistant's own commands can't change your files.
- Close the review pages when you have decided. The assistant has a command line and can reach them while they are open, in Read Only too.
- What the tools answer goes to the AI model you chose there. With the usual setting, that is DeepSeek.
- DeepSeek Harness sends usage data to its maker. Set DSH_TELEMETRY_MODE=DISABLED before you start it to turn that off.`);
  }
  throw new OfficeError("Say what to connect: npm run connect -- claude, jarvis or deepseek.");
}

async function doctor() {
  let fine = true;
  const check = (ok: boolean, good: string, bad: string) => { print(`${ok ? "ok   " : "FIX  "}${ok ? good : bad}`); fine &&= ok; };
  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
  check(major > 22 || (major === 22 && minor >= 18), `Node ${process.versions.node}`, `Node ${process.versions.node} is too old. Install Node 22.18 or newer.`);
  for (const side of ["bills", "quotes"] as const) {
    const version = versionOf(side);
    check(version === AGENTS[side].commit, `${AGENTS[side].name} is here, at the tested version`, version ? `${AGENTS[side].name} is at another version than the one tested. Run npm run setup.` : `${AGENTS[side].name} is missing. Run npm run setup.`);
  }
  try {
    const office = await openOffice(folder);
    check(Boolean(office.bills), `Supplier bills open: ${office.bills?.bills().length} read`, office.problems.find((p) => p.startsWith("Supplier")) ?? "");
    check(Boolean(office.quotes), `Customer quotes open: ${office.quotes?.items().length} read`, office.problems.find((p) => p.startsWith("Customer")) ?? "");
    print(`     Reading new files from the assistant is ${office.settings.paid_reading ? "on. It uses your Claude account" : "off, so it can't cost you anything"}.`);
    office.close();
  } catch (error) { check(false, "", (error as Error).message); }
  const { text, failed } = await useTool("morning_brief", {}, folder);
  check(!failed, "The morning brief works", text);
  if (!fine) process.exitCode = 1;
}

async function main() {
  if (values.help || command === "help") return print(HELP);
  switch (command) {
    case "setup": {
      getAgents(print); await makeOffice(folder);
      return print(`Ready.\n\n1. Suppliers' bills go in   ${join(folder, "suppliers", "bills")}\n2. Customers' emails go in  ${join(folder, "customers", "requests")}\n3. Your business name and agreed prices go in ${join(folder, "suppliers", "settings.json")}\n4. Your price list goes in ${join(folder, "customers", "price-list.csv")}\n\nThen open this folder in Claude Code and say: read my new bills and requests.\nOr see it with made-up data first: npm run demo`);
    }
    case "demo": {
      getAgents(print); await makeDemo(folder);
      const { text } = await useTool("morning_brief", {}, folder);
      return print(`A sample office is ready.\n\n${text}\n\nTry next:\n  npm run office -- ask bill_details '{"bill": 11}' --demo\n  npm run review -- --demo`);
    }
    case "brief": { const { text, failed } = await useTool("morning_brief", {}, folder); if (failed) throw new OfficeError(text); return print(text); }
    case "ask": {
      let given: unknown = {};
      if (args[1]) try { given = JSON.parse(args[1]); } catch { throw new OfficeError(`Write the details as JSON, such as '{"bill": 8}'.`); }
      const { text, failed } = await useTool(args[0] ?? "", given as Record<string, unknown>, folder);
      if (failed) process.exitCode = 1;
      return print(text);
    }
    case "review": {
      const pages = [agent("bills", ["review"]), agent("quotes", ["review"])];
      const stop = () => pages.forEach((p) => p.kill());
      process.on("SIGINT", stop); process.on("SIGTERM", stop);
      return;
    }
    case "bills": case "quotes": agent(command, theirs).on("close", (code) => { process.exitCode = code ?? 1; }); return;
    case "connect": return connect(args[0]);
    case "doctor": return doctor();
    default: throw new OfficeError(`Unknown command "${command}". Run npm run office to see them all.`);
  }
}

main().catch((error: unknown) => { process.stderr.write(`${(error as Error).message}\n`); process.exitCode = 1; });
