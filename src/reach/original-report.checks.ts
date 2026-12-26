import { test } from "node:test";
import assert from "node:assert/strict";
import { programs } from "./original-session";
import { validateOriginalRun } from "./original-report";

test("原例仅接受同一个版本、同一条用例和同一次远端运行的报告", () => {
  const t = programs()[0],
    ctx = { run: "51904586077", commit: "a".repeat(40), conclusion: "failure" };
  const c = {
    id: t.id,
    kind: "ui",
    backend: "real",
    steps: t.steps.join(" → "),
    expected: t.checks,
    status: "failed",
  };
  const r = {
    run: ctx.run,
    revision: ctx.commit,
    attempt: 1,
    trial: 1,
    mode: "ui",
    backend: "real",
    platform: "linux",
    arch: "x64",
    requested: {
      version: t.job.version,
      backend: "real",
      "ruyi-version": t.job.cli,
      case: t.id,
    },
    cases: [c],
    counts: { passed: 0, failed: 1 },
    exitCode: 1,
    original: t,
    exploration: t.job,
  };
  validateOriginalRun(t, r, ctx);
  for (const diff of [
    { revision: "b".repeat(40) },
    { trial: 2 },
    { attempt: 2 },
    { requested: { ...r.requested, backend: "fixture" } },
    { original: { ...t, hash: "f".repeat(64) } },
    { exploration: { ...t.job, cli: "0.55.0" } },
    { cases: [c, c] },
    { cases: [{ ...c, expected: "" }] },
    { counts: { failed: 1, passed: 1 } },
    { exitCode: 0 },
  ])
    assert.throws(() => validateOriginalRun(t, { ...r, ...diff }, ctx));
  assert.throws(() =>
    validateOriginalRun(t, r, { ...ctx, conclusion: "success" }),
  );
});
