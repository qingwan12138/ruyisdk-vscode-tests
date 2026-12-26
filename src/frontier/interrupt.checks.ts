import assert from "node:assert/strict";
import { test } from "node:test";
import { readJson } from "../planner/input";
import { validateStop } from "./interrupt";
const ctx = {
  run: "51948421480",
  commit: "bc2ecba59255b842dfa7c9b883f3eebe6c057194",
};
const name = "S007-base-zh";
test("time limit counts only as an interrupted execution and cannot cover over a missing download", () => {
  const x = readJson("docs/p3-6/frontier/timeout.json") as any;
  const valid = validateStop(ctx, name, x);
  assert.equal(valid.limit, "32m0s");
  assert.equal(valid.job, 160614668590);
  for (const p of [
    { name: "X001" },
    { id: 0 },
    { head_sha: ctx.commit.replace("bc", "ca") },
    { run_id: 51949872083 },
    { conclusion: "success" },
    { completed_at: null },
    { steps: [] },
  ])
    assert.throws(() =>
      validateStop(ctx, name, { ...x, job: { ...x.job, ...p } }),
    );
  assert.throws(() =>
    validateStop(ctx, name, {
      ...x,
      artifacts: [...x.artifacts, "p3-front-" + name],
    }),
  );
  assert.throws(() => validateStop(ctx, name, { ...x, annotations: [] }));
  assert.throws(() => validateStop(ctx, "S007-en", x));
});
