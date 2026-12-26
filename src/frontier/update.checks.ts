import assert from "node:assert/strict";
import test from "node:test";
import { deferredUpdate, verifyDeferred } from "./update";
test("S053 does not accept a stale prerelease, duplicate prompt, side effect or missing update", async () => {
  const a: any = {};
  await deferredUpdate(a);
  for (const delta of [
    { initial: "0.58.0-beta.1" },
    { prompts: [...a.prompts, a.prompts[0]] },
    { updates: ["__update__"] },
    { available: [] },
    { commands: [] },
    { execs: [] },
    { active: 1 },
  ])
    assert.throws(() => verifyDeferred({ ...a, ...delta }));
});
