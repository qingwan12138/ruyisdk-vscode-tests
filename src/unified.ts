import { markerEvidence } from "./issueAudit";
import { inspectMirror } from "./iscas";
import fs from "node:fs";
import { join } from "node:path";
import type { Plan } from "./discover";
import {
  classify,
  hasWlink,
  expectedCases,
  expectedTasks,
  type Finding,
} from "./analyze";
import { catalog } from "./catalog";
import { monitor, platform } from "./monitor";

const read = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
export function missingCases(plan: Plan, findings: Finding[]) {
  return expectedTasks(plan).flatMap((t) =>
    expectedCases(t)
      .filter(
        (c) =>
          !findings.some(
            (f) =>
              f.task.name === t.name &&
              f.task.mode === t.mode &&
              f.task.backend === t.backend &&
              f.task.id === c.id,
          ),
      )
      .map((c) => ({
        id: c.id,
        ext: t.ext,
        cli: t.cli,
        mode: t.mode,
        backend: t.backend,
        status: "not-run",
        reason: "未取得唯一匹配的用例报告，请核对 Actions 作业日志与分析错误",
      })),
  );
}
export function controls(root: string, p: Plan, run: string) {
  const first = p.releases?.[0];
  if (!first || !p.expanded) return [];
  return ["release", "control", "upgrade", "curl"].flatMap((kind) => {
    const artifact = "results-" + first.version + "_" + first.cli + "-" + kind;
    const dir = join(root, artifact);
    const reports = fs.existsSync(dir)
      ? fs
          .globSync("*/report.json", { cwd: dir })
          .map((f) => read(join(dir, f)))
          .filter((r) => r.run === run && r.backend === "fixture")
      : [];
    const expected =
      kind === "upgrade"
        ? ["SDK-13"]
        : kind === "curl"
          ? ["SDK-07-CURL"]
          : ["HOST", "PKG-271", "PKG-272"];
    return expected.map((id) => {
      const hits = reports.filter((r) => r.cases.some((c: any) => c.id === id));
      const r = hits.length === 1 ? hits[0] : null;
      const c = r?.cases.find((c: any) => c.id === id);
      const matched =
        r &&
        !r.cleanupError &&
        !r.failureKind &&
        (id === "HOST"
          ? r.exitCode === 0 && c.status === "passed"
          : r.matched === true);
      return {
        kind,
        id,
        artifact,
        source: r?.source,
        status: c?.status ?? "not-run",
        matched: !!matched,
      };
    });
  });
}
export function crossResults(root: string, p: Plan) {
  return (p.cross ?? []).map((t) => {
    const name =
      "platform-cross-" + t.version + "_" + t.cli + "-linux-ubuntu-24.04";
    const file = join(root, name, "compatibility.json");
    return {
      ...t,
      artifact: name,
      ...platform(
        { ...t, key: "", baseline: "" },
        "ubuntu-24.04",
        fs.existsSync(file) ? read(file) : undefined,
      ),
    };
  });
}
function explain(t: ReturnType<typeof platform>, folder: string, run: string) {
  if (!fs.existsSync(folder)) return;
  const reports = fs
    .globSync("*/report.json", { cwd: folder })
    .map((file) => ({ file, r: read(join(folder, file)) }));
  for (const c of t.cases) {
    const found = reports.filter(
      ({ r }) =>
        r.run === run &&
        r.backend === "real" &&
        r.cases?.some((x: any) => x.id === c.id),
    );
    if (found.length !== 1) {
      if (c.status === "passed") c.status = "unverified";
      c.reason = "原始用例报告缺失或重复";
      c.verified = false;
      t.complete = false;
      continue;
    }
    const { r, file } = found[0],
      row = r.cases.find((x: any) => x.id === c.id);
    if (
      c.status === "passed" &&
      (row.status !== "passed" ||
        r.exitCode !== 0 ||
        r.cleanupError ||
        r.failureKind)
    ) {
      c.status = "unverified";
      c.verified = false;
      t.complete = false;
    }
    if (c.id === "NEWS-02" && c.verified && t.id.startsWith("macos"))
      c.cacheVerified = markerEvidence(row.actual, "Library/Caches");
    if (c.status !== "passed")
      c.reason = classify(
        { ...row, status: c.status },
        "",
        hasWlink(file, folder),
      );
  }
}
export function scope(
  root: string,
  p: Plan,
  run: string,
  findings: Finding[],
  releases: ReturnType<typeof monitor>,
) {
  const cross = crossResults(root, p);
  const history = controls(root, p, run);
  for (const t of releases)
    for (const target of t.platforms) {
      const artifact =
        "platform-" +
        t.version +
        "_" +
        t.cli +
        "-" +
        (target.id.startsWith("macos") ? "" : "linux-") +
        target.id;
      explain(target, join(root, artifact), run);
    }
  for (const t of cross) explain(t, join(root, t.artifact), run);
  const missing = missingCases(p, findings);
  const ids = new Set<string>();
  for (const f of findings)
    if (["passed", "failed"].includes(f.status)) ids.add(f.task.id);
  for (const item of releases.flatMap((t) => t.platforms))
    for (const c of item.cases)
      if (c.verified && ["passed", "failed"].includes(c.status)) ids.add(c.id);
  const pending = catalog
    .filter((c) => !ids.has(c.id))
    .map((c) => ({
      id: c.id,
      reason: ["curl", "upgrade"].includes(c.kind)
        ? "固定历史对照，另列判定"
        : c.id === "PKG-MAC" &&
            !releases.some((t) =>
              t.platforms.some((p) => p.id.startsWith("macos")),
            )
          ? "当前组合无已校验的 macOS wheel"
          : "未获得业务判定，查看对应阻塞或未执行记录",
    }));
  const manifest = "reports/artifacts.json";
  const artifacts: Record<string, string> = {};
  if (fs.existsSync(manifest))
    for (const a of read(manifest))
      if (/^\d+$/.test(String(a.id))) artifacts[a.name] = String(a.id);
  const triggers = releases.map((t) => {
    if (p.mode === "monitor") return "手动验收 " + t.version + " × " + t.cli;
    if (p.mode === "force") return "强制验收 " + t.version + " × " + t.cli;
    if (t.key.startsWith("ruyi-preview/")) return "Ruyi 预发行版 " + t.cli;
    const known = Object.keys(p.seen);
    const ext = known.some(
      (k) =>
        k.startsWith(t.version + "/") ||
        k.startsWith("preview/" + t.version + "/"),
    );
    const cli = known.some((k) => k.endsWith("/" + t.cli));
    return (
      [!ext && "插件 " + t.version, !cli && "Ruyi " + t.cli]
        .filter(Boolean)
        .join(" + ") || "未完成组合 " + t.version + " × " + t.cli
    );
  });
  const prior = "reports/depth-input/results.json";
  const depth = fs.existsSync(prior) ? read(prior) : undefined;
  return {
    depth: depth && {
      run: depth.run,
      counts: depth.counts,
      rows: depth.rows.map((r: any) => ({
        id: r.id,
        platform: r.platform,
        ext: r.ext,
        cli: r.cli,
        status: r.status,
        reason: r.reason,
      })),
    },
    cross,
    history,
    missing,
    pending,
    artifacts,
    triggers,
    mirrors: p.mirrors ?? inspectMirror(p.r.stable, p.r.preview),
    e: p.e,
    r: p.r,
    total: catalog.length,
    judged: catalog.length - pending.length,
  };
}
