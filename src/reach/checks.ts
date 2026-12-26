import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, focus, contract, subject } from "./contract";
const code = (id: subject, actions: string[]) =>
  "export async function " +
  id +
  "(ui: Driver): Promise<void> {\n" +
  actions.map((a) => "  await ui." + a + "();").join("\n") +
  "\n}";
test("approved steps cannot be removed, reordered, extended to arbitrary code or weakened", () => {
  for (const id of ["S035", "S038", "S061"] as const) {
    const actions = contract[id].actions.slice();
    actions.splice(2, 0, "capture");
    const ok = code(id, actions);
    assert.deepEqual(decode(id, ok), actions);
    for (const evil of [
      ok + " process.exit(0);",
      ok.replace("capture", "constructor"),
      ok.replace("capture", "then"),
      code(id, actions.slice(1)),
      code(id, actions.slice().reverse()),
      ok.replace("await ", ""),
      code(id, [...actions, "capture"]),
      ok.replace("ui.", "globalThis."),
    ])
      assert.throws(() => decode(id, evil));
  }
});
test("only the three isolated real probes and the older S038 control can be dispatched", () => {
  for (const id of ["S035", "S038", "S061"] as const) {
    const o = {
      case: "P3-VERIFY-" + id,
      backend: "real",
      version: "0.1.9-beta.1",
      "ruyi-version": id === "S061" ? "0.54.0" : "0.55.0",
    };
    assert.equal(focus("ui", o, false)?.id, o.case);
    assert.throws(() => focus("ui", { ...o, module: "sdk" }, false));
    assert.throws(() => focus("ui", { ...o, backend: "fixture" }, false));
    assert.throws(() => focus("ui", { ...o, case: "P3-VERIFY-S099" }, false));
    assert.throws(() => focus("ui", o, true));
    assert.throws(() => focus("host", o, false));
    if (id !== "S038")
      assert.throws(() => focus("ui", { ...o, version: "0.1.8" }, false));
    else
      assert.equal(focus("ui", { ...o, version: "0.1.8" }, false)?.id, o.case);
  }
  assert.equal(
    focus("ui", { case: "PKG-271", backend: "real" }, false),
    undefined,
  );
});

import { judge, executions } from "./judge";
import { Blocked } from "../results";
test("S035 cannot use a missing audit or a successful retry to excuse a post-cancel launch", () => {
  const ok = {
    before: { downloaded: false, installed: false },
    afterCancel: { downloaded: false, installed: false },
    gate: { at: 10 },
    cancelAt: 11,
    released: { at: 12 },
    stopped: true,
    retry: true,
    retryLaunch: 1,
    lateLaunch: 0,
  };
  assert.deepEqual(judge("S035", ok), []);
  assert.throws(() => judge("S035", { ...ok, released: { at: 10 } }), Blocked);
  assert.throws(() => judge("S035", { ...ok, retryLaunch: 0 }), Blocked);
  for (const bad of [
    { lateLaunch: 1 },
    { stopped: false },
    { afterCancel: { downloaded: true, installed: false } },
    { retry: false },
  ])
    assert.ok(judge("S035", { ...ok, ...bad }).length);
  const trace =
    '10 300.123456 execve("/tmp/trace/ruyi", ["/tmp/trace/ruyi", "--porcelain", "install", "wlink(==0.2.0)"], 0xaf /* 40 vars */) = 0\n11 301.123456 execve("/tmp/bin/ruyi", ["ruyi", "install", "wlink(==0.2.0)"], 0x1) = 0\n';
  assert.deepEqual(executions(trace, "/tmp/trace/ruyi", "0.2.0"), [300.123456]);
  assert.deepEqual(executions(trace, "/tmp/trace/ruyi", "0.1.0"), []);
});
test("S038 singles out double starts and stale UI even if the final CLI result is installed", () => {
  const ok = {
    gate: { at: 3 },
    released: { at: 5 },
    concurrentAt: [],
    starts: 1,
    finish: true,
    finalBusy: false,
    busy: true,
  };
  assert.deepEqual(judge("S038", ok), []);
  assert.throws(() => judge("S038", { ...ok, gate: null }), Blocked);
  for (const change of [
    { busy: false },
    { starts: 2, concurrentAt: [4] },
    { finish: false },
    { finalBusy: true },
  ])
    assert.ok(judge("S038", { ...ok, ...change }).length);
});
test("S061 needs two distinct installed snapshots, a prior update, ordered releases and independent recovery", () => {
  const old = { old: true, new: false, offer: true },
    now = { old: true, new: true, offer: false };
  const ok = {
    initial: old,
    gate: { at: 2 },
    secondAt: 3,
    released: { at: 4 },
    newer: now,
    late: { ...old, offer: false },
    final: now,
  };
  assert.deepEqual(judge("S061", ok), []);
  assert.throws(() => judge("S061", { ...ok, initial: now }), Blocked);
  assert.throws(() => judge("S061", { ...ok, released: { at: 2.2 } }), Blocked);
  assert.throws(() => judge("S061", { ...ok, newer: old }), Blocked);
  assert.ok(judge("S061", { ...ok, late: old }).length);
  assert.ok(judge("S061", { ...ok, final: { ...now, offer: true } }).length);
});

