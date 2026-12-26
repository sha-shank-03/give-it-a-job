import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { makeDemo } from "../src/setup.ts";

const made: string[] = [];
after(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }); });
export const temp = () => { const folder = mkdtempSync(join(tmpdir(), "give-it-a-job-")); made.push(folder); return folder; };
/** Every sample bill and request of both agents. */
export async function fullOffice() { const folder = join(temp(), "office"); await makeDemo(folder, true); return folder; }
export async function smallOffice() { const folder = join(temp(), "office"); await makeDemo(folder); return folder; }
