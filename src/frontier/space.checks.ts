import assert from "node:assert/strict";
import { test } from "node:test";
import { Blocked } from "../results";
import {
  capacity,
  checkMount,
  layout,
  warming,
  rejectPhantom,
  service,
  spaceTrace,
  type Host,
  type View,
} from "./space-judge";

const root = "/tmp/p3-storage-Ax52bz";
const { binary, mount, unit } = layout(root);
test("prewarming can only change the seed data directory and state, leaving the formal mount and cache untouched", () => {
  const vars = warming(root);
  assert.deepEqual(vars, {
    XDG_DATA_HOME: root + "/preflight-data",
    XDG_STATE_HOME: root + "/preflight-state",
  });
  for (const path of Object.values(vars))
    assert.ok(!mount.startsWith(path + "/"));
  for (const path of [root + "/..", root + "/X002-1", "/", root + "/home"])
    assert.throws(() => warming(path), Blocked);
});
const host: Host = {
  root,
  uid: 1001,
  gid: 1001,
  ns: "mnt:[1]",
  dev: 12,
  ino: 51,
  rootIno: 42,
  homeIno: 77,
};
const view: View = {
  uid: 1001,
  gid: 1001,
  owner: 1001,
  group: 1001,
  mode: 0o700,
  ns: "mnt:[2]",
  dev: 41,
  ino: 1,
  cgroup: "0::/system.slice/" + unit + "\n",
  type: 0x01021994,
  bytes: capacity,
  free: capacity,
  status: "CapEff:\t0000000000000000\nNoNewPrivs:\t1\n",
  mountinfo:
    "110 101 0:41 / " +
    mount +
    " rw,nosuid,nodev,noexec,relatime - tmpfs tmpfs rw,size=128k,mode=700,uid=1001,gid=1001\n",
};
const node = "/opt/hostedtoolcache/node/24.0.0/x64/bin/node",
  script = "/home/runner/work/repo/dist/frontier/space.js";
test("X003 only constructs a fixed unprivileged service in a private mount namespace", () => {
  const args = service(root, 1001, 1001, node, script);
  assert.deepEqual(args.slice(-6), [
    "/usr/bin/env",
    "-i",
    "PATH=/usr/bin:/bin",
    node,
    script,
    "--inside",
  ]);
  for (const arg of [
    "--uid=1001",
    "--gid=1001",
    "--property=PrivateMounts=yes",
    "--property=MountFlags=private",
    "--property=NoNewPrivileges=yes",
    "--property=PrivateNetwork=yes",
    "--property=ReadWritePaths=" + root,
    "--property=TemporaryFileSystem=" +
      mount +
      ":rw,nosuid,nodev,noexec,size=128K,mode=0700,uid=1001,gid=1001",
  ])
    assert.ok(args.includes(arg));
  for (const dir of [
    "/",
    "/tmp",
    root + "/..",
    root + "/X002-1",
    root + "/",
    root + ";rm",
    root + "\\x00",
    root + "\n",
  ])
    assert.throws(() => service(dir, 1001, 1001, node, script), Blocked);
  for (const user of [0, -1, NaN, 42.1, 2 ** 32]) {
    assert.throws(() => service(root, user, 1001, node, script), Blocked);
    assert.throws(() => service(root, 1001, user, node, script), Blocked);
  }
  for (const path of [
    "/tmp/dir/node",
    "/usr/../usr/bin/node",
    "/usr/bin/env",
    "/usr/bin/$node",
  ])
    assert.throws(() => service(root, 1001, 1001, path, script), Blocked);
  assert.throws(
    () => service(root, 1001, 1001, node, "/home/runner/script.js"),
    Blocked,
  );
});
test("X003 rejects broad, shared, nested, unbounded or privileged mounts", () => {
  assert.equal(checkMount(host, view).bytes, 131072);
  const info = view.mountinfo;
  for (const update of [
    { uid: 0 },
    { gid: 0 },
    { group: 0 },
    { owner: 0 },
    { mode: 0o755 },
    { ns: host.ns },
    { ns: "net:[1]" },
    { dev: host.dev },
    { type: 0xef53 },
    { bytes: capacity * 2 },
    { bytes: 0 },
    { free: capacity + 1 },
    { free: -1 },
    { status: view.status.replace("0000", "1000") },
    { status: view.status.replace(":\t1", ":\t0") },
    { cgroup: "0::/system.slice/fake.service\n" },
    ...[
      "",
      info + info,
      info + info.replace(mount, mount + "/bin"),
      info.replace("tmpfs", "ext4"),
      info.replace(mount, root),
      info.replace("nosuid,", ""),
      info.replace("rw,", "ro,"),
      info.replace(" - ", " shared:22 - "),
      info.replace(" - ", " master:22 - "),
      info.replace(" - ", " propagate_from:22 - "),
      info.replace(" / ", " /sub "),
    ].map((mountinfo) => ({ mountinfo })),
  ])
    assert.throws(() => checkMount(host, { ...view, ...update }), Blocked);
});
test("X003 requires kernel ENOSPC from the real tar on the expected binary, after CLI exec", () => {
  const dest = mount + "/.ruyi-tmp9ejv187x/bin/wlink";
  const cli =
    '120  1798290521.042301 execve("' +
    binary +
    '", [...], 0x7ffc /* 14 vars */) = 0';
  const tar =
    '3624  1798290521.202949 execve("/usr/bin/tar", [...], 0x7ffc /* 14 vars */) = 0';
  const syscall =
    "3624  1798290521.212215 write(4<" +
    dest +
    '>, ""..., 4608) = -1 ENOSPC (No space left on device)';
  const full = [cli, tar, syscall].join("\n");
  assert.equal(spaceTrace(root, full)?.path, dest);
  for (const trace of [
    full.replace("ENOSPC", "EFBIG"),
    full.replace(syscall, syscall.replace("3624 ", "3625 ")),
    full.replace(dest, "/tmp/other/bin/wlink"),
    full.replace("tmp9ejv187x", "tmp9ejv187x/.."),
    full.replace("write(", "read("),
    full.replace("bin/wlink", "bin/riscv"),
    full.replace(tar, ""),
    full.replace(cli, ""),
    [tar, cli, syscall].join("\n"),
    full.replace(binary, "/bin/echo"),
    full.replace("/usr/bin/tar", "/usr/bin/tar-helper"),
    "No space left on device",
  ])
    assert.throws(() => spaceTrace(root, trace), Blocked);
});
test("X003 treats partial installs or misleading CLI success as failed assertions", () => {
  const empty = { installed: [], executable: false, entries: [] };
  rejectPhantom(1, empty);
  for (const exit of [0, null, -1, NaN])
    assert.throws(() => rejectPhantom(exit, empty), assert.AssertionError);
  for (const update of [
    { installed: ["0.1.2"] },
    { entries: [".ruyi-tmpxx"] },
    { executable: true },
  ])
    assert.throws(
      () => rejectPhantom(1, { ...empty, ...update }),
      assert.AssertionError,
    );
});
