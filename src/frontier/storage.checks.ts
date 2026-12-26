import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import {
  cacheSample,
  bounded,
  checkGroup,
  pinned,
  quotaTrace,
  recovered,
} from "./storage-judge";

const base = "/tmp/p3-storage-gHf935/X002-1";
const install = base + "/home/.local/share/ruyi/binaries/x86_64";
const scope = install + "/.ruyi-tmp_abc/bin/wlink";
const raw = [
  '900 15.04 execve("/usr/bin/prlimit", [""...], 0x01 /* 10 vars */) = 0',
  "900 15.05 prlimit64(0, RLIMIT_FSIZE, {rlim_cur=64*1024, rlim_max=64*1024}, NULL) = 0",
  '900 15.06 execve("/usr/bin/tar", [""...], 0x01 /* 10 vars */) = 0',
  "900 15.07 write(4<" + scope + '>, ""..., 4096) = -1 EFBIG (File too large)',
].join("\n");
test("X002-1 needs kernel EFBIG in the intended extraction, not a generic failure or simulated stderr", () => {
  assert.equal(quotaTrace(raw, install).path, scope);
  for (const bad of [
    raw.replace(scope, "/tmp/unrelated"),
    raw.replace("EFBIG", "EACCES"),
    raw.replace("RLIMIT_FSIZE", "RLIMIT_NOFILE"),
    raw.replace("/usr/bin/tar", "/bin/false"),
    raw.replace("64*1024", "32*1024"),
    "No space left on device",
  ])
    assert.throws(() => quotaTrace(bad, install), Blocked);
});
test("X002 never mutates absolute paths outside its ephemeral Linux case", () => {
  assert.equal(
    bounded(base, base + "/home/.cache/file"),
    base + "/home/.cache/file",
  );
  for (const target of [
    base,
    base + "-sibling/log",
    base + "/../elsewhere",
    base + "/home/../../elsewhere",
    "/dev/full",
    "/tmp/file",
  ])
    assert.throws(() => bounded(base, target), Blocked);
});
const record = {
  ty: "pkglistoutput-v1",
  name: "wlink",
  category: "board-util",
  vers: [
    {
      semver: "1.0.0",
      remarks: ["latest"],
      is_installed: false,
      is_downloaded: false,
      download_size_host_bytes: 880000,
      pm: {
        binary: [{ host: "x86_64", distfiles: ["asset.tgz"] }],
        distfiles: [
          {
            name: "asset.tgz",
            size: 880000,
            checksums: { sha256: "a".repeat(64) },
          },
        ],
      },
    },
  ],
};
const target = pinned([record], "wlink");
test("X002-2 and 3 reject stale, missing and unsafe package metadata, partial copies and post-retry CLI mismatch", () => {
  assert.throws(() => pinned([], "wlink"), Blocked);
  for (const change of ["../../index", "/dev/full", "file.tgz#"]) {
    const q = structuredClone(record);
    q.vers[0].pm.binary[0].distfiles[0] = q.vers[0].pm.distfiles[0].name =
      change;
    assert.throws(() => pinned([q], "wlink"), Blocked);
  }
  const full = { size: target.bytes, sha: target.sha };
  assert.ok(recovered(target, full, [target.version], true));
  assert.ok(!recovered(target, { ...full, size: 42 }, [target.version], true));
  assert.ok(
    !recovered(target, { ...full, sha: "wrong" }, [target.version], true),
  );
  assert.ok(!recovered(target, full, [], true));
  assert.ok(!recovered(target, full, [target.version], false));
});
test("X002-4 accepts only the direct child and its own isolated session during a partial transfer", () => {
  const exe = base + "/bin/ruyi";
  checkGroup(910, 809, "910 (ruyi) R 809 910 910 0", exe, exe);
  for (const line of [
    "910 (ruyi) Z 809 910 910",
    "910 (ruyi) S 809 808 910",
    "910 (ruyi) S 809 910 808",
    "910 (ruyi) S 810 910 910",
    "1 (init) S 809 910 910",
  ])
    assert.throws(() => checkGroup(910, 809, line, exe, exe), Blocked);
  const r = {
    ty: "downloadprogress-v1",
    req_id: "one",
    done: false,
    error: null,
    total_bytes: target.bytes,
    progress_bytes: 8855,
  };
  assert.ok(cacheSample(r, "one", target, 7850));
  for (const mod of [
    { req_id: "two" },
    { done: true },
    { error: "offline" },
    { progress_bytes: 0 },
    { progress_bytes: target.bytes },
  ])
    assert.ok(!cacheSample({ ...r, ...mod }, "one", target, 7850));
  assert.ok(!cacheSample(r, "one", target, target.bytes));
});
