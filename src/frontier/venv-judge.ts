import { isDeepStrictEqual as same } from "node:util";
import { valid } from "semver";
import { need } from "../reach/judge";

export type TreeView = {
  at: number;
  active: string;
  rows: { name: string; path: string }[];
};
type Create = { warning: boolean; view: TreeView };
type Removal = {
  view: TreeView;
  again: TreeView;
  target: boolean;
  sibling: boolean;
  errors: string[];
  repeat: boolean;
};

export function checkRoots(
  id: string,
  root: string | undefined,
  home: string | undefined,
  cfg: any,
) {
  need(
    root &&
      /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      home === root + "/home" &&
      cfg.workspace === root + "/workspace" &&
      cfg.binary === root + "/bin/ruyi" &&
      cfg.calls === root + "/trace/calls.jsonl" &&
      cfg.selected?.length === 1 &&
      cfg.selected[0].id === "P3-FRONT-" + id &&
      cfg.mode === "ui" &&
      cfg.backend === "real" &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.compiler === "gnu-plct-rv64ilp32-elf",
    "虚拟环境测试需要独立工作区和指定的真实版本",
  );
  return root;
}
export function selectedVersion(rows: any[], name: string) {
  const toolchains = rows.filter(
    (p) =>
      p.ty === "pkglistoutput-v1" &&
      p.category === "toolchain" &&
      p.name === name,
  );
  need(
    toolchains.length === 1 && Array.isArray(toolchains[0].vers),
    "当前真实索引缺少唯一的目标工具链",
  );
  const latest = toolchains[0].vers.filter((v: any) =>
    v.remarks?.includes("latest"),
  );
  const v = latest[0];
  need(
    latest.length === 1 &&
      typeof v.semver === "string" &&
      valid(v.semver) &&
      !v.remarks.includes("no-binary-for-current-host") &&
      v.pm?.binary?.some(
        (b: any) => b.host === "x86_64" || b.host === "linux/x86_64",
      ) &&
      typeof v.is_installed === "boolean" &&
      typeof v.is_downloaded === "boolean" &&
      Number.isSafeInteger(v.download_size_host_bytes) &&
      v.download_size_host_bytes > 0,
    "当前主机没有唯一的可用工具链版本或下载数据",
  );
  return {
    name,
    version: v.semver as string,
    bytes: v.download_size_host_bytes as number,
    installed: v.is_installed as boolean,
    downloaded: v.is_downloaded as boolean,
  };
}

// Match the final request so an earlier failed mirror cannot provide the
// samples for a different request which eventually succeeded.
export function transferSummary(
  stderr: string,
  bytes: number,
  started: number,
  ended: number,
) {
  const rows = stderr
    .split(/\r?\n/)
    .filter((l) => l.startsWith("{"))
    .map((l) => JSON.parse(l));
  const req = rows.filter((r) => r.ty === "downloadrequest-v1").at(-1);
  need(
    req && typeof req.req_id === "string" && req.req_id.length > 0,
    "缺少实际下载请求",
  );
  const p = rows
    .slice(rows.indexOf(req) + 1)
    .filter((r) => r.ty === "downloadprogress-v1");
  const end = p.at(-1);
  need(
    p.length >= 3 &&
      p.every(
        (r, i) =>
          r.req_id === req.req_id &&
          r.total_bytes === bytes &&
          Number.isSafeInteger(r.progress_bytes) &&
          r.progress_bytes >= 0 &&
          r.progress_bytes <= bytes &&
          r.done === (i === p.length - 1) &&
          r.error === null &&
          Number.isSafeInteger(r.t) &&
          r.t >= started * 1e6 &&
          r.t <= ended * 1e6 &&
          (!i ||
            (r.progress_bytes >= p[i - 1].progress_bytes && r.t >= p[i - 1].t)),
      ) &&
      end.progress_bytes === bytes,
    "下载记录不完整、请求不符、字节回退或不在安装窗口内",
  );
  const first = p.find((r) => r.progress_bytes > 0 && r.progress_bytes < bytes);
  const second =
    first &&
    p.find(
      (r) =>
        r.progress_bytes > first.progress_bytes && r.progress_bytes < bytes,
    );
  need(first && second, "未下载到两个有效增长样本");
  return {
    request: req.req_id,
    bytes: [first.progress_bytes, second.progress_bytes, end.progress_bytes],
    times: [first.t, second.t, end.t],
    destination: req.dest_path,
  };
}

export function matches(v: TreeView, paths: string[]) {
  return (
    same(v.rows.map((r) => r.path).sort(), [...paths].sort()) &&
    v.rows.every((r) => r.name === r.path.split("/").at(-1))
  );
}
export function discoveryFaults(
  id: "S075" | "S077" | "S078",
  checks: Create[],
  refreshed: TreeView,
  reloaded?: TreeView,
) {
  const expected =
    id === "S075"
      ? [["one"], ["one", "sub/two"], ["one", "sub/two"]]
      : id === "S077"
        ? [[]]
        : [["second-env"]];
  const warnings = id === "S075" ? [false, false, true] : [id === "S077"];
  need(
    checks.length === expected.length && (id === "S077" || reloaded),
    "缺少逐次创建、真实重载或即时列表",
  );
  const faults: string[] = [];
  for (const [i, c] of checks.entries()) {
    if (c.warning !== warnings[i])
      faults.push("第 " + (i + 1) + " 次创建的自动发现警告不符合预期");
    if (!matches(c.view, expected[i]))
      faults.push("第 " + (i + 1) + " 次创建后的即时列表不符合预期");
  }
  if (!matches(refreshed, expected.at(-1)!))
    faults.push("手动刷新后的环境列表不符合预期");
  if (reloaded && !matches(reloaded, expected.at(-1)!))
    faults.push("重载后环境列表不符合预期");
  return faults;
}
export function removalFaults(
  id: "S079" | "S081",
  r: Removal,
  retriedTarget?: boolean,
) {
  const denied = id === "S081";
  need(!denied || typeof retriedTarget === "boolean", "未复验恢复写权限后删除");
  const faults: string[] = [];
  if (!r.sibling) faults.push("清理影响了无关环境或其文件");
  if (
    !matches(r.view, denied ? ["target", "sibling"] : ["sibling"]) ||
    r.target !== denied
  )
    faults.push("初次清理后环境树或落盘状态异常");
  if (
    denied &&
    (r.errors.length !== 1 ||
      !/EACCES|EPERM|permission denied|operation not permitted/i.test(
        r.errors[0],
      ))
  )
    faults.push("只读目录未给出明确权限错误");
  if (
    !denied &&
    (r.errors.length > 1 ||
      r.errors.some(
        (s) => !/ENOENT|not found|no such file|no longer exists/i.test(s),
      ))
  )
    faults.push("失效目录被提示为其他删除错误");
  if (r.repeat) faults.push("再次刷新或恢复重试后仍有删除错误");
  if (!matches(r.again, ["sibling"]) || retriedTarget)
    faults.push("恢复后未成功清理或刷新错误");
  if ([r.view, r.again].some((v) => v.active !== "No Active Venv"))
    faults.push("活动环境指向已不存在的目录");
  return faults;
}
