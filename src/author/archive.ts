import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { z } from "zod";
import { readJson } from "../planner/input";
import { save } from "../planner/run";
import { hash } from "../target";
import { checkSource, header, induce } from "./guard";
import { assertCandidates } from "./integrity";
import { inspect, repository } from "./evidence";
import { spec } from "./entry";

type Row = ReturnType<typeof inspect>;
const web = "https://github.com/" + repository;
const badge = {
  live: "当前真实索引",
  "editor-added": "新增 editor 的提交",
  "before-editor": "上一个索引提交",
};
const status: Record<string, string> = {
  passed: "通过",
  failed: "业务断言失败",
  script: "脚本错误",
  environment: "环境异常",
  blocked: "前置阻塞",
  "not-run": "未执行",
};
const lane = (x: Row) =>
  x.lane === "drill"
    ? x.reason === "repair"
      ? "演练修复复测"
      : "故障演练"
    : x.reason === "repeat"
      ? "独立复验"
      : x.reason === "retry"
        ? "环境重试"
        : x.index === "live"
          ? "真实首轮"
          : "真实对照";
const firstLine = (s: string) =>
  s
    .split("\n")[0]
    .replace(/[<>@\[\]|\x60]/g, " ")
    .slice(0, 165);
const uri = (r: Row) => web + "/actions/runs/" + r.run;
const plain = (s: any) => JSON.parse(JSON.stringify(s));
export function buildArchive(base: string) {
  assert.match(base, /^[a-f0-9]{40}$/);
  const dir = join("reports/p3-author", base);
  const state = readJson(join(dir, "state.json")) as any;
  assert.equal(state.base, base);
  assert.equal(state.branch, "codex/p3-s042-" + base.slice(0, 12));
  assert.ok(state.stop && !state.pending && !state.run);
  const records = state.results as Row[];
  assert.ok(records.length > 0 && records.length <= 12);
  assert.equal(state.position, records.length);
  assert.equal(new Set(records.map((r) => r.run)).size, records.length);
  const original = readJson(join(dir, "author.json")) as any;
  const frozen = readJson("docs/p3-6/author/original.json") as any;
  const audit = checkSource(frozen.typescript);
  assert.equal(original.typescript, frozen.typescript);
  assert.equal(original.sourceHash, audit.codeHash);
  assert.equal(original.provider, "codex-cli");
  const report = join(dir, "summary");
  fs.mkdirSync(report, { recursive: true });
  save(join(report, "original.json"), original);
  let code = original.typescript;
  const trials = records.map((r, i) => {
    const specRow = spec.parse({
      base,
      commit: r.commit,
      source: r.source,
      business: audit.businessHash,
      assertions: audit.assertionHash,
      lane: r.lane,
      reason: r.reason,
      index: r.index,
      round: r.round,
    });
    const label = [i, r.index, r.lane, r.round, r.reason].join("-");
    const root = join(dir, label),
      path = join(root, "artifacts"),
      output = join(report, String(i));
    const verdict = readJson(join(root, "verdict.json")) as any;
    assert.match(r.run, /^[1-9]\d+$/);
    const receipt = inspect(
      path,
      specRow,
      state.branch,
      r.run,
      r.status === "passed" ? "success" : "failure",
    );
    assert.deepEqual(plain(receipt), r, "检测到判定或附件被修改");
    assert.equal(verdict.run, r.run);
    assert.equal(verdict.status, r.status);
    const script = fs
      .readFileSync(join(path, "candidate.ts"), "utf8")
      .slice(header.length);
    if (r.reason === "repair") {
      const prior = records[i - 1];
      assert.ok(
        prior.eligibleLocator &&
          prior.status === "script" &&
          prior.round + 1 === r.round &&
          prior.lane === r.lane &&
          prior.index === r.index,
      );
      const previous = join(
        dir,
        [i - 1, prior.index, prior.lane, prior.round, prior.reason].join("-"),
      );
      const reply = readJson(join(previous, "repair.json"));
      assertCandidates(frozen.typescript, code, script, reply);
      save(join(report, String(i - 1), "repair.json"), reply);
    } else if (r.lane === "drill" && r.reason === "first") {
      assert.ok(
        records[i - 1]?.status === "passed" &&
          records[i - 1].lane === "original" &&
          records[i - 1].index === r.index,
      );
      assert.equal(script, induce(code));
    } else assert.equal(script, code);
    code = script;
    const files = join(path, r.folder);
    fs.mkdirSync(output, { recursive: true });
    for (const f of ["candidate.ts", "patch.json", "candidate.patch"])
      fs.copyFileSync(join(path, f), join(output, f));
    if (fs.existsSync(join(root, "change.patch"))) {
      const patch = fs.readFileSync(join(root, "change.patch"), "utf8");
      assert.ok(
        patch.startsWith(
          "diff --git a/src/generated/s042.ts b/src/generated/s042.ts",
        ),
      );
      fs.copyFileSync(join(root, "change.patch"), join(output, "change.patch"));
    }
    const names = Object.keys(r.hashes).filter(
      (f) =>
        /^[\w.+-]+\.png$/.test(f) ||
        ["cli-index.json", "real-index.json", "observations.json"].includes(f),
    );
    for (const name of names)
      fs.copyFileSync(join(files, name), join(output, name));
    const screenshots = names.filter((n) => n.endsWith(".png"));
    const info = {
      ...receipt,
      verdict: verdict.next,
      screenshots,
      label: lane(r),
      indexLabel: badge[r.index],
      statusLabel: status[r.status],
      locators: checkSource(code).locators,
      actions: uri(r),
      logs: hash(join(root, "actions.log")),
      hasChange: fs.existsSync(join(output, "change.patch")),
      hasIndex: names.includes("cli-index.json"),
    };
    save(join(output, "verdict.json"), info);
    return info;
  });
  const live = trials.filter(
    (t) => t.index === "live" && t.lane === "original",
  );
  const repairs = trials.filter((t) => t.reason === "repair");
  const draft = trials.find(
    (t) => t.reason === "repeat" && t.index === "live" && t.lane === "original",
  );
  if (draft) {
    const old = join(
      dir,
      [
        trials.indexOf(draft),
        draft.index,
        draft.lane,
        draft.round,
        draft.reason,
      ].join("-"),
    );
    if (fs.existsSync(join(old, "issue-review.json")))
      fs.copyFileSync(
        join(old, "issue-review.json"),
        join(report, "issue-review.json"),
      );
  }
  const data = {
    base,
    branch: state.branch,
    outcome: state.stop,
    scenario: "S042",
    business: audit.businessHash,
    assertions: audit.assertionHash,
    count: audit.assertions.length,
    original: original.sourceHash,
    usage: original.usage,
    client: original.client,
    live: live.map((t) => t.status),
    repairs: repairs.length,
    trials,
  };
  return { data, report };
}

