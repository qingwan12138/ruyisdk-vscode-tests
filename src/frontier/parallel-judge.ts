import { basename } from "node:path";
import { isDeepStrictEqual as same } from "node:util";
import { valid } from "semver";
import { need } from "../reach/judge";

export type Target = {
  name: string;
  version: string;
  bytes: number;
  file: string;
  sha: string;
  spec: string;
};
export type Mark = {
  pid: number;
  observer: number;
  marker: string;
  binary: string;
  parent: string;
  args: string[];
  started: number;
};
export type Result = {
  installed: boolean;
  busy: boolean;
  install: boolean;
  uninstall: boolean;
  check: boolean;
  available: boolean;
};

// Two distinct visible version labels avoid ExTester binding to the wrong row.
// Different distfiles and SHA-256 digests also exclude shared-cache downloads.
export function pair(rows: any[]): [Target, Target] {
  const eligible: Target[] = [];
  for (const p of rows) {
    if (
      p.ty !== "pkglistoutput-v1" ||
      p.category !== "emulator" ||
      !/^qemu-system-riscv-[a-z0-9-]+$/.test(p.name) ||
      !Array.isArray(p.vers) ||
      p.vers.some((v: any) => v.is_installed !== false)
    )
      continue;
    const latest = p.vers.filter((v: any) => v.remarks?.includes("latest"));
    if (latest.length !== 1) continue;
    const v = latest[0],
      bytes = v.download_size_host_bytes,
      version = v.semver;
    if (
      v.is_downloaded !== false ||
      v.remarks.includes("no-binary-for-current-host") ||
      !valid(version) ||
      !Number.isSafeInteger(bytes) ||
      bytes < 16 * 1024 * 1024
    )
      continue;
    const host = v.pm?.binary?.filter(
      (b: any) => b.host === "x86_64" || b.host === "linux/x86_64",
    );
    if (host?.length !== 1 || host[0].distfiles?.length !== 1) continue;
    const file = host[0].distfiles[0];
    const dist = v.pm.distfiles?.find(
      (f: any) => f.name === file && f.size === bytes,
    );
    if (
      !/^[\w.+-]+$/.test(file) ||
      !/^[a-f0-9]{64}$/.test(dist?.checksums?.sha256)
    )
      continue;
    eligible.push({
      name: p.name,
      version,
      bytes,
      file,
      sha: dist.checksums.sha256,
      spec: "emulator/" + p.name + "(==" + version + ")",
    });
  }
  eligible.sort((a, b) => b.bytes - a.bytes);
  for (const x of eligible) {
    const y = eligible.find(
      (t) =>
        t.name !== x.name &&
        t.version !== x.version &&
        t.file !== x.file &&
        t.sha !== x.sha,
    );
    if (y) return [x, y];
  }
  need(
    false,
    "真实索引缺少两个未安装、未缓存且版本与下载文件相互独立的 x86_64 模拟器包",
  );
}

export function matchExec(
  events: any[],
  targets: Target[],
  binary: string,
): Mark[] {
  const installs = events.filter(
    (e) => e.event === "exec" && e.args?.includes("install"),
  );
  const marks: Mark[] = targets.map((t) => {
    const found = installs.filter((e) =>
      same(e.args, ["--porcelain", "install", t.spec]),
    );
    need(found.length === 1, "缺少唯一真实进程 " + t.spec);
    const m = found[0];
    need(
      m.binary === binary &&
        m.parent.endsWith("/code") &&
        Number.isInteger(m.pid) &&
        m.pid > 0 &&
        Number.isInteger(m.observer) &&
        m.observer > 0 &&
        new RegExp("^" + m.pid + "-[0-9]+$").test(m.marker) &&
        Number.isFinite(m.started),
      "真实安装来源、PID 或标记不可核实",
    );
    return m;
  });
  need(
    installs.length === targets.length &&
      new Set(marks.map((m) => m.parent)).size === 1 &&
      new Set(marks.flatMap((m) => [m.pid, m.observer])).size ===
        2 * targets.length,
    "安装请求或观察进程存在混淆",
  );
  return marks;
}
export function matchesRunning(t: Target) {
  return new RegExp("^Installing " + t.name + "(?:\\.\\.\\.|:|…)");
}
export function transfer(log: string, t: Target) {
  const data = log
    .split("\n")
    .slice(0, -1)
    .filter((s) => s.startsWith("{"))
    .map((s) => JSON.parse(s));
  const request = data.filter((r) => r.ty === "downloadrequest-v1").at(-1);
  const rows = data.filter(
    (r) => r.ty === "downloadprogress-v1" && r.req_id === request?.req_id,
  );
  const end = rows.at(-1);
  const match =
    typeof request?.req_id === "string" &&
    request.req_id.length > 0 &&
    typeof request.dest_path === "string" &&
    basename(request.dest_path) === t.file;
  const done =
    match &&
    end?.done === true &&
    end.error === null &&
    end.total_bytes === t.bytes &&
    end.progress_bytes === t.bytes &&
    Number.isSafeInteger(end.t);
  const environment =
    !done &&
    /Temporary failure in name resolution|name or service not known|network is unreachable|connection (?:timed out|refused|reset)|read timed out|(?:HTTP|status)[^\n]{0,40}(?:403|429|5\d\d)\b|No space left on device|Disk quota exceeded/i.test(
      log,
    );
  return {
    request: request?.req_id,
    file: request?.dest_path,
    match,
    done,
    environment,
    started: rows.find((r) => r.progress_bytes > 0)?.t,
    ended: done ? end.t : undefined,
    bytes: end?.progress_bytes,
  };
}
export function finalFaults(p: {
  first: Result;
  second: Result;
  confirmedCancel: boolean;
  confirmedSuccess: boolean;
  remaining: string[];
}) {
  const faults: string[] = [];
  if (!p.confirmedCancel) faults.push("首项终态不能证明定向取消");
  if (!p.confirmedSuccess) faults.push("第二项缺少对应版本的成功终态");
  if (p.remaining.length) faults.push("结束后仍有安装通知");
  for (const [which, installed, r] of [
    ["首项", false, p.first],
    ["第二项", true, p.second],
  ] as const) {
    if (r.installed !== installed)
      faults.push(which + " CLI 安装清单与预期不符");
    if (
      r.busy ||
      r.check !== r.installed ||
      r.available === r.installed ||
      r.install === r.installed ||
      r.uninstall !== r.installed
    )
      faults.push(which + " 节点状态或可用操作与 CLI 不符");
  }
  return faults;
}
