import assert from "node:assert/strict";
import { test } from "node:test";
import { cacheConflict } from "./report";
import {
  cancellation,
  control,
  installation,
  interruption,
  processTrace,
  snapshots,
  timeline,
} from "./evidence";

function clock(ops: string[]) {
  return timeline(
    { actions: ops.map((op, i) => ({ op, at: (i + 1) * 10 })), screens: [] },
    ops,
  );
}
for (const checksumAttempt of [1, 2]) {
  test(
    "S038 binds checksum report to request " +
      checksumAttempt +
      " and keeps completion times in launch order",
    () => {
      const root = "/tmp/p0-probe";
      const file = {
        name: "fixture",
        size: 99,
        checksums: { sha256: "a".repeat(64) },
      };
      const path = root + "/home/.cache/ruyi/distfiles/" + file.name;
      const url = "https://example.invalid/fixture";
      const attempts = [1, 2];
      const source = {
        root,
        distfiles: [file],
        requests: attempts.map((n) => ({ n, pid: n + 10, at: n })),
        trace: attempts.map((n) => ({
          event: "exit",
          pid: n + 10,
          code: 1,
          at: n === checksumAttempt ? 6 : 9,
        })),
      };
      const missing =
        "FileNotFoundError: [Errno 2] No such file or directory: '" +
        path +
        "'";
      const checksum = JSON.stringify({
        ty: "log-v1",
        t: 5000000,
        msg:
          "file " +
          path +
          " is corrupt: wrong sha256 checksum: want " +
          file.checksums.sha256 +
          ", got " +
          "b".repeat(64) +
          "; deleting",
      });
      const logs = attempts.map((n) => {
        const req_id = "request-" + n;
        return [
          JSON.stringify({
            ty: "log-v1",
            t: n * 1000000 + 100,
            msg: "downloading " + url + " to " + path,
          }),
          JSON.stringify({
            ty: "downloadrequest-v1",
            req_id,
            url,
            dest_path: path,
          }),
          JSON.stringify({
            ty: "downloadprogress-v1",
            t: n === checksumAttempt ? 4000000 : 8000000,
            req_id,
            done: true,
            error: null,
            progress_bytes: file.size,
            total_bytes: file.size,
          }),
          n === checksumAttempt ? checksum : missing,
        ].join("\n");
      });
      assert.deepEqual(cacheConflict(logs[0], logs[1], source), {
        bytes: 99,
        firstDone: checksumAttempt === 1 ? 4000000 : 8000000,
        deleted: 5000000,
        secondDone: checksumAttempt === 2 ? 4000000 : 8000000,
        ...(checksumAttempt === 1 && { checksumAttempt: 1 }),
      });
      const i = checksumAttempt - 1;
      const corrupt = logs[i],
        absent = logs[1 - i];
      const check = (x: string, y: string, ctx = source) =>
        assert.equal(
          i === 0 ? cacheConflict(x, y, ctx) : cacheConflict(y, x, ctx),
          undefined,
        );
      // Matching the same file is insufficient when the two processes are reversed.
      check(absent, corrupt);
      check(corrupt, absent, {
        ...source,
        requests: [...source.requests].reverse(),
      });
      check(corrupt, absent, {
        ...source,
        trace: source.trace.map((e) =>
          e.pid === checksumAttempt + 10 ? { ...e, at: 4.5 } : e,
        ),
      });
      check(corrupt, absent, {
        ...source,
        trace: source.trace.map((e) => ({ ...e, code: 0 })),
      });
      for (const wrong of [
        corrupt + "\n" + missing,
        corrupt + "\n" + checksum,
        corrupt.replace("5000000", "8500000"),
        corrupt.replace("5000000", "3900000"),
        corrupt.replace(file.checksums.sha256, "f".repeat(64)),
        corrupt.replace("request-" + checksumAttempt, "different-request"),
        corrupt.replaceAll(
          "request-" + checksumAttempt,
          "request-" + (3 - checksumAttempt),
        ),
        corrupt.replace(
          '"dest_path":"' + path + '"',
          '"dest_path":"' + path + '.other"',
        ),
      ])
        check(wrong, absent);
      for (const wrong of [
        absent + "\n" + checksum,
        absent.replace(missing, ""),
        absent.replace(missing, missing + "-other"),
        missing + "\n" + absent.replace(missing, ""),
        absent.replace("8000000", "4900000"),
        absent.replace("https://", "http://"),
      ])
        check(corrupt, wrong);
    },
  );
}

const binary = "/tmp/p0-probe/bin/ruyi",
  parent = "/opt/code";
const config = { pid: 10, args: ["--version"], parent, binary };
const gate = { ...config, event: "held", n: 1, value: "Ruyi 0.55.0\n", at: 15 };
const released = { ...gate, event: "released", at: 32 };

test("capture belongs to the preceding action and cannot move past the next one", () => {
  const ops = ["install", "capture", "verify"];
  const check = (s: object) =>
    timeline(
      {
        actions: ops.map((op, i) => ({ op, at: i + 1 })),
        screens: [s],
      },
      ops,
    );
  check({ stage: "install", at: 3 });
  for (const bad of [
    { stage: "verify", at: 3 },
    { stage: "install", at: 1 },
    { stage: "install", at: 4 },
  ])
    assert.throws(() => check(bad));
});

