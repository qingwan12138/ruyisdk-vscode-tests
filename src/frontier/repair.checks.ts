import { test } from "node:test";
import assert from "node:assert/strict";
import { extractFix, authorize, recovery, history, repairs } from "./repair";
test("repairs can only alter the approved observations for a matching symptom", () => {
  const code =
    "export async function S051(ui: Driver): Promise<void> {\nawait ui.readVisibleLines();\nawait ui.capture();\nawait ui.verify();\n}";
  const r = extractFix("S051", code);
  assert.deepEqual(r, ["readVisibleLines"]);
  for (const edit of [
    code.replace("readVisibleLines", "ignoreDetail"),
    code.replace("S051", "S007"),
    code.replace("verify", "pass"),
    code.replace("ui.capture();", "ui.capture(); await ui.shell();"),
    code + "x",
    code.replace("verify();", "verify(); if(true){}"),
  ])
    assert.throws(() => extractFix("S051", edit));
  assert.throws(() => authorize("S051", r, ["locale"]));
  assert.throws(() =>
    authorize("S051", ["readVisibleLines", "readVisibleLines"], ["detail"]),
  );
  assert.throws(() =>
    authorize("S051", ["readVisibleLines"], ["detail", "locale"]),
  );
  assert.throws(() => authorize("S051", ["traceExec"], ["detail"]));
  assert.deepEqual(authorize("S051", r, ["detail"]), r);
});
test("frozen repair receipts point to the unchanged catalog and cannot authorize other methods", () => {
  const items = repairs();
  assert.deepEqual(
    items.map((x) => x.ops),
    [
      ["readLabelName"],
      ["readLabelName"],
      ["openByProduct", "readVisibleLines"],
      ["traceExec"],
    ],
  );
  assert.ok(
    items.every((x) =>
      x.observations.every((o) => o.initial !== "passed" && o.round === 1),
    ),
  );
});
test("first observation cannot be overwritten or repaired past the limit", () => {
  assert.equal(recovery("environment", 0), "retry");
  assert.equal(recovery("environment", 1), "review");
  assert.equal(recovery("script", 2), "repair");
  assert.equal(recovery("script", 3), "review");
  for (const cause of ["unknown", "assertion", "failed", "unsupported"])
    assert.equal(recovery(cause, 0), "review");
  assert.throws(() => history(["51947571104", "51947571104"]));
  assert.throws(() =>
    history(["51947571104", "51947571105", "51947571106", "51947571107"]),
  );
  assert.throws(() => history([]));
});
