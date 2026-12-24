import fs from "node:fs";
import assert from "node:assert/strict";
import { join, dirname, basename } from "node:path";
import { classify, hasWlink } from "./analyze";
import { reviewAction, signatureNumber, matchIssues } from "./publish";
import { ancestry, fixes } from "./fixes";
import { formatDraft } from "./draft";
import { trend } from "./trend";
import { depthPlan } from "./depthPlan";

type Plan = ReturnType<typeof depthPlan>;
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
const output = "reports/depth";
const actions =
  "https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/";
const upstream = "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/";
type Target = {
  ext: string;
  cli: string;
  platform: string;
  artifact: string;
  mode: string;
  id: string;
};
export function schedule(plan: Plan, ids: string[]) {
  const jobs: Target[] = [];
  for (const pair of plan.pairs) {
    const cases = ["HOST", "PKG-271", "CLI-PKG", "PKG-04"];
    if (pair.profile === "extended") cases.push("SDK-DOWNLOAD", "VENV-03");
    for (const platform of pair.distro === "all"
      ? ids.filter((x) => !x.startsWith("macos"))
      : [pair.distro]) {
      for (const id of cases)
        jobs.push({
          ext: pair.ext,
          cli: pair.ruyi,
          platform,
          artifact: pair.prefix + "linux-" + platform,
          id,
          mode: id === "HOST" ? "host" : id === "CLI-PKG" ? "cli" : "ui",
        });
    }
  }
  for (const c of plan.edge)
    jobs.push({
      ...c,
      ext: plan.version,
      cli: plan.cli,
      platform: "ubuntu-24.04",
      artifact: "edge-" + c.id,
    });
  return jobs;
}
export function verified(t: Target, r: any, run: string, revision: string) {
  return (
    r.run === run &&
    r.revision === revision &&
    r.platform === "linux" &&
    r.arch === (t.platform.endsWith("arm64") ? "arm64" : "x64") &&
    r.requested?.version === t.ext &&
    r.mode === t.mode &&
    r.backend === "real" &&
    r.ruyi?.version === t.cli &&
    (t.mode === "cli" || r.version === t.ext) &&
    r.cases.length === 1 &&
    r.cases[0].id === t.id
  );
}
type Snapshot = { run: string; states: Record<string, string> };
const key = (t: Target) => [t.platform, t.ext, t.cli, t.mode, t.id].join("/");
export function historyFor(run: string, history: Snapshot[], k: string) {
  return Array.from(
    new Map(
      history
        .filter((h) => Number(h.run) < Number(run) && h.states[k])
        .map((h) => [h.run, h]),
    ).values(),
  )
    .sort((a, b) => Number(b.run) - Number(a.run))
    .map((h) => h.states[k]);
}
function collect(t: Target, run: string, sha: string) {
  const folder = join("collected", t.artifact);
  const files = fs.existsSync(folder)
    ? fs.globSync("*/report.json", { cwd: folder })
    : [];
  const found = files
    .map((file) => ({ file, r: read(join(folder, file)) }))
    .filter(({ r }) => r.cases?.some((c: any) => c.id === t.id));
  const { file, r } = found[0] ?? {};
  if (found.length !== 1 || !verified(t, r, run, sha))
    return {
      status: "unverified",
      reason:
        found.length === 1
          ? "批次、架构、版本或模式不符"
          : "匹配的报告数 " + found.length,
    };
  const c = r.cases[0];
  const status =
    c.status === "passed" && r.exitCode !== 0 ? "environment" : c.status;
  const reason = classify({ ...c, status }, "", hasWlink(file, folder));
  return { status, reason, c, r, path: join(folder, file) };
}
function main() {
  const [run, sha, version, reference, cli, alternate] = process.argv.slice(2);
  assert(/^\d+$/.test(run) && /^[a-f0-9]{40}$/.test(sha));
  const plan = depthPlan(version, reference, cli, alternate);
  const jobs = schedule(
    plan,
    read("compat/linux.json").map((x: any) => x.id),
  );
  const idx = "reports/issues.jsonl";
  const issues = fs.existsSync(idx)
    ? fs
        .readFileSync(idx, "utf8")
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((s) => JSON.parse(s))
    : [];
  const history: Snapshot[] = fs.existsSync("prior/history.json")
    ? read("prior/history.json")
    : [];
  const states: Record<string, string> = {};
  fs.mkdirSync(output, { recursive: true });
  const groups = new Map<string, string[]>();
  const rows = jobs.map((t) => {
    const { status, reason, c, r, path } = collect(t, run, sha);
    const k = key(t);
    states[k] = status;
    const stability = trend([status, ...historyFor(run, history, k)]);
    const n = signatureNumber(reason);
    const candidates =
      status === "failed"
        ? matchIssues(reason, issues).map((i) => i.number)
        : [];
    const action =
      status !== "failed"
        ? ""
        : !issues.length || (n && !issues.some((i) => i.number === n))
          ? "unknown"
          : reviewAction(
              reason,
              issues,
              n &&
                fixes[n] &&
                issues.find((i) => i.number === n)?.state === "closed"
                ? ancestry(fixes[n], t.ext)
                : "unknown",
            );
    let draft = "";
    if (action === "new" || action === "recheck") {
      draft = (n ? "check-" + n : t.id) + "-" + t.ext + "-" + t.cli + ".md";
      const prior = groups.get(draft);
      const evidence = [
        t.platform,
        t.artifact,
        path?.split(/[\\/]/).slice(-2).join("/"),
      ].join(" · ");
      let shot = "";
      if (c?.screenshot && path && /^[\w.-]+\.png$/i.test(c.screenshot)) {
        const src = join(dirname(path), basename(c.screenshot));
        if (fs.existsSync(src)) {
          const file = t.artifact + "-" + t.id + ".png";
          fs.copyFileSync(src, join(output, file));
          shot = "![现场](" + file + ")";
        }
      }
      if (prior) prior.push(evidence, shot);
      else
        groups.set(draft, [
          formatDraft(
            { ...r, platform: t.platform, source: t.ext },
            c,
            actions + run,
            shot,
            "待人工核对。" + (n ? "复核 #" + n : "") + evidence,
          ),
        ]);
    }
    return {
      ...t,
      status,
      reason,
      stability,
      action,
      candidates,
      draft,
      issue: n ? upstream + n : "",
    };
  });

  for (const [file, blocks] of groups)
    fs.writeFileSync(join(output, file), blocks.join("\n\n"));
  const snapshots = [{ run, states }, ...history.filter((h) => h.run !== run)]
    .sort((a, b) => Number(b.run) - Number(a.run))
    .slice(0, 40);
  const json = (path: string, data: unknown) =>
    fs.writeFileSync(
      join(output, path + ".json"),
      JSON.stringify(data, null, 2),
    );
  json("history", snapshots);
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
  json("results", { run, sha, plan, counts, rows });
  const label: Record<string, string> = {
    linked: "已关联",
    historical: "历史对照",
    unknown: "待核实",
    new: "审核草稿",
    recheck: "疑似复发",
  };
  const common = ["HOST", "PKG-271", "CLI-PKG", "PKG-04"];
  const ratio = (items: typeof rows) =>
    items.filter((i) => i.status === "passed").length + "/" + items.length;
  const md = [
    "# 跨平台与版本交叉验收",
    "[原始运行](" + actions + run + ") · " + sha + "\n",
    rows.length +
      " 项 · " +
      Object.entries(counts)
        .map(([s, n]) => s + " " + n)
        .join(" · ") +
      " · " +
      groups.size +
      " 份待审核草稿",
    issues.length
      ? "已读取上游 Issue，匹配结果仅供审核。"
      : "上游索引缺失，停止生成新草稿。",
    "稳定性按同平台、插件、CLI、模式和用例的最近十个独立批次计算。变化不等于脚本不稳定。CLI-PKG 仅测试 CLI。",

    "",
    "## Ubuntu 24.04 相同四项对照",
    "仅比较共同用例，主组合的数据来自扩展组。下表不重复计入总数。",
    "",
    "|插件|Ruyi|" + common.join("|") + "|通过|",
    "|---|---|---|---|---|---|---|",
    ...plan.pairs.map((p) => {
      const items = rows.filter(
        (r) =>
          r.platform === "ubuntu-24.04" &&
          r.artifact.startsWith(p.prefix) &&
          common.includes(r.id),
      );
      assert.equal(items.length, 4);
      return (
        "|" +
        [
          p.ext,
          p.ruyi,
          ...common.map((id) => items.find((r) => r.id === id)!.status),
          ratio(items),
        ].join("|") +
        "|"
      );
    }),
    "",
    "## 主组合各环境",
    "",
    "|环境|通过|未通过项|",
    "|---|---|---|",
    ...[
      ...new Set(
        rows
          .filter((r) => r.artifact.startsWith(plan.pairs[0].prefix))
          .map((r) => r.platform),
      ),
    ].map((name) => {
      const items = rows.filter(
        (r) =>
          r.platform === name && r.artifact.startsWith(plan.pairs[0].prefix),
      );
      return (
        "|" +
        [
          name,
          ratio(items),
          items
            .filter((r) => r.status !== "passed")
            .map((r) => r.id + " " + r.status)
            .join("、") || "—",
        ].join("|") +
        "|"
      );
    }),
    "",
    "## 异常和边界用例通过 " +
      ratio(rows.filter((r) => r.artifact.startsWith("edge-"))),
    "",
    "## 逐项证据",
    "",
    "|环境|插件|Ruyi|用例|结果|原因|通过/样本|趋势|审核|",
    "|---|---|---|---|---|---|---|---|---|",
    ...rows.map(
      (r) =>
        "|" +
        [
          r.platform,
          r.ext,
          r.cli,
          r.id,
          r.status,
          r.reason,
          r.stability.passes + "/" + r.stability.samples,
          r.stability.label,
          (label[r.action] || "") +
            (r.issue ? " [Issue](" + r.issue + ")" : "") +
            (r.draft ? " [草稿](" + r.draft + ")" : ""),
        ].join("|") +
        "|",
    ),
  ].join("\n");
  fs.writeFileSync(join(output, "summary.md"), md);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  console.log(counts);
  if (!issues.length || rows.some((x) => x.status === "unverified"))
    process.exitCode = 1;
}
if (require.main === module) main();
