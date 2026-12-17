import { classify } from "./analyze";
import { signatureNumber } from "./publish";
import { limited } from "./limits";
import { summarize } from "./manual";
import { draft } from "./draft";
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
for (const r of reports) {
  if (r.job.startsWith("real-offline-")) {
    assert.ok(
      r.backend === "real" &&
        r.mode === "offline" &&
        r.cases.length === 1 &&
        r.job === "real-offline-" + r.cases[0].id,
      "离线任务与报告不一致",
    );
    r.job = "real-offline";
  }
  if (!r.job.startsWith("network-")) continue;
  assert.ok(
    r.cases.length === 1 &&
      r.job === "network-" + r.cases[0].id + "-" + r.attempt,
  );
  r.job = r.backend + "-" + r.mode;
}
assert.ok(reports.length, "未找到报告");
const { revision, run } = reports[0];
assert.ok(revision && run);
assert.ok(
  reports.every((r) => r.revision === revision && r.run === run),
  "混入不同提交或批次",
);
const url = "https://github.com/qingwan12138/ruyisdk-vscode-tests";
const lines = [
  "# 单次矩阵验收记录",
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
const reportProblems = reports
  .filter((r) => r.cleanupError || r.failureKind || r.error)
  .map((r) => ({ file: r.file, kind: r.failureKind ?? "environment" }));
const history: Record<string, boolean> = {};
const issues: string[] = [];
const notes: string[] = [];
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
      const status =
        matched.length > 1 ||
        (r &&
          (r.backend !== backend ||
            r.cases.filter((v: any) => v.id === c.id).length !== 1))
          ? "invalid"
          : (item?.status ?? "not-run");
      const key = job + "/" + mode + "/" + c.id;
      if (
        matched.length !== 1 ||
        r?.cleanupError ||
        r?.backend !== backend ||
        status === "invalid" ||
        (mode === "upgrade"
          ? !r?.matched || !["passed", "known-limit"].includes(status)
          : mode === "baseline" || mode === "curl"
            ? !r?.matched
            : status !== "passed")
      )
        issues.push(key);
      if (!baseline) {
        results[key] = status;
        if (
          limited(c.id, status, item?.error ?? "", item?.actual?.upstream ?? "")
        ) {
          notes.push(
            key +
              " · 插件查询 GitHub Releases 时被限流，第 " +
              r.attempt +
              " 次尝试仍阻塞。" +
              (c.id === "SDK-CHANNELS" && !item.actual?.secondary
                ? "当前使用 PyPI 0.54.0，尚未切换到官方二进制。"
                : ""),
          );
        }
        if (status === "failed" && !signatureNumber(classify(item)))
          draft(dir, r.file, r, item, url + "/actions/runs/" + run);
      } else history[key] = !issues.includes(key);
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

const windows: Record<string, string> = {};
for (const path of process.argv.slice(3)) {
  const r = JSON.parse(readFileSync(path, "utf8"));
  const c = r.cases[0],
    route = c.actual?.route ?? "cli";
  assert.ok(
    r.platform === "win32" &&
      r.revision === revision &&
      r.mode === "upgrade" &&
      r.backend === "fixture" &&
      c.id === "SDK-13" &&
      ["cli", "toast", "banner"].includes(route) &&
      !(route in windows),
    "Windows 升级报告不匹配或重复",
  );
  windows[route] =
    r.matched && !r.cleanupError && !r.failureKind ? c.status : "invalid";
}
const manual = summarize(
  {
    ...results,
    "upgrade/upgrade/SDK-13": history["upgrade/upgrade/SDK-13"]
      ? "passed"
      : "invalid",
  },
  Object.values(windows),
);
lines.push(
  "",
  "## 手测映射",
  "",
  "同一编号要求所有普通后端均通过。SDK-13 还需同提交的 Windows 三条路径。历史缺陷对照不参与普通计数。",
  "",
  JSON.stringify(manual.counts),
  "",
  "Windows " + JSON.stringify(windows),
  "",
  "|手测|结果|关联检查|",
  "|---|---|---|",
  ...manual.rows.map(
    (v) => "|" + v.id + "|" + v.result + "|" + v.sources.join("、") + "|",
  ),
);
lines.splice(
  4,
  0,
  "任务级异常（单项结果另列） " +
    (reportProblems.map((p) => p.file + " " + p.kind).join("、") || "无"),
  "",
  ...notes,
  "",
  "需要复核的检查 " + (issues.join("、") || "无"),
  "",
);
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
  JSON.stringify(
    {
      revision,
      run,
      counts,
      results,
      issues,
      notes,
      reportProblems,
      history,
      windows,
      manual,
    },
    null,
    2,
  ),
);
console.log({ revision, run, counts, issues });
if (
  issues.length ||
  reportProblems.length ||
  Object.values(windows).includes("invalid")
)
  process.exitCode = 1;
