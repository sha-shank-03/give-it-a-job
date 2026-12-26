import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { makeDemo } from "../src/setup.ts";
import { TOOLS } from "../src/tools.ts";
import { temp } from "./helpers.ts";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

test("connect deepseek writes a file DeepSeek Harness can load, and the command in it works", async () => {
  // A space in the path, as in "My Documents".
  const folder = join(temp(), "my office");
  await makeDemo(folder);
  const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", cli, "connect", "deepseek", "--folder", folder], { encoding: "utf8" });
  assert.equal(done.status, 0, done.stderr);
  const path = join(folder, "deepseek-harness.yml");
  assert.ok(done.stdout.includes(`dsh web --patch "${path}"`), "the patch comes right after the profile's name");
  assert.match(done.stdout, /Read Only/); assert.match(done.stdout, /DSH_TELEMETRY_MODE=DISABLED/);

  const lines = readFileSync(path, "utf8").split("\n");
  const value = (key: string) => JSON.parse(lines.find((l) => l.trim().startsWith(`${key}: `))!.trim().slice(key.length + 2)) as unknown;
  assert.deepEqual(lines.slice(1, 7).map((l) => l.trim()), ["- insert:", "- id: give-it-a-job", "name: '@deepseek-ai/dsh-mcp-client'", "config:", "serverName: give-it-a-job", "transport: stdio"]);
  const command = value("command") as string, args = value("args") as string[];
  assert.equal(args.at(-1), folder);

  // Started the way DeepSeek Harness starts it: no shell, from another folder.
  const child = spawn(command, args, { cwd: temp(), stdio: ["pipe", "pipe", "ignore"] });
  const out: string[] = [];
  createInterface({ input: child.stdout }).on("line", (l) => out.push(l));
  child.stdin.end(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })}\n${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "morning_brief", arguments: {} } })}\n`);
  await new Promise((close) => child.on("close", close));
  const by = (id: number) => (out.map((l) => JSON.parse(l) as { id: number; result: Record<string, any> }).find((m) => m.id === id)!).result;
  assert.equal(by(1).tools.length, TOOLS.length);
  assert.match(by(2).content[0].text, /^10 things need you today/);
});
test("connect says which names it knows", () => {
  const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", cli, "connect", "nothing"], { encoding: "utf8" });
  assert.equal(done.status, 1); assert.match(done.stderr, /claude, jarvis or deepseek/);
});
