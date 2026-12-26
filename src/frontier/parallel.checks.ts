import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import {
  pair,
  matchExec,
  transfer,
  matchesRunning,
  finalFaults,
  type Result,
} from "./parallel-judge";

function pkg(
  name: string,
  version: string,
  bytes: number,
  file: string,
  digest: string,
  host = "x86_64",
) {
  return {
    ty: "pkglistoutput-v1",
    category: "emulator",
    name: "qemu-system-riscv-" + name,
    vers: [
      {
        semver: version,
        remarks: ["latest"],
        is_installed: false,
        is_downloaded: false,
        download_size_host_bytes: bytes,
        pm: {
          binary: [{ host, distfiles: [file] }],
          distfiles: [
            {
              name: file,
              size: bytes,
              checksums: { sha256: digest.repeat(64) },
            },
          ],
        },
      },
    ],
  };
}
const one = pkg("rvp", "1.0.0", 100_000_000, "one.zst", "a"),
  two = pkg("ame", "2.0.0", 90_000_000, "two.zst", "b");
const [x, y] = pair([two, one]);
test("S037 selects different packages, matching host, separate archives and unambiguous versions", () => {
  assert.equal(x.name, one.name);
  assert.equal(y.name, two.name);
  for (const bad of [
    one,
    pkg("ame", "1.0.0", 90_000_000, "two.zst", "b"),
    pkg("ame", "2.0.0", 90_000_000, "one.zst", "b"),
    pkg("ame", "2.0.0", 90_000_000, "two.zst", "a"),
    pkg("ame", "2.0.0", 90_000_000, "two.zst", "b", "aarch64"),
  ])
    assert.throws(() => pair([one, bad]), Blocked);
  const cached = structuredClone(two);
  cached.vers[0].is_downloaded = true;
  assert.throws(() => pair([one, cached]), Blocked);
});
const m = (t: typeof x, pid: number) => ({
  event: "exec",
  pid,
  observer: pid + 1,
  marker: pid + "-111",
  args: ["--porcelain", "install", t.spec],
  parent: "/VSCode/code",
  binary: "/case/bin/ruyi",
  started: 10,
});
const first = m(x, 121),
  second = m(y, 231);
test("S037 binds two launches by exact spec rather than arrival order or notification prefix", () => {
  assert.deepEqual(matchExec([second, first], [x, y], first.binary), [
    first,
    second,
  ]);
  for (const wrong of [
    [first, first],
    [first, m(y, 121)],
    [second, { ...first, binary: "/else/ruyi" }],
    [first, { ...second, parent: "/bin/node" }],
    [first, second, second],
  ])
    assert.throws(() => matchExec(wrong, [x, y], first.binary), Blocked);
  assert.ok(matchesRunning(x).test("Installing " + x.name + "...: 12%"));
  assert.ok(!matchesRunning(x).test("Installing " + x.name + "-other...: 12%"));
});
test("S037 completion requires the correct archive, request and exact size", () => {
  const log = (fname: string, r: string, n: number) =>
    [
      { ty: "downloadrequest-v1", req_id: "req", dest_path: "/tmp/" + fname },
      {
        ty: "downloadprogress-v1",
        req_id: r,
        t: 10,
        total_bytes: y.bytes,
        progress_bytes: n,
        error: null,
        done: true,
      },
    ]
      .map((o) => JSON.stringify(o))
      .join("\n") + "\n";
  assert.ok(transfer(log(y.file, "req", y.bytes), y).done);
  assert.ok(!transfer(log(x.file, "req", y.bytes), y).done);
  assert.ok(!transfer(log(y.file, "req", 9), y).done);
  assert.ok(!transfer(log(y.file, "else", y.bytes), y).done);
});
test("S037 generic failure cannot prove cancellation and CLI alone cannot prove row recovery", () => {
  const cancelled: Result = {
    installed: false,
    install: true,
    uninstall: false,
    busy: false,
    check: false,
    available: true,
  };
  const success: Result = {
    installed: true,
    install: false,
    uninstall: true,
    busy: false,
    check: true,
    available: false,
  };
  const ok = {
    confirmedCancel: true,
    confirmedSuccess: true,
    first: cancelled,
    second: success,
    remaining: [],
  };
  assert.deepEqual(finalFaults(ok), []);
  for (const broken of [
    { confirmedCancel: false },
    { confirmedSuccess: false },
    { first: success },
    { second: cancelled },
    { first: { ...cancelled, busy: true } },
    { second: { ...success, uninstall: false } },
    { second: { ...success, install: true } },
    { remaining: ["Installing " + y.name + "..."] },
  ])
    assert.ok(finalFaults({ ...ok, ...broken }).length);
});
