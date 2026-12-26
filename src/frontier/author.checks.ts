import test from "node:test";
import assert from "node:assert/strict";
import { lower, signature } from "./author";
test("generated code can select supplementary observations, never weaken mandatory checks", () => {
  const seq = [
    "dismiss",
    "capture",
    "silentCheck",
    "manage",
    "chooseUpdate",
    "capture",
    "finish",
    "verify",
  ];
  const src = signature("S053", seq);
  assert.deepEqual(lower("S053", src), seq);
  for (const edit of [
    src.replace("await ui.finish();", ""),
    src.replace("verify", "skip"),
    src.replace("S053", "S051"),
    src + "process.exit(0)",
    src.replace("ui.manage()", "ui.manage('a')"),
    src.replace("ui.finish()", "ui.capture()"),
    src.replace("silentCheck", "chooseUpdate"),
    src.replace("silentCheck", "constructor"),
  ])
    assert.throws(() => lower("S053", edit));
});
test("model may change the order of independent palette contexts but not the command oracle", () => {
  const seq = ["empty", "repo", "capture", "venv", "pkg", "capture", "verify"];
  assert.deepEqual(lower("S007", signature("S007", seq)), seq);
  for (const ops of [
    seq.slice(1),
    seq.map((s) => (s === "repo" ? "pkg" : s)),
    seq.map((s) => (s === "venv" ? "verify" : s)),
  ])
    assert.throws(() => lower("S007", signature("S007", ops)));
});
