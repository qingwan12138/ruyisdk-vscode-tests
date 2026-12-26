import assert from "node:assert/strict";
import { posix } from "node:path";
import { need } from "../reach/judge";
import { bounded } from "./storage-judge";

export const capacity = 128 * 1024;
export const cliSHA =
  "27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292";

export function layout(root: string) {
  need(
    /^\/tmp\/p3-storage-[A-Za-z0-9]{6}$/.test(root),
    "拒绝非本次独立临时目录",
  );
  return {
    root,
    binary: bounded(root, root + "/bin/ruyi"),
    home: bounded(root, root + "/home"),
    mount: bounded(root, root + "/home/.local/share/ruyi/binaries/x86_64"),
    unit: "p3-space-" + root.slice(-6) + ".service",
  };
}

// --fetch-only in Ruyi 0.55.0 can create a package directory. Share only
// the checked download cache and repository with the real install.
export function warming(root: string) {
  layout(root);
  return {
    XDG_DATA_HOME: root + "/preflight-data",
    XDG_STATE_HOME: root + "/preflight-state",
  };
}

export function service(
  root: string,
  uid: number,
  gid: number,
  node: string,
  script: string,
) {
  const { mount, unit } = layout(root);
  need(
    [uid, gid].every((n) => Number.isSafeInteger(n) && n > 0 && n < 2147483647),
    "拒绝特权身份或无效用户",
  );
  need(
    [node, script].every(
      (p) =>
        /^\/[a-zA-Z0-9_./+-]+$/.test(p) &&
        posix.normalize(p) === p &&
        !p.startsWith("/tmp/"),
    ) &&
      node.endsWith("/node") &&
      script.endsWith("/dist/frontier/space.js"),
    "运行器路径不安全",
  );
  return [
    "-n",
    "/usr/bin/systemd-run",
    "--wait",
    "--pipe",
    "--collect",
    "--unit=" + unit,
    "--uid=" + uid,
    "--gid=" + gid,
    "--working-directory=" + root,
    "--property=RuntimeMaxSec=180",
    "--property=TimeoutStopSec=10",
    "--property=PrivateMounts=yes",
    "--property=MountFlags=private",
    "--property=PrivateNetwork=yes",
    "--property=NoNewPrivileges=yes",
    "--property=ProtectSystem=strict",
    "--property=ReadWritePaths=" + root,
    "--property=TemporaryFileSystem=" +
      mount +
      ":rw,nosuid,nodev,noexec,size=128K,mode=0700,uid=" +
      uid +
      ",gid=" +
      gid,
    "/usr/bin/env",
    "-i",
    "PATH=/usr/bin:/bin",
    node,
    script,
    "--inside",
  ];
}

export interface Host {
  root: string;
  uid: number;
  gid: number;
  ns: string;
  dev: number;
  ino: number;
  homeIno: number;
  rootIno: number;
}
export interface View {
  uid: number;
  gid: number;
  ns: string;
  dev: number;
  ino: number;
  owner: number;
  group: number;
  mode: number;
  cgroup: string;
  type: number;
  bytes: number;
  free: number;
  status: string;
  mountinfo: string;
}

export function checkMount(host: Host, v: View) {
  const { mount, unit } = layout(host.root);
  need(
    host.uid > 0 &&
      host.gid > 0 &&
      v.uid === host.uid &&
      v.gid === host.gid &&
      v.owner === host.uid &&
      v.group === host.gid &&
      v.mode === 0o700,
    "受限单元必须为原普通用户私有目录",
  );
  need(
    /^NoNewPrivs:\s*1$/m.test(v.status) &&
      /^CapEff:\s*0+$/m.test(v.status) &&
      v.cgroup.split("\n").some((line) => line === "0::/system.slice/" + unit),
    "受限单元归属或降权校验失败",
  );
  need(
    [v.ns, host.ns].every((s) => /^mnt:\[\d+\]$/.test(s)) &&
      v.ns !== host.ns &&
      v.dev !== host.dev,
    "拒绝在原挂载命名空间或底层设备执行",
  );
  const lines = v.mountinfo.split("\n").filter((line) => {
    const path = line.split(" ")[4];
    return path === mount || path?.startsWith(mount + "/");
  });
  need(lines.length === 1, "未获得唯一独立挂载，或发现额外子挂载");
  const [fs, detail] = lines[0].split(" - ");
  const fields = fs.split(" ");
  const opts = fields[5]?.split(",");
  need(
    fields[3] === "/" &&
      fields[4] === mount &&
      detail?.startsWith("tmpfs ") &&
      ["rw", "nosuid", "nodev", "noexec"].every((opt) => opts?.includes(opt)) &&
      !fields.some((f) => /^(shared|master|propagate_from):/.test(f)),
    "临时文件系统类型、隔离或安全标志不符",
  );
  need(
    v.type === 0x01021994 &&
      v.bytes === capacity &&
      Number.isSafeInteger(v.free) &&
      v.free >= 0 &&
      v.free <= capacity,
    "内核未证实 128 KiB 独立 tmpfs",
  );
  return {
    unit,
    mount,
    ns: v.ns,
    uid: v.uid,
    gid: v.gid,
    dev: v.dev,
    ino: v.ino,
    mode: v.mode,
    bytes: v.bytes,
    free: v.free,
    type: v.type,
    mountinfo: lines[0],
    cgroup: v.cgroup.trim(),
    privileges: v.status
      .split("\n")
      .filter((l) => /^(NoNewPrivs|CapEff):/.test(l)),
  };
}

// Require a successful real CLI exec followed by the extractor and an errno
// from that exact process on the expected file, never just stderr or exit 1.
export function spaceTrace(root: string, trace: string) {
  const { binary, mount } = layout(root);
  let cli = "",
    tar = "";
  for (const line of trace.split("\n")) {
    const exec = /^\s*(\d+)\s+\d+\.\d+\s+execve\("([^"]+)",.*=\s*0\s*$/.exec(
      line,
    );
    if (exec) {
      if (exec[2] === binary) cli = exec[1];
      if (tar === exec[1]) tar = "";
      if (cli && exec[2] === "/usr/bin/tar") tar = exec[1];
      continue;
    }
    const m =
      /^\s*(\d+)\s+\d+\.\d+\s+(?:write|writev|pwrite64|pwritev)\(\d+<([^>]+)>,.*=\s*-1 ENOSPC\b/.exec(
        line,
      );
    if (
      m &&
      tar === m[1] &&
      m[2].startsWith(mount + "/") &&
      /^\.ruyi-tmp[\w-]+\/bin\/wlink$/.test(m[2].slice(mount.length + 1))
    )
      return { cliPid: +cli, tarPid: +tar, path: m[2], errno: "ENOSPC", line };
  }
  need(false, "未找到真实 tar 在目标安装文件写入时返回 ENOSPC 的系统调用");
}

export interface PackageState {
  installed: string[];
  entries: string[];
  executable: boolean;
}
export function rejectPhantom(exit: number | null, state: PackageState) {
  assert.ok(
    Number.isInteger(exit) && exit !== null && exit > 0,
    "空间不足时 CLI 未明确失败",
  );
  assert.deepEqual(state.installed, [], "安装失败后仍有已安装标记");
  assert.equal(state.executable, false, "安装失败后残留目标程序");
  assert.deepEqual(state.entries, [], "安装失败后残留未清理的解包文件");
}
