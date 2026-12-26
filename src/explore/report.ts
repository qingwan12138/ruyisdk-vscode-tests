import fs from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { z } from "zod";
import { checkText, sha } from "../planner/input";
import { save } from "../planner/run";
import { recipes, policy } from "./protocol";
import { key, type Verified } from "./queue";
import type { Evidence } from "./ledger";
import type { Checkpoint } from "./control";
export { renderHtml } from "./view";

export const repo = "https://github.com/qingwan12138/ruyisdk-vscode-tests";
const link = (r: Evidence) => repo + "/actions/runs/" + r.run;
const business = (r: Evidence) => ["passed", "failed"].includes(r.status);
export function classify(r: Evidence, c: Evidence) {
  const a = r.slot.job,
    b = c.slot.job;
  if (
    !business(r) ||
    !business(c) ||
    !r.binary ||
    !c.binary ||
    a.host !== b.host ||
    a.platform !== b.platform ||
    a.backend !== b.backend ||
    a.recipe !== b.recipe ||
    r.revision !== c.revision ||
    !r.summary.target ||
    !r.summary.version ||
    r.summary.target !== c.summary.target ||
    r.summary.version !== c.summary.version
  )
    return "incomparable";
  if (
    a.version !== b.version &&
    a.cli === b.cli &&
    r.binary.ruyi === c.binary.ruyi &&
    r.binary.extension !== c.binary.extension
  )
    return "extension";
  if (
    a.version === b.version &&
    a.cli !== b.cli &&
    r.binary.extension === c.binary.extension &&
    r.binary.ruyi !== c.binary.ruyi
  )
    return "cli";
  return "incomparable";
}
function recheck(r: Evidence, records: Evidence[]) {
  return records.find(
    (item) =>
      ["confirm", "repeat"].includes(item.slot.reason) &&
      key(item.slot.job) === key(r.slot.job) &&
      item.slot.id !== r.slot.id,
  );
}
function repeatMatches(r: Evidence, records: Evidence[]) {
  const repeat = recheck(r, records);
  return (
    !!repeat &&
    business(r) &&
    repeat.status === r.status &&
    repeat.signature === r.signature &&
    repeat.revision === r.revision &&
    repeat.binary?.extension === r.binary?.extension &&
    repeat.binary?.ruyi === r.binary?.ruyi &&
    repeat.summary.target === r.summary.target &&
    repeat.summary.version === r.summary.version
  );
}
function cleanMarkdown(s: string) {
  return s
    .replace(/[<>\[\]\x60|@]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 430);
}
export function draftFor(r: Evidence, records: Evidence[]) {
  if (
    !["first", "missing"].includes(r.slot.reason) ||
    r.status !== "failed" ||
    !r.signature.startsWith("unclassified-") ||
    r.slot.refs.some((ref) => ref.startsWith("I")) ||
    !repeatMatches(r, records)
  )
    return null;
  const j = r.slot.job,
    rec = recipes[j.recipe];
  if (
    [
      "progress",
      "board",
      "cancel",
      "shell",
      "busy",
      "local",
      "tuple",
      "palette",
      "boardTool",
      "search",
    ].includes(j.recipe)
  )
    return null;
  return [
    "# [待人工核查] " + rec.id + " " + rec.checks,
    "## 问题描述",
    "两次隔离运行出现同一断言失败。需复查预期及上游重复项。",
    "## 测试环境",
    "Ubuntu 24.04 x86_64 · VS Code " +
      j.host +
      " · 插件 " +
      j.version +
      " · Ruyi " +
      j.cli,
    "## 复现步骤",
    ...rec.steps.map((x, i) => i + 1 + ". " + describeStep(x)),
    "## 预期结果",
    rec.checks,
    "## 实际结果",
    cleanMarkdown(r.detail),
    "## 对照测试与初步分析",
    "[首次运行](" +
      link(r) +
      ") · [独立复验](" +
      link(recheck(r, records)!) +
      ")。需排除脚本因素，暂不判定为回归。",
    "## 测试截图",
    "请在 " + r.directory + " 中审核相关截图，尚未上传。",
  ].join("\n\n");
}
function describeStep(step: string) {
  const names: Record<string, string> = {
    "install.live": "选择真实索引中未缓存的大包，发起安装并确认字节持续增长。",
    "cancel.click": "在数据传输期间单击通知中的 Cancel。",
    "cancel.notice": "记录安装终态通知和详情。",
    "process.stopped": "核对进程树退出及目录停止写入。",
    "tree.absent": "核对 CLI 和树上的未安装状态。",
    "sameVersion.retry": "在同一用户目录重装完全相同的版本。",
    "installed.verify": "核实成功通知、CLI 和侧栏。",
    "uninstall.verify": "用真实 CLI 卸载并检查结果。",
    "home.open": "进入 RuyiSDK 首页。",
    "selection.keep": "选择标题并右键，检查选区保留。",
    "menu.copy": "点击 Copy，核对系统剪贴板。",
    "paste.exact": "新建纯文本编辑器，粘贴并逐字比对。",
    "menu.readonly": "检查菜单不含剪切和粘贴。",
    "dismiss.check": "关闭菜单，尝试剪切、粘贴，核对原文和剪贴板。",
    "cards.open": "从状态栏进入新闻卡片。",
    "menu.absent": "右键单击卡片，检查是否出现无关菜单。",
    "cards.interact": "切换未读过滤并还原。",
  };
  return names[step] ?? step;
}
export function reviewData(c: Checkpoint, b: Verified) {
  assert.equal(c.context.digest, b.digest);
  const records = c.records;
  const status = (ref: string, recipe: string | null) => {
    const evidence = records.filter(
      (r) => r.slot.refs.includes(ref) && r.slot.job.recipe === recipe,
    );
    const ids = evidence.map((r) => r.slot.id);
    const primary = evidence.find((r) =>
      ["first", "missing"].includes(r.slot.reason),
    );
    const decided = evidence.find(
      (r) => business(r) && !["alternate", "baseline"].includes(r.slot.reason),
    );
    const outcome =
      !recipe || recipe === "none"
        ? "gap"
        : !primary
          ? "pending"
          : (decided?.status ?? primary.status);
    return {
      ids,
      outcome,
      first: primary?.status,
      confirmed: !!primary && repeatMatches(primary, records),
    };
  };
  const scenarios = b.scenarios.map((s) => {
    const route = b.routes.find((r) => r.id === s.id)!;
    return { ...s, ...route, ...status(s.id, route.recipe) };
  });
  const tasks = b.tasks.map((t) => ({ ...t, ...status(t.ref, t.recipe) }));
  const candidates = records
    .filter((r) => ["first", "missing"].includes(r.slot.reason) && business(r))
    .map((r) => {
      const id = recipes[r.slot.job.recipe].id;
      const draft = draftFor(r, records);
      return {
        key: key(r.slot.job),
        id,
        slot: r.slot.id,
        newAction: id.startsWith("P3-"),
        expected: recipes[r.slot.job.recipe].checks,
        steps: recipes[r.slot.job.recipe].steps.map(describeStep),
        refs: r.slot.refs,
        confirmed: repeatMatches(r, records),
        draft,
        related: r.signature.startsWith("#") ? r.signature : undefined,
      };
    });
  const comparisons = records
    .filter((r) => ["baseline", "alternate"].includes(r.slot.reason))
    .map((control) => {
      const target = records.find(
        (r) =>
          r.slot.reason === "first" &&
          r.slot.job.recipe === control.slot.job.recipe &&
          r.slot.refs.some((ref) => control.slot.refs.includes(ref)),
      );
      return {
        target: target?.slot.id,
        control: control.slot.id,
        variable: target ? classify(target, control) : "incomparable",
      };
    });
  const findings = [
    ...new Set(
      records.filter((r) => r.status === "failed").map((r) => r.signature),
    ),
  ].map((signature) => {
    const entries = records.filter((r) => r.signature === signature);
    return {
      signature,
      count: entries.length,
      confirmed: entries.some((r) => repeatMatches(r, records)),
      ids: entries.map((r) => r.slot.id),
    };
  });
  const covered = (list: { outcome: string }[]) =>
    list.filter((s) => s.outcome === "passed" || s.outcome === "failed").length;
  const tally = {
    applicable: scenarios.filter((s) => s.recipe !== "none").length,
    decided: covered(scenarios),
    issueDecided: covered(tasks),
    drafts: candidates.filter((c) => c.draft).length,
  };
  return {
    ...c,
    scenarios,
    tasks,
    tally,
    candidates,
    findings,
    comparisons,
    usage: b.usage,
    release: b.release,
    tickets: b.tickets.map(({ sections, ...t }) => ({
      ...t,
      title: sections[0].text,
    })),
  };
}
export type Report = ReturnType<typeof reviewData>;
export function recordDecision(
  report: Report,
  dir: string,
  id: string,
  decision: string,
  reason: string,
  subject = "case",
) {
  const choice = z.enum(["accept", "reject", "defer"]).parse(decision);
  const kind = z.enum(["case", "draft"]).parse(subject);
  const row = report.candidates.find((c) => c.key === id);
  if (!row || !row.newAction || (kind === "draft" && !row.draft))
    throw Error("缺少可审核候选");
  if (choice === "accept" && !row.confirmed)
    throw Error("独立复验证据不足，不能转入待入库队列");
  const note = z.string().trim().min(1).max(600).parse(reason);
  checkText(note);
  const receipt = {
    policy,
    subject: kind,
    key: id,
    decision: choice,
    reason: note,
    run: report.context.run,
    revision: report.context.revision,
    digest: report.context.digest,
    proof: sha(
      JSON.stringify(
        report.records
          .filter((r) => key(r.slot.job) === id)
          .map((r) => r.hashes),
      ),
    ),
    at: new Date().toISOString(),
  };
  fs.mkdirSync(dir, { recursive: true });
  save(join(dir, randomUUID() + ".json"), receipt);
  return receipt;
}
export function markdown(r: Report) {
  const ctx = r.context;
  const lines = [
    "# P3 真实 UI 探索验收",
    "",
    "[Actions](" +
      repo +
      "/actions/runs/" +
      ctx.run +
      ") · [测试提交](" +
      repo +
      "/commit/" +
      ctx.revision +
      ") · " +
      r.release.baseline +
      " → " +
      r.release.version,
    "",
    "首轮 " +
      Object.values(r.summary.first).reduce((i, n) => i + n, 0) +
      " 次，补测及对照 " +
      Object.values(r.summary.supplement).reduce((i, n) => i + n, 0) +
      " 次。原始结论保留。预算 " +
      ctx.limit +
      "，待执行 " +
      r.deferred.length +
      "。",
    "",
    "版本场景 " +
      r.tally.decided +
      " / " +
      r.scenarios.length +
      " 取得动作级证据，Issue 任务 " +
      r.tally.issueDecided +
      " / " +
      r.tasks.length +
      "。匹配动作只能证明实际观察到的部分，完整预期和剩余限制见明细。",
    "",
    "|检查|来源|阶段|插件 / CLI / VS Code|状态|失败特征|原始报告|",
    "|---|---|---|---|---|---|---|",
    ...r.records.map((x) =>
      [
        "",
        recipes[x.slot.job.recipe].id,
        x.slot.refs.join(" "),
        x.slot.reason,
        [x.slot.job.version, x.slot.job.cli, x.slot.job.host].join(" / "),
        x.status,
        x.signature || "—",
        "[" + x.directory + "](" + link(x) + ")",
        "",
      ].join("|"),
    ),
    "",
    "## 已有问题与待审项",
    "",
    ...r.findings.map(
      (f) =>
        "- " +
        f.signature +
        " · " +
        f.count +
        " 次，" +
        (f.confirmed ? "独立复验一致" : "需复核"),
    ),
    "",
    "未发布草稿 " +
      r.tally.drafts +
      " 份。审核记录仅写入独立文件，不会改动固定目录或发送上游。",
    "",
    "## 版本场景与缺口",
    "",
    ...r.scenarios.map(
      (x) =>
        "- **" +
        x.id +
        "** " +
        cleanMarkdown(x.title) +
        " · " +
        x.outcome +
        " · " +
        cleanMarkdown(x.limit),
    ),
    "",
    "## Issue 入口",
    "",
    ...r.tasks.map(
      (t) =>
        "- [" +
        t.ref +
        "](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/" +
        t.ref.slice(1) +
        ") " +
        cleanMarkdown(t.goal) +
        " · " +
        t.outcome +
        " · " +
        cleanMarkdown(t.gap || "核对完整操作边界"),
    ),
  ];
  return lines.join("\n") + "\n";
}
