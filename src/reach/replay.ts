import assert from "node:assert/strict";
import { join } from "node:path";
import fs from "node:fs";
import { load } from "../source/fixtures";
import { operationEdges, operations } from "../source/operations";
import { setupChecks, type ExtraTest } from "../source/setup";
import { record, results, type Trial } from "../source/records";
import { save } from "../planner/run";
import { revisions } from "../source/reference";
import { subjects } from "./contract";

export async function focused() {
  const selected = new Set<string>(subjects);
  const rows: Trial[] = [];
  const run: ExtraTest = async (id, name, fn) => {
    if (selected.has(id)) rows.push(await record(id, name, "node-fixture", fn));
  };
  const en = (s: string, ...args: string[]) =>
    s.replace(/\{(\d+)\}/g, (_, i) => args[+i]);
  await operations(run, load, en, false);
  await operationEdges(run, load, en, false);
  await setupChecks(run, en);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["S035", "S038", "S061", "S061"],
  );
  return {
    ...results(rows, "Node.js " + process.version),
    target: revisions.target,
  };
}
if (require.main === module)
  focused().then((data) => {
    const folder = join("reports", "p3-reach");
    fs.mkdirSync(folder, { recursive: true });
    save(join(folder, "controlled.json"), data);
    console.log(data.rows.map((r) => [r.id, r.variant, r.status]));
    if (data.rows.some((r) => r.status !== "pass")) process.exitCode = 1;
  });
