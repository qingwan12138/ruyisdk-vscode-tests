import test from "node:test";
import assert from "node:assert/strict";
import {
  actionPlan,
  candidateSet,
  hits,
  isSafeText,
  type Candidate,
  type Scene,
  type Control,
  type Box,
} from "./lab-policy";

const mark: Box = [120, 345, 112, 66];
const c: Candidate = {
  id: "v07",
  sha256: "a".repeat(64),
  kind: "target",
  label: "Inspect",
  context: "Local card",
  box: mark,
  confidence: 0.98,
};
const item: Control = {
  role: "button",
  key: "local",
  action: "read",
  label: "Inspect",
  context: "Local card",
  visible: true,
  enabled: true,
  clear: true,
  box: mark,
};
const scene: Scene = {
  controls: [item],
  window: true,
  frame: true,
  focus: true,
  redacted: true,
};
const decide = (o: Partial<Control>, p: Partial<Candidate> = {}) =>
  actionPlan({ ...c, ...p }, { ...scene, controls: [{ ...item, ...o }] });
test("visual candidates cannot bypass context, visibility, user actions, window or confidence", () => {
  assert.equal(decide({}).reason, "mapped");
  for (const diff of [
    { visible: false },
    { enabled: false },
    { clear: false },
    { context: "Other" },
    { action: "danger" as const },
    { label: "Other" },
  ])
    assert.equal(decide(diff).allowed, false);
  for (const diff of [
    { frame: false },
    { window: false },
    { focus: false },
    { redacted: false },
    { controls: [item, { ...item, key: "right" }] },
  ])
    assert.equal(actionPlan(c, { ...scene, ...diff }).allowed, false);
  for (const diff of [
    { confidence: 0.89 },
    { kind: "unknown" as const },
    { box: null },
    { box: [600, 100, 100, 80] as Box },
  ])
    assert.equal(decide({}, diff).allowed, false);
});
test("layout changes require remapping the same unique semantic control", () => {
  const moved = { ...item, box: [640, 330, 130, 55] as Box };
  assert.equal(actionPlan(c, { ...scene, controls: [moved] }).allowed, false);
  const plan = actionPlan(c, { ...scene, controls: [moved] }, item);
  assert.equal(plan.reason, "remapped");
  assert.deepEqual(plan.control?.box, moved.box);
  assert.ok(
    !actionPlan(
      c,
      { ...scene, controls: [{ ...moved, key: "elsewhere" }] },
      item,
    ).allowed,
  );
});
test("unmapped graphic exploration is confined to one read-only target and a higher threshold", () => {
  const data = { role: "surface" as const, action: "read" as const };
  assert.equal(decide(data, { id: "v09", confidence: 0.96 }).reason, "probe");
  assert.ok(!decide(data, { id: "v09", confidence: 0.95 }).allowed);
  assert.ok(!decide(data, { id: "v10" }).allowed);
  assert.ok(!decide(data, { id: "v09", box: [50, 50, 90, 90] }).allowed);
  assert.ok(!decide({ ...data, action: "danger" }, { id: "v09" }).allowed);
});
test("input binds every candidate to its redacted image; malformed coordinates and instructions stop", () => {
  const candidates = Array.from({ length: 10 }, (_, i) => ({
    ...c,
    id: "v" + String(i + 1).padStart(2, "0"),
  }));
  const keys = new Map(candidates.map((v) => [v.id, v.sha256]));
  const input = { schema: 1, candidates };
  assert.equal(candidateSet(input, keys).length, 10);
  for (const bad of [
    { id: "v02" },
    { sha256: "b".repeat(64) },
    { id: "../../" },
    { box: [2, 3, 4, 0] },
    { box: [900, 1, 200, 1] },
    { kind: "click" },
    { confidence: 1.001 },
    { extra: 9 },
    { context: "<script>" },
  ])
    assert.throws(() =>
      candidateSet(
        {
          ...input,
          candidates: [{ ...candidates[0], ...bad }, ...candidates.slice(1)],
        },
        keys,
      ),
    );
  assert.ok(isSafeText("Workspace preview"));
  for (const text of [
    "token=SYNTHETIC",
    "private@invalid.test",
    "/home/fake/path",
    "password: PLACEHOLDER",
    "C:\\Users\\sample\\dir",
  ])
    assert.ok(!isSafeText(text));
});
test("accepted marks must identify a region, not a broad or nearly empty area", () => {
  assert.ok(hits([100, 200, 80, 60], [96, 196, 89, 68]));
  assert.ok(!hits([100, 200, 80, 60], [0, 0, 1000, 1000]));
  assert.ok(!hits([100, 200, 80, 60], [125, 226, 3, 3]));
  assert.ok(!hits([100, 200, 80, 60], null));
});
