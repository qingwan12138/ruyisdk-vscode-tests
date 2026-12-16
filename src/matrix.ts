import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import assert from "node:assert/strict";
import { select } from "./catalog";

const dir = process.argv[2];
assert.ok(dir, "请传入 gh run download 的输出目录");
const reports = readdirSync(dir, { recursive: true })
  .map(String)
  .filter((f) => basename(f) === "report.json")
  .map((f) => ({
    ...JSON.parse(readFileSync(join(dir, f), "utf8")),
    file: f.replaceAll("\\", "/"),
    job: basename(dirname(dirname(f))).replace(/^results-/, ""),
  }));
assert.ok(reports.length, "未找到报告");
const { revision, run } = reports[0];
assert.ok(revision && run);
assert.ok(
  reports.every((r) => r.revision === revision && r.run === run),
  "混入不同提交或批次",
);
const url = "https://github.com/qingwan12138/ruyisdk-vscode-tests";
const lines = [
  "# P1 单次矩阵验收记录",
  "",
  "[测试提交](" +
    url +
    "/commit/" +
    revision +
    ") · [Actions " +
    run +
    "](" +
    url +
    "/actions/runs/" +
    run +
    ")",
  "",
  "下表逐项列出实际状态。历史对照是否成立以 matched 为准，不计入普通回归。",
  "",
  "|任务|模式|编号|结果|证据|",
  "|---|---|---|---|---|",
];
const issues: string[] = [];
const results: Record<string, string> = {};
for (const job of [
  "curl",
  "release",
  "control",
  "fixture-host",
  "real-host",
  "fixture-ui",
  "real-ui",
  "real-cli",
  "real-channels",
  "real-recovery",
  "real-offline",
  "fixture-setup",
  "upgrade",
]) {
  const baseline =
    job === "upgrade" ||
    job === "curl" ||
    job === "release" ||
    job === "control";
  const backend = job.startsWith("real-") ? "real" : "fixture";
  for (const mode of job === "curl" || job === "upgrade"
    ? [job]
    : baseline
      ? ["host", "baseline"]
      : [job.split("-").at(-1)!]) {
    const group = reports.filter((r) => r.job === job && r.mode === mode);
    for (const c of select(mode, { backend })) {
      const matched = group.filter((r) =>
        r.cases.some((v: any) => v.id === c.id),
      );
      const r = matched[0],
        item = r?.cases.find((v: any) => v.id === c.id);
      const status = item?.status ?? "not-run";
      const key = job + "/" + mode + "/" + c.id;
      if (
        matched.length !== 1 ||
        r?.cleanupError ||
        r?.backend !== backend ||
        r?.failureKind ||
        (mode === "upgrade"
          ? !r?.matched || !["passed", "known-limit"].includes(status)
          : mode === "baseline" || mode === "curl"
            ? !r?.matched
            : status !== "passed")
      )
        issues.push(key);
      if (!baseline) results[key] = status;
      const base = r?.file.slice(0, -11);
      const links = r
        ? "[JSON](" +
          r.file +
          ") [日志](" +
          base +
          "raw.log)" +
          (item.screenshot ? " [截图](" + base + item.screenshot + ")" : "") +
          (mode === "baseline" || mode === "curl" || mode === "upgrade"
            ? " matched=" + !!r.matched
            : "")
        : "缺失";
      lines.push("|" + [job, mode, c.id, status, links].join("|") + "|");
    }
  }
}
const counts: Record<string, number> = {};
for (const s of Object.values(results)) counts[s] = (counts[s] ?? 0) + 1;
lines.splice(
  4,
  0,
  "普通回归按任务和编号合计 " +
    Object.keys(results).length +
    " 项，包含不同后端重复执行的检查。" +
    JSON.stringify(counts),
  "",
);
writeFileSync(join(dir, "matrix.md"), lines.join("\n") + "\n");
writeFileSync(
  join(dir, "matrix.json"),
  JSON.stringify({ revision, run, counts, results, issues }, null, 2),
);
console.log({ revision, run, counts, issues });
if (issues.length) process.exitCode = 1;
