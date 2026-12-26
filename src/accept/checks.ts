import { test } from "node:test";
import assert from "node:assert/strict";
import { count, combine, sourceOutcome, verifySum } from "./data";

test("P3 acceptance refuses incomplete, duplicate or unrecognised counts", () => {
  const a = [
    { status: "passed" },
    { status: "failed" },
    { status: "environment" },
    { status: "blocked" },
  ];
  assert.deepEqual(count(a).passed, 1);
  assert.equal(count(a).total, 4);
  assert.throws(() => count([{ status: "okay" }]));
  const ledger = { first: count(a), platform: count([]), cross: count([]) };
  assert.equal(verifySum(ledger, 4).failed, 1);
  assert.throws(() => verifySum(ledger, 5));
  assert.throws(() =>
    verifySum({ ...ledger, first: { ...ledger.first, passed: 9 } }, 4),
  );
});
test("no proof is a gap, a locator drill cannot cure a failed independent business check", () => {
  assert.equal(combine([]), "gap");
  assert.equal(combine(["passed", "failed"]), "failed");
  assert.equal(combine(["passed", "insufficient"]), "insufficient");
  assert.equal(combine(["script", "passed"]), "insufficient");
  assert.equal(combine(["passed", "passed"]), "passed");
  assert.equal(sourceOutcome([{ status: "pass" }], 2), "insufficient");
  assert.equal(
    sourceOutcome([{ status: "pass" }, { status: "fail" }], 2),
    "failed",
  );
  assert.equal(
    sourceOutcome([{ status: "script" }, { status: "pass" }], 2),
    "insufficient",
  );
  assert.throws(() => sourceOutcome([{ status: "success" }], 1));
});
