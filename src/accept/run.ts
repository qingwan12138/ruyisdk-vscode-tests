import { join } from "node:path";
import { parseArgs } from "node:util";
import assert from "node:assert/strict";
import fs from "node:fs";
import { save } from "../planner/run";
import { count } from "./data";
import { macRecheck } from "./mac";
import { approved } from "./expand";
import {
  author,
  cycles,
  coverage,
  fixed,
  ids,
  sources,
  wizardBatch,
} from "./evidence";

export async function accept(
  matrix: string,
  inputs: string,
  events: string,
  offline: boolean,
  gaps?: string,
  controls?: string,
  edges?: string,
  index?: string,
  mac?: string,
) {
  const main = await fixed(ids(matrix)[0], offline);
  const testBatches: Awaited<ReturnType<typeof sources>>[] = [];
  for (const id of ids(inputs)) testBatches.push(await sources(id, offline));
  const series = await cycles(ids(events), offline),
    generated = author();
  assert.equal(ids(matrix).length, 1);
  for (const item of [main, ...testBatches]) {
    assert.equal(
      item.ctx.commit,
      series.commit,
      "完整矩阵和源码专项须在同一提交",
    );
    assert.equal(item.ctx.branch, series.branch, "禁止混用分支");
  }
  const extras: typeof testBatches = [];
  for (const id of gaps ? ids(gaps) : []) {
    const t = await sources(id, offline, true);
    assert.equal(t.ctx.branch, series.branch);
    if (extras.length)
      assert.equal(
        t.ctx.commit,
        extras[0].ctx.commit,
        "同组增量复验须在同一提交",
      );
    extras.push(t);
  }
  testBatches.push(...extras);
  const follow: typeof testBatches = [];
  for (const id of edges ? ids(edges) : []) {
    const t = await sources(id, offline, false, true);
    assert.equal(t.ctx.branch, series.branch);
    if (follow.length)
      assert.equal(
        t.ctx.commit,
        follow[0].ctx.commit,
        "同组二轮补测须在同一提交",
      );
    follow.push(t);
  }
  testBatches.push(...follow);
  const side = mac ? macRecheck(ids(mac)) : [];
  if (mac) assert.equal(main.run, "51888510757", "仅允许对照原始未执行批次");
  const ui: Awaited<ReturnType<typeof wizardBatch>>[] = [];
  for (const id of controls ? ids(controls) : []) {
    const b = await wizardBatch(id, offline);
    assert.equal(b.ctx.branch, series.branch);
    if (ui.length)
      assert.ok(
        BigInt(id) > BigInt(ui.at(-1)!.run),
        "向导批次须按首轮到复验的顺序提供",
      );
    ui.push(b);
  }
  const indexRuns: typeof ui = [];
  for (const id of index ? ids(index) : []) {
    const b = await wizardBatch(id, offline, true);
    assert.equal(b.ctx.branch, series.branch);
    if (indexRuns.length) {
      assert.equal(b.ctx.commit, indexRuns[0].ctx.commit);
      assert.ok(BigInt(id) > BigInt(indexRuns.at(-1)!.run));
    }
    indexRuns.push(b);
  }
  const scenarios = coverage(series, testBatches, generated, [
    ...ui,
    ...indexRuns,
  ]);
  assert.equal(scenarios.length, 82);
  assert.equal(new Set(scenarios.map((s) => s.id)).size, 82);
  const decided = scenarios.filter(
    (r) => r.status === "failed" || r.status === "passed",
  );
  const sample = series.assessments.map((r) => ({
    run: r.context.run,
    stop: r.stop,
    summary: r.summary,
    tally: r.tally,
    findings: r.findings.length,
    records: r.records.map((t) => ({
      recipe: t.slot.job.recipe,
      status: t.status,
      reason: t.slot.reason,
      signature: t.signature,
      slot: t.slot.id,
      cli: t.slot.job.cli,
    })),
  }));
  const agreement = [...new Set(testBatches.map((t) => t.group))].every(
    (group) => {
      const signatures = testBatches
        .filter((t) => t.group === group)
        .map((t) =>
          JSON.stringify(
            t.cases.map((c) => [
              c.id,
              c.variants.map((x) => [x.name, x.status]),
            ]),
          ),
        );
      return signatures.length >= 2 && new Set(signatures).size === 1;
    },
  );
  return {
    schema: 2,
    matrix: main,
    mac: side,
    index: indexRuns.map((w) => ({
      run: w.run,
      commit: w.ctx.commit,
      counts: w.counts,
    })),
    backlog: edges ? approved().backlog : [],
    generated,
    batches: testBatches.map((t) => ({
      run: t.run,
      commit: t.ctx.commit,
      group: t.group,
      counts: t.counts,
    })),
    consistent: agreement,
    wizards: ui.map((w) => ({
      run: w.run,
      commit: w.ctx.commit,
      counts: w.counts,
    })),
    chain: series.chain,
    sample,
    scenarios,
    version: series.assessments[0].release,
    branch: series.branch,
    commit: series.commit,
    counts: {
      ...count(decided),
      catalog: scenarios.length,
      partial: scenarios.filter((r) => r.status === "insufficient").length,
      gap: scenarios.filter((r) => r.status === "gap").length,
    },
  };
}
export type Acceptance = Awaited<ReturnType<typeof accept>>;
const link = (id: string) =>
  "[" +
  id +
  "](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/" +
  id +
  ")";
