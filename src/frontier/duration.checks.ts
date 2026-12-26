import test from "node:test";
import assert from "node:assert/strict";
import { boundary, summary, type Outcome } from "./duration-judge";
const rate = Array.from({ length: 346 }, (_, i) => ({
  at: 2000 + i * 1000,
  sent: (i + 1) * 100,
}));
const data = {
  start: 2000,
  at: 314000,
  total: 34600,
  samples: rate.slice(0, 313),
  client: Array.from({ length: 53 }, (_, i) => ({
    at: 2000 + i * 6000,
    bytes: i * 600,
  })),
  observations: [
    { at: 298000, shown: true },
    { at: 302900, shown: true },
    { at: 312100, shown: true },
  ],
};
test("S039 needs a sustained server and client stream both sides of five minutes, not an SDK-07 result or a sleep", () => {
  boundary(data);
  for (const change of [
    { start: 26000 },
    { at: 302000 },
    { client: [] },
    { samples: rate.slice(0, 250) },
    { client: data.client.filter((x) => x.at < 223000 || x.at > 257000) },
    { samples: data.samples.filter((x) => x.at < 220000 || x.at > 233000) },
    { client: data.client.map((x) => ({ ...x, bytes: 2000 })) },
    { samples: data.samples.map((x) => ({ ...x, sent: 6000 })) },
    { observations: [data.observations[0]] },
  ])
    assert.throws(() => boundary({ ...data, ...change }));
  assert.throws(
    () =>
      boundary({
        ...data,
        observations: data.observations.map((x) => ({ ...x, shown: false })),
      }),
    assert.AssertionError,
  );
});
const passed: Outcome = {
  mode: "finish",
  terminal: "success",
  cancelReady: true,
  exit: 0,
  complete: true,
  installed: true,
  executable: true,
  mirrorComplete: true,
  processGone: true,
  cliBytes: 34600,
  total: 34600,
  distMatch: true,
  refreshed: true,
  busy: false,
  successCount: 1,
  nonzeroProof: true,
};
test("S039 finish requires real CLI, user notification and the exact package identity after a normal exit", () => {
  assert.deepEqual(summary(passed), []);
  for (const change of [
    { terminal: "none" as const },
    { exit: null },
    { exit: 1 },
    { cancelReady: false },
    { complete: false },
    { installed: false },
    { executable: false },
    { mirrorComplete: false },
    { processGone: false },
    { cliBytes: 100 },
    { distMatch: false },
    { refreshed: false },
    { busy: true },
    { successCount: 2 },
  ])
    assert.ok(summary({ ...passed, ...change }).length, JSON.stringify(change));
});
test("S039 cancellation requires the native action, process exit and stable partial transfer, no successful install", () => {
  const cancel: Outcome = {
    ...passed,
    mode: "cancel",
    terminal: "cancelled",
    exit: null,
    complete: false,
    installed: false,
    executable: false,
    mirrorComplete: false,
    cliBytes: 32000,
    distMatch: false,
    successCount: 0,
    clicked: true,
    interrupted: true,
    stopped: true,
  };
  assert.deepEqual(summary(cancel), []);
  for (const change of [
    { clicked: false },
    { nonzeroProof: false },
    { cancelReady: false },
    { interrupted: false },
    { stopped: false },
    { processGone: false },
    { cliBytes: 0 },
    { complete: true },
    { cliBytes: 34600 },
    { installed: true },
    { executable: true },
    { refreshed: false },
    { successCount: 1 },
    { mirrorComplete: true },
    { terminal: "failed" as const },
  ])
    assert.ok(summary({ ...cancel, ...change }).length, JSON.stringify(change));
});
