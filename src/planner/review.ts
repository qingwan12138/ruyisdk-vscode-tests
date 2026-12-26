import { z } from "zod";
import { catalog } from "../catalog";
import { request, type Design, type PlannerProvider } from "./plan";
import { runStage } from "./run";
import { checkText } from "./input";

type Scenarios = Design["scenarios"];
const rows = catalog.map((c) => ({
  id: c.id,
  layer: c.kind,
  backend:
    ("backend" in c && c.backend) || (c.kind === "cli" ? "real" : "variable"),
  steps: c.steps,
  expected: c.expected,
}));
const text = z.string().trim().min(1).max(700);
const schema = z.strictObject({
  matches: z.array(
    z.strictObject({
      id: text,
      classification: z.enum(["candidate", "partial", "new", "uncertain"]),
      caseIds: z.array(text),
      reason: text,
      gap: text,
    }),
  ),
});
export function reviewRequest(scenarios: Scenarios) {
  return request(
    [
      "本轮只审阅冻结的候选场景与既有用例目录，不改变原场景。按每个 S 编号各返回一条 matches，不重复，不合并。caseIds 只能取 catalog.id，禁止引用 S 或 C 编号作为用例。",
      "candidate 表示目录中某条已有用例的步骤、前提和独立断言可能全部匹配，仍须查代码。partial 只复用一部分。以上两类须给出非空 caseIds。若相邻功能未验证本场景任何步骤或断言，选 new，caseIds 必须为空。信息不足用 uncertain。",
      "real 不能用纯 fixture 佐证，UI 不能仅用 CLI 佐证，固定历史对照不能代替当前版本。只按名称命中不算复用。reason 写出可复用断言或不能复用的依据，gap 逐项列出缺失能力或待核实证据，不得推定已覆盖、已执行。",
    ].join("\n"),
    { scenarios, catalog: rows },
    schema,
  );
}
export function parseReview(raw: unknown, scenarios: Scenarios) {
  const d = schema.safeParse(raw);
  if (!d.success)
    throw Error("目录对照格式错误 " + d.error.issues[0].path.join("."));
  const map = new Map(d.data.matches.map((x) => [x.id, x]));
  if (d.data.matches.length !== scenarios.length)
    throw Error("目录对照数量有误");
  const matches = scenarios.map((s) => {
    const x = map.get(s.id);
    if (!x) throw Error("缺少目录对照 " + s.id);
    const ids = x.caseIds;
    const refs = ids.map((id) => rows.find((c) => c.id === id));
    if (refs.includes(undefined) || new Set(ids).size !== ids.length)
      throw Error("目录用例不存在或重复 " + s.id);
    if (
      (x.classification === "new" && ids.length) ||
      (["candidate", "partial"].includes(x.classification) && !ids.length)
    )
      throw Error("复用分类与引用不符 " + s.id);
    if (
      x.classification === "candidate" &&
      !refs.some(
        (c) =>
          c &&
          !["upgrade", "curl"].includes(c.layer) &&
          (s.backend === "none" ||
            c.backend === "variable" ||
            c.backend === s.backend) &&
          (!["ui", "webview"].includes(s.layer) ||
            !["host", "cli"].includes(c.layer)),
      )
    )
      throw Error("既有后端或测试层次无法证明场景 " + s.id);
    return x;
  });
  checkText(JSON.stringify(matches));
  return { matches, catalogSize: rows.length };
}
export function reviewDesign(
  scenarios: Scenarios,
  provider: PlannerProvider,
  root = "reports/p3-plans",
) {
  return runStage(root, "review", provider, reviewRequest(scenarios), (value) =>
    parseReview(value, scenarios),
  );
}
export type Review = Awaited<ReturnType<typeof reviewDesign>>["plan"];