test("S035 requires one successful held version and release on the same invocation", () => {
  const trace = [
    { ...gate, event: "version", code: 0, at: 14 },
    gate,
    released,
    { ...config, event: "exit", code: 0, at: 33 },
  ];
  const call = { ...config, started: 12, elapsed: 22, exit: 0 };
  const check = (t: any[], c: any[]) =>
    processTrace("S035", { gate, released }, t, c);
  check(trace, [call]);
  for (const bad of [
    trace.slice(1),
    trace.slice(0, -1),
    [...trace, released],
    [{ ...trace[0], code: 1 }, ...trace.slice(1)],
    [...trace.slice(0, -1), { ...trace[3], at: 31 }],
  ])
    assert.throws(() => check(bad, [call]));
  for (const bad of [
    [],
    [call, call],
    [{ ...call, elapsed: 5 }],
    [{ ...call, args: ["install"] }],
  ])
    assert.throws(() => check(trace, bad));
});

test("S035 cannot hide an early install, substitute another target, or relabel a late launch as a retry", () => {
  const path = "/tmp/p0-probe/trace/ruyi";
  const exec = (pid: number, at: number, args: string[], exe = path) =>
    pid +
    " " +
    at +
    '.000001 execve("' +
    exe +
    '", ' +
    JSON.stringify([exe, ...args]) +
    ", 0xab) = 0";
  const install = ["--porcelain", "install", "board-util/wlink(==1.0.0)"];
  const query = ["--porcelain", "list", "--name-contains", "wlink"];
  const system = [
    exec(10, 11, ["--version"]),
    exec(20, 34, install),
    exec(30, 42, query, binary),
    exec(40, 51, ["--version"]),
    exec(50, 55, install),
    exec(60, 65, query, binary),
  ];
  const a = {
    gate,
    released,
    cancelAt: 22,
    retryAt: 45,
    direct: { at: 31 },
    trace: [],
    version: "1.0.0",
    stopped: true,
    afterCancel: { installed: false, downloaded: false },
    cancelNotice: "Cancelled",
    notices: [
      "confirm",
      "pending",
      "pending",
      "Cancelled",
      "confirm",
      "Successfully installed wlink 1.0.0",
    ],
    launches: [34.000001, 55.000001],
  };
  const times = clock([
    "install",
    "cancel",
    "releaseVersion",
    "observeStop",
    "retry",
    "observeRetry",
    "verify",
  ]);
  const check = (log: string, patch = {}) =>
    cancellation({ ...a, ...patch }, log, path, times);
  const log = system.join("\n");
  check(log);
  for (const bad of [
    log.replace("board-util/", "other/"),
    log.replace("50 55", "20 55"),
    log.replace("10 11", "11 11"),
    log.replace("20 34", "20 25"),
    log.replace("40 51", "40 59"),
    system.slice(0, -1).join("\n"),
  ])
    assert.throws(() => check(bad));
  assert.throws(() =>
    check(log.replace("20 34", "20 25"), { launches: [25.000001, 55.000001] }),
  );
  assert.throws(() => check(log, { retryAt: 33 }));
});

const pkg = "board-util/wlink@1.0.0";
const during = {
  html:
    '<div aria-label="' +
    pkg +
    '\n"><a role="button" aria-label="Install Package"></a></div>',
  enabled: true,
  busy: false,
};
test("S038 ties the install button and busy flag to the selected package row", () => {
  control(during, pkg);
  for (const bad of [
    { ...during, enabled: false },
    { ...during, busy: true },
    { ...during, html: during.html.replace("wlink", "other") },
    { ...during, html: during.html.replace("<a ", '<a aria-disabled="true" ') },
    {
      ...during,
      html: during.html.replace("Install Package", "Uninstall Package"),
    },
  ])
    assert.throws(() => control(bad, pkg));
});

