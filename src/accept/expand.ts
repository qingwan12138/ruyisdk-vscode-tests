import { z } from "zod";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { join } from "node:path";
import { readJson, sha, checkText, releaseInput } from "../planner/input";
import { request } from "../planner/plan";
import { runStage, save } from "../planner/run";
import { codex } from "../planner/codex";
import { verifyEvidence } from "../planner/verify";

const word = z.string().regex(/^[a-z][a-z0-9-]{1,31}$/);
const sample = z.strictObject({
  category: z.enum([
    "toolchain",
    "emulator",
    "board-util",
    "analyzer",
    "extra",
  ]),
  oldName: word,
  newName: word,
  miss: word,
  match: word,
});
export type Example = z.infer<typeof sample>;
const format = z.strictObject({
  backlog: z
    .array(
      z.strictObject({
        id: z.string().regex(/^S\d{3}$/),
        why: z.string().min(4).max(160),
        proof: z.string().min(4).max(200),
      }),
    )
    .max(250),
  samples: z.array(sample).length(2),
});
export function feedback(raw: unknown, ids: string[]) {
  checkText(JSON.stringify(raw));
  const out = format.parse(raw);
  assert.deepEqual(
    out.backlog.map((t) => t.id).sort(),
    [...ids].sort(),
    "遗漏、重复或擅自引入未测场景",
  );
  assert.equal(new Set(out.samples.map((t) => t.category)).size, 2);
  const values = out.samples.flatMap((t) => [t.category, t.oldName, t.newName]);
  for (const s of out.samples) {
    assert.ok(s.oldName.includes(s.match) && s.oldName !== s.match);
    assert.ok(!s.category.includes(s.match) && !s.newName.includes(s.match));
    assert.ok(
      values.every((v) => !v.includes(s.miss)),
      "未命中词并非全局无匹配",
    );
  }
  return out;
}
export const file = "docs/p3-6/expansion.json";
export function approved() {
  const root = join(__dirname, "../..");
  const snapshot = readJson(join(root, file)) as any;
  const design = readJson(
    join(root, "docs/p3-2/0.1.9-beta.1/evidence.json"),
  ) as any;
  assert.equal(snapshot.target, design.plan.release.target);
  const rows = feedback(
    { backlog: snapshot.plan.backlog, samples: snapshot.plan.samples },
    snapshot.ids,
  );
  const permitted = new Set(design.plan.scenarios.map((s: any) => s.id));
  assert.ok(
    new Set(snapshot.ids).size === snapshot.ids.length &&
      snapshot.ids.every((s: string) => permitted.has(s)),
  );
  assert.ok(["S043", "S044", "S046"].every((s) => snapshot.ids.includes(s)));
  assert.equal(snapshot.plan.executable, false);
  assert.equal(snapshot.plan.testsExecuted, 0);
  assert.equal(snapshot.sampleHash, sha(JSON.stringify(rows.samples)));
  return rows;
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      provider: { type: "string", default: "disabled" },
      changes: { type: "string" },
      report: { type: "string", default: "reports/p3-final/report.json" },
      verify: { type: "boolean" },
    },
  });
  if (v.verify) {
    console.log("候选输入检查", approved().samples.length, "组，无模型请求");
    return;
  }
  if (!v.changes || !["disabled", "codex-cli"].includes(v.provider))
    throw Error("请指定 --changes 文件及本地规划提供方");
  const input = releaseInput(readJson(v.changes));
  const reference = readJson("docs/p3-2/0.1.9-beta.1/evidence.json") as any;
  verifyEvidence(reference, input);
  const summary = readJson(v.report) as import("./run").Acceptance;
  // Rebuild all prior observations. No log, screenshot, path or free-form report content enters the prompt.
  const original = await (
    await import("./run.js")
  ).accept(
    summary.matrix.run,
    summary.batches
      .filter((x) => x.group === "core")
      .map((x) => x.run)
      .join(","),
    summary.chain.map((x) => x.run).join(","),
    true,
    summary.batches
      .filter((x) => x.group === "gaps")
      .map((x) => x.run)
      .join(",") || undefined,
    summary.wizards.map((x) => x.run).join(",") || undefined,
    summary.batches
      .filter((x) => x.group === "edges")
      .map((x) => x.run)
      .join(",") || undefined,
    summary.index?.map((x) => x.run).join(",") || undefined,
    summary.mac?.map((x) => x.run).join(",") || undefined,
  );
  assert.deepEqual(
    original.scenarios.map((t) => [t.id, t.status]),
    summary.scenarios.map((t) => [t.id, t.status]),
  );
  const ids = original.scenarios
    .filter((t) => t.status === "gap")
    .map((t) => t.id);
  if (!["S043", "S044", "S046"].every((x) => ids.includes(x)))
    throw Error("当前缺口不适用搜索与缓存样本，不重复补测");
  const gaps = reference.plan.scenarios.filter((s: any) => ids.includes(s.id));
  const searchDiff = input.data.changes.filter((t) =>
    /\/packages\/package(-tree\.provider|\.service)\.ts$/.test(t.path),
  );
  assert.equal(searchDiff.length, 2);
  const query = request(
    [
      "根据已核实的证据重新规划补测，gap 列表每个编号只出现一次，按优先级从高到低排列。why 简要说明独特风险，proof 给出还缺的一条独立证据。不得把失败改为通过或删除不能执行的项。",
      "再为 S043、S044、S046 设计两组可以共用的索引变更数据，样本必须独立，category 不同。每组 oldName 在更新后由 newName 替换。match 是 oldName 的严格子串，不能出现在 category 或 newName。miss 不能是任一组的分类、旧名称、新名称的子串。全部值仅用小写 ASCII 字母、数字、连字符，以字母开头，长度 2 到 32。请有意区分部分匹配和类别匹配。只给样本，不给代码。",
    ].join("\n"),
    {
      gap: gaps,
      evidence: original.scenarios
        .filter((s) => s.status !== "gap")
        .map((s) => [s.id, s.status]),
      searchDiff,
    },
    format,
  );
  console.log(
    "核实",
    original.scenarios.length,
    "个场景，待补测",
    ids.length,
    "项",
  );
  if (v.provider === "disabled") return;
  if (process.env.CI || process.env.GITHUB_ACTIONS)
    throw Error("仅允许本机调用");
  const root = "reports/p3-feedback";
  const result = await runStage(root, "audit", codex, query, (value) =>
    feedback(value, ids),
  );
  const path = join(root, result.plan.promptHash + ".json");
  save(path, {
    target: reference.plan.release.target,
    matrix: original.matrix.run,
    prior: original.chain.map((x) => x.run),
    ids,
    sampleHash: sha(JSON.stringify(result.plan.samples)),
    plan: result.plan,
  });
  console.log(
    path,
    result.plan.usage,
    result.reused ? "已验证缓存" : "已生成待审输入",
  );
}
if (require.main === module)
  main().catch((e) => {
    console.error(
      e instanceof Error ? e.message.slice(0, 240) : "补测规划错误",
    );
    process.exitCode = 2;
  });
