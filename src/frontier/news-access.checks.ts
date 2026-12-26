import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import {
  accessSummary,
  newsCommands,
  verifyAccess,
  watchSlots,
  type AccessEvent,
  type AccessRecord,
} from "./news-access-judge";

const pins = watchSlots.map((slot, i) => ({
  slot,
  dev: "314",
  ino: String(i + 10),
}));
const cli = (time: number, args: string[]) => ({
  started: time,
  elapsed: 0.13,
  binary: "/tmp/private-test/bin/ruyi",
  parent: "/tmp/private-test/code",
  outage: false,
  args,
  exit: 0,
});
const raw = [
  cli(1.1, ["--porcelain", "news", "list"]),
  cli(1.4, ["news", "read", "1"]),
  cli(1.5, ["--porcelain", "news", "list"]),
];
function proof(cache: "A" | "B" = "A"): AccessRecord {
  const events: AccessEvent[] = [
    { seq: 0, at: 1000, kind: "ready", pins },
    { seq: 1, at: 1230, kind: "access", slot: cache + ".en_US", via: "file" },
    {
      seq: 2,
      at: 1630,
      kind: "access",
      slot: cache + ".other",
      via: "directory",
    },
    { seq: 3, at: 1720, kind: "translation" },
    { seq: 4, at: 1800, kind: "access", slot: cache + ".zh_CN", via: "file" },
    { seq: 5, at: 2100, kind: "stop", pins },
  ];
  return {
    active: cache,
    ord: 1,
    pins,
    events,
    exit: 0,
    signal: null,
    clean: true,
    commands: newsCommands(raw, raw[0].binary, 1000, 2100),
    englishAt: 1650,
    chineseAt: 2050,
  };
}
test("S020 two distinct windows require marker-bound reads in both locales, with a separate CLI-free interval", () => {
  for (const side of ["A", "B"] as const) {
    const p = proof(side);
    const summary = accessSummary(p.events, side);
    assert.equal(summary.otherReads, 0);
    assert.equal(summary.translationReads, 1);
    verifyAccess(p);
    assert.doesNotMatch(JSON.stringify(p.commands), /private-test/);
  }
});
test("S020 a stale article read fails independently; opens, logs and missing events cannot replace reads", () => {
  const p = proof();
  for (const slot of ["B.other", "B.en_US", "B.zh_CN"]) {
    const q = structuredClone(p);
    q.events[2].slot = slot;
    assert.throws(() => verifyAccess(q), assert.AssertionError);
  }
  for (const i of [1, 4]) {
    const q = structuredClone(p);
    q.events[i].kind = "open";
    assert.throws(() => verifyAccess(q), Blocked);
    q.events[i].kind = "access";
    q.events[i].via = "directory";
    assert.throws(() => verifyAccess(q), Blocked);
  }
});
test("S020 observer loss, queue overflow, reordering, stale inodes and replacements invalidate proof", () => {
  const p = proof();
  for (const override of [
    { exit: 1 },
    { signal: "SIGTERM" },
    { clean: false },
    { englishAt: 1770 },
    { chineseAt: 1611 },
    { events: p.events.slice(0, -1) },
    { events: p.events.slice(1) },
  ]) {
    assert.throws(() => verifyAccess({ ...p, ...override }), Blocked);
  }
  for (const reason of ["overflow", "replaced", "watch-lost"]) {
    const q = proof();
    q.events[2] = { ...q.events[2], kind: "error", reason };
    assert.throws(() => verifyAccess(q), Blocked);
  }
  const c = proof();
  c.events[4].at = 1200;
  assert.throws(() => verifyAccess(c), Blocked);
  for (const i of [0, 5]) {
    const q = proof();
    q.events[i].pins = pins.map((r, i) =>
      i === 4 ? { ...r, ino: "4096" } : r,
    );
    assert.throws(() => verifyAccess(q), Blocked);
  }
  const dup = proof();
  dup.pins = pins.map((r, i) => (i === 5 ? { ...r, ino: pins[1].ino } : r));
  assert.throws(() => verifyAccess(dup), Blocked);
});
test("S020 CLI overlap, wrong command lineage, missing completed list or read cannot establish isolation", () => {
  const p = proof();
  for (const rows of [
    raw.slice(0, 1),
    raw.slice(1),
    [...raw, cli(1.68, ["--porcelain", "news", "list"])],
    [...raw, cli(2.02, ["--porcelain", "list"])],
    raw.map((r) => ({ ...r, parent: "/tmp/test" })),
    raw.map((r) => ({ ...r, outage: true })),
    raw.map((r) => ({ ...r, binary: "other" })),
  ])
    assert.throws(
      () =>
        verifyAccess({
          ...p,
          commands: newsCommands(rows, raw[0].binary, 1000, 2100),
        }),
      Blocked,
    );
});
