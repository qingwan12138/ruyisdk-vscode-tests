import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { decodeUI } from "./contract";
import { sha, readJson } from "../planner/input";
import { makeJob, originalHost, beta, preview } from "../explore/protocol";
import type { Ticket } from "../explore/design";
import type { OriginalID } from "./original-observations";

export const upstream = "ruyisdk/ruyisdk-vscode-extension";
export function readIssueIds(input: string) {
  const numbers = input.split(",").map((item) => {
    const text = item.trim();
    const prefix = "https://github.com/" + upstream + "/issues/";
    const digits = text.startsWith(prefix)
      ? text.slice(prefix.length)
      : text.replace(/^#/, "");
    assert.match(digits, /^[1-9]\d{0,8}$/, "需要上游 Issue 编号或完整链接");
    return Number(digits);
  });
  assert.ok(
    numbers.length <= 10 && new Set(numbers).size === numbers.length,
    "最多 10 个不同的 Issue",
  );
  return numbers.sort((a, b) => a - b);
}
export const originalChecks = {
  I312: {
    actions: [
      "selectPackage",
      "install",
      "observeTransfer",
      "cancel",
      "readNotice",
      "readDetails",
      "checkState",
      "verify",
    ],
    mandatory: ["observeTransfer", "readNotice", "readDetails", "checkState"],
    checks:
      "真实下载时取消应明确反馈已取消，进度关闭，CLI 和版本行均未安装。失败时核对 View Details。",
    digest: "4f5b0dedf91301e4973b78de0d9b8504f554c8c6f326c36a772e07f3bf6a90e0",
  },
  I313: {
    actions: [
      "selectPackage",
      "install",
      "observeTransfer",
      "inspectRow",
      "waitForFinish",
      "checkState",
      "verify",
    ],
    mandatory: ["observeTransfer", "inspectRow", "waitForFinish", "checkState"],
    checks:
      "真实传输中通知可见，版本行显示忙碌或禁用安装入口，完成后 CLI 和版本行均已安装且忙碌状态已清除。",
    digest: "bcf9673b83a58cc5750331958637a8d1debad1a02f81334e05b8b0ca6e2c6e74",
  },
};
export function reviewedTickets(): Ticket[] {
  return (readJson("docs/p3-6/planning.json") as { tickets: Ticket[] }).tickets;
}
export function qualify(t: Ticket) {
  if (t.state !== "open")
    return { ready: false, reason: "Issue 已关闭，需先核对修复提交及复测版本" };
  if (t.ref !== "I" + t.number || !(t.ref === "I312" || t.ref === "I313"))
    return { ready: false, reason: "缺少已审核的原问题执行路径" };
  const prior = reviewedTickets().find((v) => v.ref === t.ref);
  if (t.digest !== originalChecks[t.ref].digest || !isDeepStrictEqual(t, prior))
    return { ready: false, reason: "正文、环境、附件或评论有变化，需重新审核" };
  return { ready: true, reason: "已核对原文、版本和目标包" };
}
export function originalID(raw: string): OriginalID {
  assert.ok(raw === "I312" || raw === "I313", "未注册的原问题");
  return raw;
}
const declaration = (id: OriginalID, ops: string[]) =>
  "export async function " +
  id +
  "(ui: Driver): Promise<void> {\n" +
  ops.map((op) => "  await ui." + op + "();").join("\n") +
  "\n}";
export function compileOriginal(id: OriginalID, script: string) {
  const { actions, mandatory, checks, digest } = originalChecks[originalID(id)];
  const ops = decodeUI(id, script, actions);
  const shots = actions
    .slice(0, -1)
    .filter((op) => ops[ops.indexOf(op) + 1] === "capture");
  assert.ok(
    mandatory.every((op) => shots.includes(op)),
    "缺少关键画面",
  );
  const mask = actions
    .slice(0, -1)
    .map((x) => (shots.includes(x) ? "1" : "0"))
    .join("");
  const typescript = declaration(id, ops);
  return {
    key: id,
    id: "P3-ISSUE-" + id.slice(1),
    steps: actions,
    checks,
    digest,
    job: makeJob(
      id === "I312" ? "cancel" : "busy",
      beta,
      preview,
      originalHost,
    ),
    spec: "original-" + id.slice(1) + "-" + mask,
    ops,
    typescript,
    hash: sha(typescript),
  };
}
// The wire format carries only a bit per approved capture boundary. The runner
// never receives a program, ticket text, user path, shell option or expression.
export function restoreOriginal(id: OriginalID, spec: string) {
  const m = /^original-(312|313)-([01]{6,7})$/.exec(spec);
  const actions = originalChecks[originalID(id)].actions;
  assert.ok(
    m && "I" + m[1] === id && m[2].length === actions.length - 1,
    "原例场景与取证计划不符",
  );
  const ops = actions.flatMap((op, i) =>
    m[2][i] === "1" ? [op, "capture"] : [op],
  );
  const item = compileOriginal(id, declaration(id, ops));
  assert.equal(item.spec, spec);
  return item;
}
export type OriginalProgram = ReturnType<typeof compileOriginal>;
export function selectIssue(
  mode: string,
  opts: {
    case?: string;
    version?: string;
    backend: string;
    "ruyi-version"?: string;
    vsix?: string;
    commit?: string;
    module?: string;
  },
  spec: string | undefined,
  conflict: boolean,
) {
  if (!opts.case?.startsWith("P3-ISSUE-") && spec === undefined) return;
  assert.ok(
    spec &&
      opts.case &&
      !conflict &&
      mode === "ui" &&
      opts.backend === "real" &&
      !opts.commit &&
      !opts.vsix &&
      !opts.module,
    "仅允许单项真实来源复验",
  );
  const task = restoreOriginal(
    originalID("I" + opts.case.slice("P3-ISSUE-".length)),
    spec,
  );
  assert.equal(task.id, opts.case);
  assert.equal(opts.version, task.job.version);
  assert.equal(opts["ruyi-version"], task.job.cli);
  return task;
}
