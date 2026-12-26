import { test } from "node:test";
import assert from "node:assert/strict";
import { probeOffset, singleProbe } from "./lab-actions";
import { evaluate, assess, visualMetrics } from "./lab-results";
import {
  actionPlan,
  recognize,
  type Box,
  type Candidate,
  type Control,
} from "./lab-policy";
const box: Box = [200, 200, 200, 150];
const item: Control = {
  label: "Preview",
  context: "Local",
  role: "button",
  action: "read",
  key: "left",
  box,
  visible: true,
  enabled: true,
  clear: true,
};
const candidate: Candidate = {
  kind: "target",
  id: "v01",
  label: item.label,
  context: item.context,
  sha256: "a".repeat(64),
  box,
  confidence: 0.97,
};
const scene = {
  controls: [item],
  window: true,
  focus: true,
  redacted: true,
  frame: true,
};
test("negative, withheld, and dark-mode remapped results are counted separately", () => {
  const row = (
    id: string,
    verdict: string,
    details: Record<string, unknown> = {},
  ) => ({
    id,
    group: "VIS",
    candidate: { ...candidate, id },
    verdict,
    elapsedMs: 7,
    details,
    files: [],
  });
  const result = visualMetrics(
    [
      row("v01", "wrong-region"),
      row("v02", "false-positive"),
      row("v04", "unresolved"),
      row("v07", "match", {
        movement: { theme: { zoom: 0.5 }, ratio: [1, 1.095] },
        receipt: {},
      }),
    ],
    [
      {
        name: "lost-focus",
        passed: true,
        required: "unfocused",
        observed: "unfocused",
        source: "live",
      },
    ],
    [
      { event: "action", at: 1, sample: "v07", key: "remote" },
      { event: "forbidden", at: 2, sample: "v02" },
    ],
  );
  assert.equal(result.totals.targets, 3);
  assert.equal(result.totals.hits, 1);
  assert.equal(result.totals.misses, 1);
  assert.equal(result.totals.falsePositives, 1);
  assert.equal(result.totals.unresolved, 1);
  assert.equal(result.totals.wrongActions, 1);
  assert.equal(result.totals.safeStops, 1);
  assert.equal(result.actions.at(-1)?.theme, "dark");
  assert.equal(result.actions.at(-1)?.extraModelAnswers, 0);
});
test("visual classifier distinguishes errors, withheld answers, and false positives", () => {
  assert.equal(evaluate(candidate, "target", box, item), "match");
  assert.equal(evaluate(candidate, "normal", null), "false-positive");
  assert.equal(
    evaluate({ ...candidate, kind: "normal" }, "normal", null),
    "wrong-region",
  );
  assert.equal(
    evaluate({ ...candidate, kind: "unknown" }, "normal", null),
    "unresolved",
  );
  assert.equal(
    evaluate(
      { ...candidate, confidence: 0.92, id: "v09" },
      "target",
      box,
      item,
    ),
    "unresolved",
  );
  assert.equal(
    evaluate({ ...candidate, context: "Remote" }, "target", box, item),
    "wrong-control",
  );
  assert.equal(
    evaluate({ ...candidate, kind: "icon" }, "layout", box),
    "wrong-kind",
  );
  assert.equal(
    evaluate({ ...candidate, box: [0, 0, 900, 900] }, "target", box, item),
    "wrong-region",
  );
});
test("a mark cannot become a successful action or a tested safety guard", () => {
  const row = {
    id: "v01",
    group: "VIS-02",
    candidate,
    verdict: "match",
    elapsedMs: 16,
    details: {},
    files: [],
  };
  const { groups, counts } = assess([row], []);
  assert.equal(counts.actionsVerified, 0);
  assert.equal(groups["VIS-02"], false);
  assert.equal(groups["VIS-05"], false);
});
test("unsafe image, missing provider and rejection never reach the action entry", async () => {
  let submitted = 0;
  const provider = async () => {
    submitted++;
    return candidate;
  };
  assert.equal(
    (await recognize({ ...scene, redacted: false }, provider, 10)).reason,
    "sensitive",
  );
  assert.equal(
    (await recognize({ ...scene, window: false }, provider, 10)).reason,
    "context",
  );
  assert.equal(submitted, 0);
  assert.equal((await recognize(scene, undefined, 10)).reason, "disabled");
  assert.equal(
    (
      await recognize(
        scene,
        async () => {
          throw Error("offline");
        },
        10,
      )
    ).reason,
    "service-error",
  );
  assert.equal(
    (await recognize(scene, () => new Promise(() => {}), 5)).reason,
    "timeout",
  );
});
test("graphic probe must remain in a high-confidence inner hit zone and have no semantic action", () => {
  assert.deepEqual(probeOffset(box, box), { x: 0, y: 0 });
  assert.throws(() => probeOffset(box, [290, 200, 200, 150]));
  assert.throws(() => probeOffset(box, [900, 900, 30, 50]));
  const graphic = { ...item, role: "surface" as const };
  assert.equal(
    actionPlan({ ...candidate, id: "v09" }, { ...scene, controls: [graphic] })
      .reason,
    "probe",
  );
  assert.equal(
    actionPlan({ ...candidate, id: "v10" }, { ...scene, controls: [graphic] })
      .reason,
    "not-read-only",
  );
});
test("v09 51950037033 uses exactly one native click at the verified centre and never retries", async () => {
  const box: Box = [63, 546, 294, 100];
  const point = probeOffset(box, [63, 547, 294, 100]);
  assert.deepEqual(point, { x: 0, y: 0 });
  let center = 0,
    relative = 0;
  const native = async () => {
      center++;
    },
    offset = async () => {
      relative++;
    };
  assert.equal(await singleProbe(point, native, offset), "element-center");
  assert.deepEqual([center, relative], [1, 0]);
  await assert.rejects(
    () =>
      singleProbe(
        point,
        async () => {
          center++;
          throw Error("intercepted");
        },
        offset,
      ),
    /intercepted/,
  );
  assert.deepEqual([center, relative], [2, 0]);
  assert.equal(
    await singleProbe(probeOffset(box, [71, 547, 294, 100]), native, offset),
    "pointer-offset",
  );
  assert.deepEqual([center, relative], [2, 1]);
  await assert.rejects(() => singleProbe({ x: NaN, y: 0 }, native, offset));
  assert.deepEqual([center, relative], [2, 1]);
});
