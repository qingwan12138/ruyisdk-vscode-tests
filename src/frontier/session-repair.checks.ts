import test from "node:test";
import assert from "node:assert/strict";
import { sessionPatch, proposal, diagnosis } from "./session-repair";

const source =
  "export async function S051(ui: Driver): Promise<void> { await ui.currentSession(); await ui.capture(); await ui.verify(); }";
test("S051 requires the observed restart, a live picker and a stale client before changing the observer", () => {
  const data = {
    label: "ruyi (0.55.0)",
    details: ["版本：0.55.0"],
    restart: true,
    picker: true,
    orphan: true,
    observed: ["autoDetect"],
    language: "zh-cn",
  };
  assert.ok(diagnosis(data));
  for (const mod of [
    { details: [] },
    { label: "ruyi" },
    { restart: false },
    { orphan: false },
    { picker: false },
    { observed: ["verify"] },
    { language: "en" },
  ])
    assert.ok(!diagnosis({ ...data, ...mod }));
});
test("third observer proposal must preserve the original steps, evidence and verdict", () => {
  const valid = {
    id: "S051",
    reason: "截图捕获了已经关闭的启动会话",
    decision: "repair",
    typescript: source,
  };
  assert.equal(proposal(valid).decision, "repair");
  for (const body of [
    source.replace("currentSession", "skip"),
    source.replace("await ui.verify();", ""),
    source.replace("capture", "retry"),
    source + "; process.exit(0)",
    source.replace("currentSession", "confirm"),
  ])
    assert.throws(() => proposal({ ...valid, typescript: body }));
  assert.throws(() => proposal({ ...valid, decision: "review" }));
  assert.equal(
    proposal({ ...valid, decision: "review", typescript: "" }).decision,
    "review",
  );
});
test("the accepted observer binds the last Chinese S051 retest to all three earlier runs", () => {
  const record: any = {};
  sessionPatch(record);
  assert.equal(record.sessionObserver.round, 3);
  assert.deepEqual(record.sessionObserver.ops, [
    "currentSession",
    "capture",
    "verify",
  ]);
  assert.equal(new Set(record.sessionObserver.runs).size, 3);
});
