import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { z } from "zod";
import { readJson, sha } from "../planner/input";
import { revisions } from "../source/reference";
import { bind } from "./probe";
import { validateAuthored } from "./original-author";
import {
  originalID,
  reviewedTickets,
  restoreOriginal,
  readIssueIds,
} from "./original-contract";
import type { OriginalID } from "./original-observations";

export function programs() {
  const plan = readJson("docs/p3-6/reach/issue-programs.json") as any;
  assert.equal(plan.target, revisions.target);
  assert.equal(plan.provider, "codex-cli");
  assert.equal(plan.stage, "author");
  const raw = plan.tests.map(
    ({
      id,
      sources,
      typescript,
      hypothesis,
      counterexample,
      limitation,
    }: any) => ({
      id,
      sources,
      typescript,
      hypothesis,
      counterexample,
      limitation,
    }),
  );
  const { tests } = validateAuthored(
    { tests: raw },
    reviewedTickets().filter((t) => [312, 313].includes(t.number)),
  );
  assert.deepEqual(tests, plan.tests, "受限代码或原始摘要不符");
  return tests
    .map((t) => restoreOriginal(t.id, t.spec))
    .sort((a, b) => a.key.localeCompare(b.key));
}
const nonce = z.string().regex(/^[a-f0-9]{16}$/);
const stateSchema = z.strictObject({
  branch: z.string(),
  commit: z.string(),
  specs: z
    .array(z.string().regex(/^original-31[23]-[01]{6,7}$/))
    .min(1)
    .max(2),
  salt: nonce.optional(),
});
export function originalSession(input: unknown) {
  const state = stateSchema.parse(input);
  const tasks = state.specs.map((spec) =>
    restoreOriginal(originalID("I" + spec.split("-")[1]), spec),
  );
  const keys = tasks.map((t) => t.key);
  assert.deepEqual(keys, [...new Set(keys)].sort(), "原问题不得重复或乱序");
  // A single issue selected alone or in a batch must refer to the same remote ticket.
  const requests = tasks.map(
    (t) =>
      bind(
        state.branch,
        state.commit,
        [{ refs: t.key, spec: t.spec }],
        state.salt,
      ).requests[0],
  );
  return {
    id: sha(JSON.stringify(requests)).slice(0, 16),
    requests,
    tasks,
    state,
  };
}
export function parseOriginal(args: string[]) {
  const { values: v, tokens } = parseArgs({
    args,
    tokens: true,
    allowPositionals: false,
    strict: true,
    options: {
      issue: { type: "string" },
      sample: { type: "boolean" },
      recheck: { type: "boolean" },
      execute: { type: "boolean" },
      offline: { type: "boolean" },
      resume: { type: "string" },
      provider: { type: "string" },
      new: { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  const keys = tokens.filter((t) => t.kind === "option").map((t) => t.name);
  assert.equal(keys.length, new Set(keys).size, "选项不可重复");
  if (v.help) {
    assert.equal(keys.length, 1);
    return v;
  }
  if (v.sample || v.recheck) {
    assert.ok(
      keys.every(
        (k) => k === (v.sample ? "sample" : "recheck") || k === "offline",
      ),
      "归档入口仅允许只读复核",
    );
    return v;
  }
  if (v.resume !== undefined) {
    nonce.parse(v.resume);
    assert.ok(
      keys.every((k) => k === "resume" || k === "offline"),
      "恢复只读取已有运行",
    );
    return v;
  }
  assert.ok(v.issue, "请使用 --issue 指定上游编号或链接");
  readIssueIds(v.issue);
  assert.ok(!v.new || v.execute, "新采样须显式执行");
  assert.ok(
    v.provider === undefined || v.provider === "codex-cli",
    "只接受本机 codex-cli",
  );
  assert.ok(
    !v.offline || (!v.execute && !v.provider),
    "离线模式不得使用模型或启动 Actions",
  );
  return v;
}
export function originalCause(
  id: OriginalID,
  status: string,
  faults: string[],
) {
  if (status === "passed") return "本次在原条件下未复现";
  if (status !== "failed") return "缺少业务判定，保留原始状态";
  const signature =
    id === "I312"
      ? "#312 主动取消显示安装失败"
      : "#313 安装中仍显示可用安装按钮";
  return faults.includes(signature)
    ? "原问题已复现"
    : "其他断言失败，原问题未确认";
}
