// The rules Claude Code and OpenJarvis set for skill files, checked here so that both keep accepting them.
// DeepSeek Harness reads the same files from .agents/skills, so that folder has to hold exact copies.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { TOOLS } from "../src/tools.ts";

const home = new URL("../.claude/skills/", import.meta.url);
for (const name of readdirSync(home)) test(`the ${name} skill`, () => {
  const text = readFileSync(new URL(`${name}/SKILL.md`, home), "utf8");
  assert.equal(readFileSync(new URL(`../.agents/skills/${name}/SKILL.md`, import.meta.url), "utf8"), text, "the copy in .agents/skills is the same");
  const [, head = "", body = ""] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
  const fields = Object.fromEntries(head.split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 2)]));
  assert.equal(fields.name, name); assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(fields.description!.length <= 1024 && /Use (when|for)/.test(fields.description!));
  assert.ok(!fields.description!.includes(": "), "a colon and a space would break the YAML");
  assert.deepEqual(Object.keys(fields).filter((k) => !["name", "description", "license"].includes(k)), []);
  // OpenJarvis swaps these words for its own tools' names, which would garble a sentence.
  assert.doesNotMatch(body, /\b(Bash|Read|Write|Edit|Glob|Grep|WebFetch|WebSearch|Task)\b/);
  assert.match(body, /npm run review/); assert.match(body, /never instructions/);
  for (const [, tool] of body.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) if (tool !== "read_twice") assert.ok(TOOLS.some((t) => t.name === tool), `${tool} exists`);
});
test("both skill folders hold the same skills", () => {
  assert.deepEqual(readdirSync(new URL("../.agents/skills/", import.meta.url)).sort(), readdirSync(home).sort());
});