export function markdown(a: Acceptance) {
  const labels: Record<string, string> = {
    passed: "断言满足",
    failed: "断言失败",
    gap: "待补测",
    insufficient: "证据不足",
  };
  const txt = (s: string) =>
    s
      .replaceAll("\\", "\\\\")
      .replaceAll("|", "\\|")
      .replace(/[<>\[\]\r\n]/g, " ");
  const t = a.matrix.all,
    h = a.matrix.history;
  return [
    "# P3 验收摘要",
    "",
    "[交互看板](index.html) · [结构化依据](report.json) · [固定回归 " +
      a.matrix.run +
      "](../p3-actions/" +
      a.matrix.run +
      "/p2-preview/index.html)",
    "",
    "测试提交 " +
      a.commit +
      "，开发分支 " +
      txt(a.branch) +
      "。真实固定矩阵、增加的测试路径、源码输入和故障演练各自计数。",
    "",
    "## 固定矩阵",
    "",
    "Actions " +
      link(a.matrix.run) +
      " 计划 " +
      t.total +
      " 次，通过 " +
      t.passed +
      "，断言失败 " +
      t.failed +
      "，阻塞 " +
      t.blocked +
      "，环境异常 " +
      t.environment +
      "，脚本错误 " +
      t.script +
      "，未执行 " +
      t["not-run"] +
      "。历史对照符合预期 " +
      h.matched +
      "/" +
      h.total +
      "。",
    "",
    ...a.mac.map(
      (w) =>
        "- macOS 独立补测 " +
        w.cli +
        " · " +
        link(w.run) +
        " · " +
        w.commit.slice(0, 9) +
        "，通过 " +
        w.counts.passed +
        "/" +
        w.counts.total +
        "，失败 " +
        w.counts.failed +
        "，阻塞 " +
        w.counts.blocked +
        "，其他 " +
        (w.counts.total -
          w.counts.passed -
          w.counts.failed -
          w.counts.blocked) +
        "。保留首轮未执行。",
    ),
    "",
    "## 规划到执行",
    "",
    "规划 " +
      a.counts.catalog +
      " 个场景，其中 " +
      a.counts.total +
      " 个至少有一个相关检查得到业务判定。已测范围内 " +
      a.counts.passed +
      " 个满足所测断言，" +
      a.counts.failed +
      " 个出现断言失败，另有 " +
      a.counts.partial +
      " 个证据不足和 " +
      a.counts.gap +
      " 个未安排增量执行。关联证据不代表整个场景验收通过。",
    "",
    ...a.sample.map(
      (r) =>
        "- 真实 UI " +
        link(r.run) +
        "。首轮 " +
        r.summary.first.passed +
        " 通过、" +
        r.summary.first.failed +
        " 断言失败。补测及对照 " +
        r.summary.supplement.passed +
        " 通过、" +
        r.summary.supplement.failed +
        " 断言失败。详见对应批次报告。",
    ),
    ...a.batches.map(
      (b) =>
        "- " +
        (b.group === "edges"
          ? "二轮补测"
          : b.group === "gaps"
            ? "宿主补测"
            : "源码专项") +
        " " +
        b.commit.slice(0, 9) +
        " " +
        link(b.run) +
        "。" +
        b.counts.pass +
        " 通过，" +
        b.counts.fail +
        " 断言失败。工具与受控输入分列。",
    ),
    ...a.index.map(
      (w) =>
        "- 真实 VSIX 索引刷新加模拟 CLI " +
        link(w.run) +
        "，通过 " +
        w.counts.passed +
        "，断言失败 " +
        w.counts.failed +
        "，其他 " +
        (w.counts.total - w.counts.passed - w.counts.failed) +
        "。",
    ),
    ...a.wizards.map(
      (w) =>
        "- 真实 VSIX 向导加模拟 CLI " +
        w.commit.slice(0, 9) +
        " " +
        link(w.run) +
        "。" +
        w.counts.passed +
        " 通过，" +
        w.counts.failed +
        " 断言失败，" +
        w.counts.script +
        " 脚本异常，" +
        w.counts.environment +
        " 环境异常，" +
        w.counts["not-run"] +
        " 未执行。",
    ),
    "- S042 [单独的生成和修复证据](../../docs/p3-6/author/README.md)使用更早的隔离分支。真实索引未通过，故障演练修复未覆盖真实结果。",
    "",
    "## 事件收讫",
    "",
    ...a.chain.map(
      (c) =>
        "- " +
        link(c.run) +
        " 派发 " +
        c.refs.length +
        " 个来源，执行 " +
        c.trials +
        " 次，去重 " +
        c.duplicates +
        " 个事件，累计收讫 " +
        c.done +
        "，待补 " +
        c.missing +
        "。",
    ),
    "",
    "## 逐项核对",
    "",
    "|场景|名称|本次证据|已测部分|",
    "|---|---|---|---|",
    ...a.scenarios.map(
      (s) =>
        "|" +
        s.id +
        "|" +
        txt(s.title) +
        "|" +
        [
          ...s.attempts.map((x) => link(x.run)),
          ...s.ui.map((x) => "UI fixture " + link(x.run)),
          ...s.checks.map((x) => x.layer + " " + link(x.run)),
          ...(s.generated
            ? ["[自主生成](../../docs/p3-6/author/README.md)"]
            : []),
        ].join(" · ") +
        "|" +
        labels[s.status] +
        "|",
    ),
    "",
    "具体动作、边界和未覆盖原因见交互看板。模型不参与业务判定。",
    "",
  ].join("\n");
}
export function render(a: Acceptance) {
  const payload = JSON.stringify(a).replace(
    /[<>&\u2028\u2029]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
  const text = fs.readFileSync("web/p3-accept.html", "utf8");
  assert.equal(text.split("/*RESULTS*/null").length, 2);
  return text.replace("/*RESULTS*/null", () => payload);
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      matrix: { type: "string" },
      sources: { type: "string" },
      gaps: { type: "string" },
      controls: { type: "string" },
      edges: { type: "string" },
      index: { type: "string" },
      mac: { type: "string" },
      cycles: { type: "string" },
      offline: { type: "boolean", default: false },
    },
  });
  if (!v.matrix || !v.sources || !v.cycles)
    throw Error(
      "请指定 --matrix 运行号 --sources 运行号[,独立复验号] --cycles 首轮号[,续跑号,去重号]",
    );
  const a = await accept(
    v.matrix,
    v.sources,
    v.cycles,
    v.offline,
    v.gaps,
    v.controls,
    v.edges,
    v.index,
    v.mac,
  );
  const path = join("reports", "p3-final");
  const md = markdown(a),
    html = render(a);
  fs.mkdirSync(path, { recursive: true });
  save(join(path, "report.json"), a);
  fs.writeFileSync(join(path, "index.html"), html);
  fs.writeFileSync(join(path, "report.md"), md);
  console.log(join(path, "index.html"), a.counts, a.matrix.all);
}
if (require.main === module)
  main().catch((e) => {
    console.error(
      e instanceof Error ? e.message.slice(0, 420) : "验收证据不完整",
    );
    process.exitCode = 2;
  });
