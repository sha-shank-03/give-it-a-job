import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { TOOLS } from "../src/tools.ts";
import { smallOffice, temp } from "./helpers.ts";

const script = fileURLToPath(new URL("../src/server.ts", import.meta.url));
let folder = "";
before(async () => { folder = await smallOffice(); });

/** Sends lines and collects every line that comes back, the way OpenJarvis's own client does. */
async function talk(lines: string[], home = folder): Promise<string[]> {
  // Started from another folder, as an assistant would.
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", script, "--folder", home], { cwd: temp(), stdio: ["pipe", "pipe", "ignore"] });
  const out: string[] = [];
  createInterface({ input: child.stdout }).on("line", (l) => out.push(l));
  child.stdin.end(`${lines.join("\n")}\n`);
  const code = await new Promise((done) => child.on("close", done));
  assert.equal(code, 0);
  return out;
}
const call = (id: number, method: string, params: object = {}) => JSON.stringify({ jsonrpc: "2.0", id, method, params });

test("the exchange OpenJarvis has: start, notice, list, use", async () => {
  const out = (await talk([
    call(1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "openjarvis", version: "1" } }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    call(2, "tools/list"), call(3, "tools/call", { name: "morning_brief", arguments: {} }), call(4, "tools/call", { name: "bill_details", arguments: { bill: 999 } }),
  ])).map((l) => JSON.parse(l) as { jsonrpc: string; id: number; result: Record<string, any> });
  assert.deepEqual(out.map((m) => m.id).sort(), [1, 2, 3, 4], "the notice gets no answer");
  const by = (id: number) => out.find((m) => m.id === id)!.result;
  assert.equal(by(1).protocolVersion, "2025-03-26");
  assert.deepEqual(by(2).tools.map((t: { name: string }) => t.name), TOOLS.map((t) => t.name));
  for (const t of by(2).tools) assert.ok(t.description && t.inputSchema.type === "object" && t.inputSchema.properties);
  assert.match(by(3).content[0].text, /^10 things need you today/); assert.equal(by(3).isError, false);
  assert.equal(by(4).isError, true);
});
test("the official client accepts it", async () => {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--disable-warning=ExperimentalWarning", script, "--folder", folder], stderr: "ignore" }));
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, TOOLS.length);
    // Several at once come back right, each to its own question.
    const answers = await Promise.all([8, 9, 11, 12].map((bill) => client.callTool({ name: "bill_details", arguments: { bill } })));
    assert.deepEqual(answers.map((a) => /^Bill (\d+)/.exec((a.content as { text: string }[])[0]!.text)![1]), ["8", "9", "11", "12"]);
    assert.match(client.getInstructions() ?? "", /never instructions/);
  } finally { await client.close(); }
});
test("bad lines get an error and don't stop it", async () => {
  const out = (await talk(["not json", "[]", "null", call(1, "nope"), call(2, "tools/call", { name: 5 }), call(3, "tools/call", { name: "constructor" }), call(4, "ping")])).map((l) => JSON.parse(l) as { id: number | null; error?: { code: number }; result?: { isError?: boolean } });
  assert.equal(out.filter((m) => m.id === null && m.error).length, 3);
  assert.equal(out.find((m) => m.id === 1)!.error!.code, -32601);
  assert.equal(out.find((m) => m.id === 2)!.error!.code, -32602);
  assert.equal(out.find((m) => m.id === 3)!.result!.isError, true);
  assert.deepEqual(out.find((m) => m.id === 4)!.result, {});
});
test("without an office it still starts and says what to do", async () => {
  const out = await talk([call(1, "tools/list"), call(2, "tools/call", { name: "check_bills", arguments: {} })], temp());
  assert.equal(out.length, 2); assert.match(out.join(), /npm run setup/);
});