test("S038 rejects a swapped child, changed exit code, stale confirmation or release of another process", () => {
  const times = clock([
    "install",
    "observeBusy",
    "repeatIfEnabled",
    "releaseInstall",
    "observeFinish",
    "refreshAndCheck",
  ]);
  const args = ["--porcelain", "install", "board-util/wlink(==1.0.0)"];
  const req = {
    binary,
    parent,
    args,
    pid: 10,
    n: 1,
    at: 15,
    event: "requested",
  };
  const gate = {
    ...req,
    event: "held",
    at: 16,
    child: 11,
    program: binary,
    state: "stopped",
  };
  const second = { ...req, at: 33, pid: 20, n: 2 };
  const extra = { ...second, event: "concurrent-exec", at: 34, child: 21 };
  const released = { ...gate, event: "released", at: 42 };
  const trace = [
    req,
    gate,
    second,
    extra,
    released,
    { ...config, args, event: "exit", at: 51, code: 1, pid: 20 },
    { ...config, args, event: "exit", at: 52, code: 0 },
  ];
  const calls = [
    { ...config, args, exit: 0, started: 14, elapsed: 40 },
    { ...config, args, pid: 20, exit: 1, started: 32, elapsed: 20 },
  ];
  const a = {
    gate,
    released,
    during,
    notices: ["confirm", "pending", "confirm"],
    firstStillHeld: true,
    busy: false,
    repeatAvailable: true,
    secondConfirmAt: 32,
    starts: 2,
    concurrentAt: [34],
    exitCodes: [1, 0],
  };
  const check = (t: any[], patch = {}) => {
    const actual = { ...a, ...patch };
    const requests = processTrace("S038", actual, t, calls);
    installation(actual, t, requests, pkg, times);
  };
  check(trace);
  for (const patch of [
    { pid: 10 },
    { child: 11 },
    { child: 10 },
    { n: 1 },
    { at: 30 },
    { args: ["install"] },
  ])
    assert.throws(() =>
      check(trace.map((e) => (e === extra ? { ...e, ...patch } : e))),
    );
  for (const patch of [
    { notices: ["confirm", "pending"] },
    { repeatAvailable: false },
    { exitCodes: [0, 1] },
    { secondConfirmAt: 33 },
    { secondConfirmAt: 34 },
    { secondConfirmAt: 22 },
    { concurrentAt: [] },
    { firstStillHeld: false },
  ])
    assert.throws(() => check(trace, patch));
  const swapped = { ...released, child: 21 };
  assert.throws(() =>
    check(
      trace.map((e) => (e === released ? swapped : e)),
      { released: swapped },
    ),
  );
});

test("S061 ties A's delayed discovery and each B and recovery snapshot to the actual scan timestamps", () => {
  const times = clock([
    "observeOld",
    "openFirst",
    "publishInstalled",
    "openSecond",
    "readNew",
    "releaseScan",
    "readLate",
    "confirmLatest",
    "verify",
  ]);
  const choices = [19, 55, 73, 89].map((at) => ({ at }));
  const versions = [22, 23, 24, 42, 44, 46, 82, 83, 84].map((at, i) => ({
    n: i + 1,
    at,
  }));
  const line = (t: number, msg: string) =>
    new Date(t * 1000).toISOString().slice(0, 23).replace("T", " ") +
    " [info] " +
    msg;
  const scans = [11, 14, 21, 23, 41, 45, 81, 85].flatMap((t) => [
    line(t, "Scanning for Ruyi installations..."),
    line(t, "Fetched 30 releases from GitHub"),
  ]);
  scans.push(
    ...[12, 16, 22, 43, 47, 65, 84, 86].map((t, i) =>
      line(t, "Found " + [1, 1, 1, 2, 2, 1, 2, 2][i] + " Ruyi installation(s)"),
    ),
  );
  scans.sort();
  const a = {
    scans,
    gate: { at: 25 },
    availableAt: 32,
    secondAt: 56,
    released: { at: 64 },
    lateAt: 74,
  };
  const check = (
    patch = {},
    choicesArg = choices,
    log = scans,
    vs = versions,
  ) => snapshots({ ...a, ...patch }, choicesArg, log.join("\n"), vs, times);
  check();
  for (const patch of [
    { lateAt: 71 },
    { secondAt: 54 },
    { availableAt: 41 },
    { scans: scans.slice(1) },
  ])
    assert.throws(() => check(patch));
  assert.throws(() =>
    check({}, [choices[0], choices[2], choices[1], choices[3]]),
  );
  assert.throws(() => check({}, choices, scans, versions.slice(1)));
  const misplaced = scans.map((line) => line.replace("00:01:05", "00:01:02"));
  assert.throws(() => check({ scans: misplaced }, choices, misplaced));
});

test("historical S061 script faults require the actual option or staging command, never a commit prefix", () => {
  const msg = "Error: 最新稳定版不再是该实验的目标";
  const r = {
    revision: "ea9f23eac" + "0".repeat(31),
    reach: { id: "S061" },
    cases: [
      {
        status: "blocked",
        error: msg,
        actual: { actions: [{ op: "observeOld" }] },
      },
    ],
  };
  const check = (v: string) =>
    interruption(r, msg, [], () => [
      { role: "option", label: "Update Ruyi to " + v + ", explanation" },
    ]);
  assert.equal(check("0.55.0"), "脚本错误");
  assert.equal(check("0.55.01"), "证据不足");
  assert.equal(check("0.56.0"), "证据不足");
  const error = "fatal error: the Ruyi toolchain mux is not configured";
  const staged = {
    reach: r.reach,
    cases: [{ status: "not-run" }],
    error: "Error: /tmp/p0-test/trace/staged exit 1 see raw.log " + error,
  };
  assert.equal(
    interruption(
      staged,
      "/tmp/p0-test/trace/staged --version\n" + error,
      [],
      () => [],
    ),
    "脚本错误",
  );
  assert.equal(
    interruption(
      staged,
      "/tmp/p0-test/trace/staged/ruyi --version\n" + error,
      [],
      () => [],
    ),
    "证据不足",
  );
});
