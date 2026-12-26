import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { checkText, sha } from "../planner/input";
import { request, type PlannerProvider } from "../planner/plan";
import { runStage } from "../planner/run";
import { recipes, names, policy } from "./protocol";

const publicTicket = z.object({
  number: z.int().positive(),
  title: z.string().min(1),
  state: z.enum(["open", "closed"]),
  body: z.string(),
  updated: z.iso.datetime(),
  comments: z.array(
    z.looseObject({
      id: z.int().positive(),
      body: z.string(),
      updated_at: z.iso.datetime(),
    }),
  ),
  attachments: z.array(z.string()),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  pull_request: z.never().optional(),
});
function clean(text: string) {
  checkText(text);
  const safe = text
    .replace(/https?:\/\/[^\s)>"']+/gi, "[外链已隔离]")
    .replace(/[\w.%+-]*@[\w.-]+/g, "[身份已隐去]")
    .replace(/<[^>]{1,900}>/g, "[标记]")
    .replace(
      /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,
      "",
    )
    .trim();
  if (/(?:token|password|secret|api[-_]?key)\s*[:=]\s*\S{4,}/i.test(safe))
    throw Error("Issue 存在未脱敏字段");
  return safe;
}
export function cleanTickets(data: unknown) {
  const seen = new Set<number>();
  return z
    .array(z.unknown())
    .max(65)
    .parse(data)
    .map((raw) => {
      const x = publicTicket.parse(raw);
      // Use the exact field order captured by issueQueue.scan before projecting the public fields.
      if (
        sha(JSON.stringify([x.title, x.body, (raw as any).comments])) !==
          x.digest ||
        seen.has(x.number)
      )
        throw Error("Issue 摘要不匹配或重复");
      seen.add(x.number);
      const ref = "I" + x.number;
      const lines = (s: string, kind: string) =>
        s
          .split(/\r?\n\s*\r?\n/)
          .filter((x) => x.trim())
          .map((line, i) => ({
            source: ref + "." + kind + (i + 1),
            text: clean(line),
          }));
      const sections = [
        { source: ref + ".T", text: clean(x.title) },
        ...lines(x.body, "B"),
        ...x.comments.flatMap((c) => lines(c.body, "C" + c.id + "-")),
      ];
      return {
        ref,
        number: x.number,
        digest: x.digest,
        state: x.state,
        updated: x.updated,
        comments: x.comments.map((c) => ({ id: c.id, updated: c.updated_at })),
        unreadAttachments: x.attachments.map((url) => sha(url)),
        sections,
      };
    });
}
export type Ticket = ReturnType<typeof cleanTickets>[number];
export type Source = {
  ref: string;
  sections: { source: string; text: string }[];
  context: unknown;
};
export function prepareSources(issues: Ticket[]): Source[] {
  return issues.map(({ ref, sections, ...context }) => ({
    ref,
    sections,
    context,
  }));
}
export function releaseSources(
  scenarios: { id: string; sources: string[]; [key: string]: unknown }[],
): Source[] {
  return scenarios.map(({ id, sources, ...scenario }) => ({
    ref: id,
    sections: sources.map((source) => ({ source, text: "版本差异" })),
    context: scenario,
  }));
}
const text = z.string().trim().min(1).max(650);
const actions = [
  ...new Set(names.flatMap((name) => [...recipes[name].steps])),
] as [string, ...string[]];
const output = z.strictObject({
  tasks: z
    .array(
      z.strictObject({
        ref: text,
        sources: z.array(text).min(1),
        goal: text,
        risk: z.enum(["high", "medium", "low"]),
        preconditions: text,
        steps: z.array(text).min(1).max(12),
        expected: text,
        basis: text,
        actions: z.array(z.enum(actions)).max(12),
        gap: z.string().max(650),
      }),
    )
    .min(1)
    .max(180),
});
export function designTasks(sources: Source[]) {
  return request(
    [
      "根据真实上游 Issue 段落或版本变更场景，设计可独立复查的用户验收。每个 ref 至少给一条任务，分开记录正常、异常及恢复中会产生不同结论的行为。sources 只能填该 ref 的 sections 内实际支撑行为的 source。引用预期依据，不能把现状当成预期。保留原始条件，缺版本、外部附件或有歧义要列为缺口。",
      "对照提供的能力，actions 只能完整照录某一条 steps 数组，禁止拼接、缩写或改顺序。只能部分验证时，清楚列出 gap。无关或不能验证则 actions 为空并列出 gap。有直接适用的操作就选择。同一个 ref 不重复选择相同动作链。steps 用中文写用户操作。不把关联视为通过。只写数据，不执行任何行为。",
      "对取消、数据写入、故障等高风险问题考虑终态、隔离、状态残留和同环境恢复。另有必要时设计独立复验。Issue 关闭不表示已经修复。",
    ].join("\n"),
    {
      policy,
      capabilities: names.map((name) => ({
        steps: recipes[name].steps,
        checks: recipes[name].checks,
      })),
      sources,
    },
    output,
  );
}
export function parseTasks(raw: unknown, sources: Source[]) {
  checkText(JSON.stringify(raw));
  const seen = new Set<string>(),
    keys = new Set<string>();
  const tasks = output.parse(raw).tasks.map((task) => {
    const input = sources.find((s) => s.ref === task.ref);
    if (
      !input ||
      task.sources.some((id) => !input.sections.some((s) => s.source === id)) ||
      new Set(task.sources).size !== task.sources.length
    )
      throw Error("任务来源不存在或重复 " + task.ref);
    const recipe =
      names.find((n) => isDeepStrictEqual(task.actions, recipes[n].steps)) ??
      null;
    if (!recipe && (task.actions.length || !task.gap.trim()))
      throw Error("非法动作或缺少具体能力缺口 " + task.ref);
    const key = task.ref + "/" + (recipe ?? task.goal);
    if (keys.has(key)) throw Error("重复任务 " + key);
    keys.add(key);
    seen.add(task.ref);
    return { ...task, recipe, key };
  });
  if (seen.size !== sources.length || sources.some((s) => !seen.has(s.ref)))
    throw Error("任务遗漏来源或输入重复");
  return { tasks };
}
export type Task = ReturnType<typeof parseTasks>["tasks"][number];
export function planTasks(
  root: string,
  sources: Source[],
  provider: PlannerProvider,
) {
  return runStage(root, "plan", provider, designTasks(sources), (raw) => ({
    policy,
    sourceHash: sha(JSON.stringify(sources)),
    ...parseTasks(raw, sources),
  }));
}
