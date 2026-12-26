import assert from "node:assert/strict";
import { test } from "node:test";
import { Blocked } from "../results";
import {
  installRecords,
  installsExited,
  requireInstallEvidence,
} from "./install";
import { judge, selectedPackage } from "./judge";

// Synthetic traces only. No persisted observation or real UI run is modified.
function sample(codes: number[], live = true, old = false) {
  const pkg = selectedPackage(true, live),
    version = "11.0.0-ruyi.20260421";
  const args = [
    ...(old ? [] : ["--porcelain"]),
    "install",
    pkg.category + "/" + pkg.name + "(==" + version + ")",
  ];
  const mark = (event: string, pid: number, at: number) => ({
    event,
    pid,
    at,
    args,
    parent: "/editor/code",
    binary: "/bin/ruyi",
  });
  const gate = {
    ...mark(live ? "active" : "held", 10, 2),
    n: 1,
    child: 11,
    program: "/bin/ruyi",
    state: live ? "running" : "stopped",
  };
  const firstExit = { ...mark("exit", 10, 9), code: codes[0] };
  const released = live ? firstExit : { ...gate, event: "released", at: 6 };
  const repeat = codes.length === 2;
  const trace: Parameters<typeof installRecords>[1] = [
    { ...mark("requested", 10, 1), n: 1 },
    gate,
    ...(repeat
      ? [
          { ...mark("requested", 20, 4), n: 2 },
          { ...mark("concurrent-exec", 20, 4.5), child: 21, n: 2 },
        ]
      : []),
    ...(live ? [] : [released]),
    ...(repeat ? [{ ...mark("exit", 20, 7), code: codes[1] }] : []),
    firstExit,
  ];
  const installed = codes.includes(0);
  const a = {
    gate,
    trace,
    released,
    package: { ...pkg, shared: true },
    version,
    notices: codes.map(() => "Install " + pkg.name + " " + version + "?"),
    repeatAvailable: repeat,
    during: { enabled: repeat },
    secondConfirmAt: repeat ? 3 : undefined,
    unpaused: live,
    firstProcess: {
      at: 5,
      parent: gate.pid,
      child: gate.child,
      state: live ? "S" : "T",
      program: gate.binary,
    },
    firstAlive: live,
    firstStillHeld: !live,
    aliveAt: 5,
    busy: !repeat,
    finalBusy: false,
    finish: installed,
    afterInstall: { installed, downloaded: installed },
    afterRefresh: { installed },
    afterRefreshCli: { installed, downloaded: installed },
  };
  return {
    a,
    collect: (stderr: (n: number) => string = () => "download") => ({
      ...a,
      ...installRecords(a, trace, old, stderr),
    }),
  };
}

test("S038 retains both child failures and the frozen assertions after a completed refresh", () => {
  const a = sample([1, 1]).collect((n) =>
    n === 1
      ? "FileNotFoundError: [Errno 2] No such file or directory: '/tmp/.cache/ruyi/distfiles/qemu'"
      : "wrong sha256 checksum; deleting\nall source URLs have failed",
  );
  assert.equal(a.installEvidence.overlap, "confirmed");
  assert.equal(a.installEvidence.outcome, "all-failed");
  assert.deepEqual(
    a.installEvidence.attempts.map((r) => r.signals),
    [["missing-cache"], ["checksum"]],
  );
  requireInstallEvidence(a);
  assert.deepEqual(judge("S038", a), [
    "版本行没有安装中状态",
    "同版本重复进入真实安装进程",
    "CLI 与可见安装状态未同时确认",
  ]);
});

test("S038 keeps exit order and per-request stderr independent, even after a successful install", () => {
  const a = sample([1, 0], false).collect((n) =>
    n === 1 ? "OSError: [Errno 39] Directory not empty: '/dir'" : "done",
  );
  assert.deepEqual(a.exitCodes, [0, 1]);
  assert.equal(a.installEvidence.outcome, "mixed");
  assert.deepEqual(a.installEvidence.attempts, [
    { n: 1, pid: 10, child: 11, code: 1, signals: ["directory-not-empty"] },
    { n: 2, pid: 20, child: 21, code: 0, signals: [] },
  ]);
  requireInstallEvidence(a);
  assert.ok(judge("S038", a).includes("同版本重复进入真实安装进程"));
});

test("S038 distinguishes environmental hints, unknown failures, and actual duplicate starts", () => {
  for (const log of [
    "Could not resolve host",
    "No space left on device",
    "Permission denied",
  ]) {
    const single = sample([1]).collect(() => log);
    assert.throws(() => requireInstallEvidence(single), /网络或环境/);
    const pair = sample([1, 1]).collect(() => log);
    requireInstallEvidence(pair);
    assert.ok(judge("S038", pair).includes("同版本重复进入真实安装进程"));
  }
  assert.throws(
    () => requireInstallEvidence(sample([1]).collect()),
    /原因未明/,
  );
  for (const live of [false, true]) {
    const control = sample([0], live, true).collect(
      () => "curl: (28) timeout\nfallback succeeded",
    );
    requireInstallEvidence(control);
    assert.equal(control.installEvidence.overlap, "single");
    assert.deepEqual(judge("S038", control), []);
  }
});

test("S038 never refreshes based on counts alone or accepts an unproven overlap", () => {
  for (const mutate of [
    (a: ReturnType<typeof sample>["a"]) => a.trace.pop(),
    (a: ReturnType<typeof sample>["a"]) => (a.trace[4].pid = 10),
    (a: ReturnType<typeof sample>["a"]) => (a.trace[4].code = undefined),
    (a: ReturnType<typeof sample>["a"]) => (a.trace[3].pid = 333),
  ]) {
    const { a, collect } = sample([1, 0]);
    mutate(a);
    assert.equal(installsExited(a.trace), false);
    assert.equal(collect().installEvidence.outcome, "unknown");
  }
  const invalid: ((a: ReturnType<typeof sample>["a"]) => unknown)[] = [
    (a) => (a.firstAlive = false),
    (a) => (a.firstProcess.parent = 123),
    (a) => (a.firstProcess.child = 222),
    (a) => (a.firstProcess.program = "/another/executable"),
    (a) => (a.firstProcess.state = "Z"),
    (a) => (a.aliveAt = 4.4),
    (a) => (a.secondConfirmAt = 4.6),
    (a) => a.notices.pop(),
    (a) => (a.repeatAvailable = false),
    (a) => (a.during.enabled = false),
    (a) => (a.trace[3].child = 11),
    (a) => (a.trace[3].binary = "/other/ruyi"),
    (a) => (a.trace[2].args = ["install", "other/qemu"]),
    (a) => (a.trace[3].at = 7.1),
  ];
  for (const mutate of invalid) {
    const { a, collect } = sample([1, 0]);
    mutate(a);
    const result = collect();
    assert.equal(result.installEvidence.overlap, "unknown");
    assert.throws(() => requireInstallEvidence(result), Blocked);
  }
});

test("S038 cannot accept missing or inconsistent terminal evidence", () => {
  const a = sample([0]).collect();
  for (const change of [
    { firstProcess: undefined },
    { afterRefresh: undefined },
    { afterRefreshCli: undefined },
    { afterRefreshCli: { installed: false, downloaded: false } },
    { afterInstall: undefined },
  ])
    assert.throws(() => requireInstallEvidence({ ...a, ...change }), Blocked);
  assert.throws(
    () => requireInstallEvidence(sample([0]).collect(() => "")),
    Blocked,
  );
  a.installEvidence.errors.push({ stage: "refresh", message: "timeout" });
  assert.throws(() => requireInstallEvidence(a), Blocked);
});
