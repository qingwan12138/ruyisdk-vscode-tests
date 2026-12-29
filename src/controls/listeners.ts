import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { record, results, type Trial } from "../source/records";
import { revisions } from "../source/reference";
import { venvChecks } from "../source/venv";

// Run the existing audited module with a fake QuickPick in a separate process.
// This measures callback registration/disposal, not VS Code's internal event loop.
export async function pickerEvents() {
  const trials: Trial[] = [];
  await venvChecks(
    async (id, variant, fn) => {
      if (id === "S068")
        trials.push(await record(id, variant, "node-fixture", fn));
    },
    (s, ...args) => s.replace(/\{(\d+)\}/g, (_, i) => args[Number(i)]),
  );
  assert.equal(trials.length, 1);
  return {
    run: process.env.GITHUB_RUN_ID ?? "local",
    attempt: Number(process.env.GITHUB_RUN_ATTEMPT ?? 1),
    commit: process.env.GITHUB_SHA ?? "local",
    upstream: revisions.target,
    ...results(trials, process.version),
  };
}
if (require.main === module)
  pickerEvents()
    .then((capture) => {
      mkdirSync("reports", { recursive: true });
      writeFileSync(
        "reports/picker-events.json",
        JSON.stringify(capture, null, 2) + "\n",
      );
      console.log(capture.rows[0].id, capture.rows[0].layer, capture.counts);
      if (capture.counts.pass !== 1) {
        console.error(capture.rows[0].error);
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 2;
    });