export function archiveAuthor(base: string) {
  const { data, report } = buildArchive(base);
  const { trials } = data;
  const rows = trials.map((t, i) =>
    [
      t.label,
      t.indexLabel +
        " [" +
        (t.revision ?? "无").slice(0, 8) +
        "](https://github.com/ruyisdk/packages-index/commit/" +
        t.revision +
        ")",
      "[" + t.run + "](" + t.actions + ")",
      t.statusLabel,
      t.passed + " / " + t.assertionCount + "（执行 " + t.performed + "）",
      "[源码](" +
        i +
        "/candidate.ts) · [摘要](" +
        i +
        "/verdict.json)" +
        (t.hasChange ? " · [差异](" + i + "/change.patch)" : ""),
      t.screenshots
        .map(
          (name) => "[" + name.split(".png")[0] + "](" + i + "/" + name + ")",
        )
        .join(" · ") || "无截图",
    ].join("|"),
  );
  const md = [
    "# P3 自主编写与复测 · S042",
    "",
    "[可交互看板](index.html) · [原始模型输出](original.json) · [审计记录](report.json) · [受信分支提交](" +
      web +
      "/commit/" +
      base +
      ")",
    "",
    "插件 0.1.9-beta.1，Ruyi 0.55.0。真实 UI 使用 Ubuntu 24.04、VS Code 1.149.0、ExTester 和 Xvfb。当前索引、历史对照及定位器故障演练分开核算。",
    "",
    "|试验|官方索引|Actions|判定|模型断言满足 / 计划|证据|界面截图|",
    "|---|---|---|---|---|---|---|",
    ...rows.map((row) => "|" + row + "|"),
    "",
    "## 结果与边界",
    "",
    ...trials.map(
      (x, i) =>
        "- " +
        x.label +
        " [" +
        x.run +
        "](" +
        x.actions +
        ") · " +
        (x.editor
          ? "独立核验发现 editor/ruyisdk-ide 仅在 CLI 中存在。"
          : firstLine(x.error) || x.statusLabel) +
        (x.eligibleLocator && trials[i + 1]?.reason === "repair"
          ? " [本机 Codex CLI 修复依据](" + i + "/repair.json)"
          : ""),
    ),
    "",
    "模型断言全部满足时，仍需通过独立的 CLI 与 UI 一致性检查。故障演练只验证脚本归因和修复，不进入业务通过率。当前索引首轮和复验保留各自的判定。",
    "",
    "- 业务逻辑摘要 " + data.business,
    "- 断言摘要 " + data.assertions,
    "- 所有待审材料只供本地核对，未自动发布。",
  ].join("\n");
  save(join(report, "report.json"), data);
  fs.writeFileSync(join(report, "README.md"), md + "\n");
  const template = fs.readFileSync("web/p3-author.html", "utf8");
  fs.writeFileSync(
    join(report, "index.html"),
    template.replace("/*AUDIT*/null", () =>
      JSON.stringify(data).replace(
        /[<>&\u2028\u2029]/g,
        (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
      ),
    ),
  );
  return report;
}
if (require.main === module) {
  const { values: v } = parseArgs({ options: { base: { type: "string" } } });
  console.log(archiveAuthor(v.base ?? ""));
}
