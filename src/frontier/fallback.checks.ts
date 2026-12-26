import test from "node:test";
import assert from "node:assert/strict";
import { evaluateShell, diagnostic, type Observation } from "./fallback-judge";
const available = { exit: 0 };
const unavailable = { exit: null, error: "ENOENT" };
const missing: Observation = {
  stage: "none",
  bash: unavailable,
  sh: unavailable,
  command: "/usr/bin/printf",
  exist: true,
  log: "✗ Step 'probe' could not start: Error: spawn sh ENOENT",
  notice: "Build failed: could not start 'sh'. Is it installed and on PATH?",
  file: null,
  done: true,
};
const working: Observation = {
  stage: "restored",
  bash: available,
  sh: available,
  command: "/usr/bin/printf",
  exist: true,
  log: "=== Build succeeded ===",
  notice: "✓ Build succeeded (S024-shell)",
  file: "S024",
  done: true,
};
test("a fresh comparison must prove the specific missing shell, command and working control on both versions", () => {
  for (const shell of ["bash", "sh"] as const) {
    const fault = {
      ...missing,
      log: "Error: spawn " + shell + " ENOENT",
      notice:
        "Build failed: could not start '" +
        shell +
        "'. Is it installed and on PATH?",
    };
    assert.deepEqual(diagnostic([fault, working], shell), []);
    for (const notice of [
      "Build failed",
      "Build failed: could not start '/usr/bin/printf'",
      "Build failed: could not start '" +
        (shell === "sh" ? "bash" : "sh") +
        "'",
    ])
      assert.ok(diagnostic([{ ...fault, notice }, working], shell).length);
    assert.throws(() =>
      diagnostic([{ ...fault, log: "ENOENT" }, working], shell),
    );
    assert.throws(() =>
      diagnostic([{ ...fault, exist: false }, working], shell),
    );
    assert.throws(() => diagnostic([working, fault], shell));
    for (const invalid of [
      { done: false },
      { notice: "" },
      { file: null },
      { log: "" },
    ])
      assert.ok(diagnostic([fault, { ...working, ...invalid }], shell).length);
    assert.ok(diagnostic([{ ...fault, file: "S024" }, working], shell).length);
  }
});
const broken: Observation = { ...working, stage: "nonzero", bash: { exit: 1 } };
test("an unavailable shell must not be reported as the installed step executable", () => {
  assert.deepEqual(evaluateShell([broken, missing, working]), []);
  const wrong = evaluateShell([
    broken,
    {
      ...missing,
      notice:
        "Build failed: could not start '/usr/bin/printf'. Is it installed and on PATH?",
    },
    working,
  ]);
  assert.ok(wrong.some((m) => m.includes("sh")));
  assert.throws(() =>
    evaluateShell([broken, { ...missing, sh: available }, working]),
  );
  assert.throws(() =>
    evaluateShell([broken, { ...missing, exist: false }, working]),
  );
});
test("shell failure observations cannot overwrite the recovery checks", () => {
  for (const invalid of [
    { log: "" },
    { file: "S024x" },
    { notice: "Build failed" },
    { done: false },
  ])
    assert.ok(
      evaluateShell([broken, missing, { ...working, ...invalid }]).length,
    );
  assert.ok(
    evaluateShell([
      { ...broken, file: null, log: "exit code 1", notice: "failed" },
      missing,
      working,
    ]).length,
  );
  assert.throws(() => evaluateShell([missing, working]));
});