import { selectVersion } from "./judge";
test("use the CLI latest marker on actual Ruyi versions, require a unique available release in the preflight set", () => {
  const semver = "0.1.2-ruyi.20260501";
  const good = {
    semver,
    remarks: ["latest"],
    download_size_host_bytes: 883939,
    is_installed: false,
    is_downloaded: false,
  };
  const pkg = {
    name: "wlink",
    category: "board-util",
    vers: [
      good,
      { ...good, semver: "0.1.1-ruyi.20250524+git.217f0e51", remarks: [] },
    ],
  };
  assert.equal(selectVersion([pkg], [semver]), semver);
  for (const bad of [
    [],
    [{ ...pkg, vers: [good, good] }],
    [
      {
        ...pkg,
        vers: [{ ...good, remarks: ["latest", "no-binary-for-current-host"] }],
      },
    ],
    [{ ...pkg, vers: [{ ...good, semver: "0.1.2-s'\n" }] }],
  ])
    assert.throws(() => selectVersion(bad, [semver]));
  assert.throws(() => selectVersion([pkg], ["0.1.2"]));
});

import { readChoices } from "./judge";
test("S061 only consumes individual visible labels even if neighboring descriptions are joined", () => {
  const joined =
    "Update Ruyi to 0.55.0A newer version of Ruyi is available\nruyi (0.54.0)/x\nVersion: 0.54.0";
  const labels = ["Update Ruyi to 0.55.0", "ruyi (0.54.0)"];
  assert.equal(readChoices(joined, labels).offer, true);
  assert.throws(() => readChoices(joined, labels.slice(1)));
  assert.throws(() =>
    readChoices(joined.replace("0.55.0", "0.55.01"), [
      "Update Ruyi to 0.55.01",
      labels[1],
    ]),
  );
  assert.throws(() => readChoices(joined, []));
  assert.equal(
    readChoices("ruyi (0.54.0)\nruyi (0.55.0)", [
      "ruyi (0.54.0)",
      "ruyi (0.55.0)",
    ]).offer,
    false,
  );
});
test("S038 old/new comparison uses the same preflighted emulator and cannot substitute another package", () => {
  const s = "11.0.0-ruyi.20260421";
  const q = {
    name: "qemu-user-riscv-upstream",
    category: "emulator",
    vers: [
      {
        semver: s,
        remarks: ["latest"],
        download_size_host_bytes: 15311832,
        is_installed: false,
        is_downloaded: false,
      },
    ],
  };
  assert.equal(selectVersion([q], [s], true), s);
  assert.throws(() => selectVersion([q], [s]));
  assert.throws(() => selectVersion([q], ["11.0.0"], true));
  assert.throws(() => selectVersion([{ ...q, category: "other" }], [s], true));
});

test("S038 unpaused evidence requires an overlapping child, real exit and a live first process", () => {
  const live = {
    gate: { at: 1 },
    released: { at: 4, event: "exit" },
    unpaused: true,
    firstAlive: true,
    aliveAt: 3.5,
    starts: 2,
    concurrentAt: [3],
    busy: false,
    finish: true,
    finalBusy: false,
  };
  assert.equal(judge("S038", live).length, 2);
  for (const change of [
    { firstAlive: false },
    { aliveAt: 4.1 },
    { released: { at: 4, event: "released" } },
    { concurrentAt: [3.6] },
    { concurrentAt: [] },
  ])
    assert.throws(() => judge("S038", { ...live, ...change }), Blocked);
});
