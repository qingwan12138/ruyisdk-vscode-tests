import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";

// A reviewed offline record is a lead for re-testing. Never infer the status
// of an unseen release, authorize a workflow or file an issue from this list.
const upstream = "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/";
const run = z
  .string()
  .regex(
    /^https:\/\/github\.com\/qingwan12138\/ruyisdk-vscode-tests\/actions\/runs\/[1-9]\d{8,15}$/,
  );
const text = z
  .string()
  .min(1)
  .max(380)
  .regex(/^[^<>\u0000-\u001f\u007f\u202a-\u202e]+$/u);
const risk = z.enum(["high", "medium", "low"]);
const kinds = z.enum([
  "历史问题",
  "已知限制",
  "修复对照",
  "误报纠正",
  "复发待核",
  "限定时序",
  "已确认回归",
  "环境异常",
  "平台差异",
  "待核实",
  "生成场景",
  "脚本演练",
]);
const pathPattern =
  /^(?:(?:src|tools|l10n)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+)*|package(?:-lock)?\.json)$/;
const item = z
  .strictObject({
    id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]{1,48}$/),
    kind: kinds,
    level: text,
    risk,
    summary: text,
    scope: text,
    verify: text,
    reference: text,
    relation: z.enum(["direct", "related", "none"]),
    issues: z.array(z.number().int().positive().max(999999999)).max(8),
    modules: z.array(z.string().regex(/^[a-z][a-z0-9-]*$/)).min(1),
    scenarios: z.array(z.string().regex(/^S0(?:0[1-9]|[1-7]\d|8[0-2])$/)),
    cases: z.array(z.string().regex(/^[A-Z][A-Z0-9-]+$/)),
    paths: z.array(z.string().regex(pathPattern)).min(1),
    archive: z.string().regex(/^docs\/(?:[a-zA-Z0-9-]+\/)*[a-zA-Z0-9.-]+\.md$/),
    sources: z.array(run).min(1),
  })
  .refine(
    (e) =>
      e.relation === "direct"
        ? e.issues.length === 1 &&
          e.id === "issue-" + e.issues[0] &&
          e.reference === upstream + e.issues[0]
        : !e.id.startsWith("issue-") &&
          e.reference === e.sources[0] &&
          (e.relation === "related") === e.issues.length > 0,
    "Issue 原文、相关场景与独立记录须分开并绑定来源",
  );
export type Item = z.infer<typeof item>;
export type ExperienceQuery = {
  paths?: readonly string[];
  issues?: readonly (number | string)[];
  modules?: readonly string[];
  risk?: Item["risk"];
};
export type Recommendation = Item & { score: number; reasons: string[] };
export function validateExperience(input: unknown): Item[] {
  const { entries } = z
    .strictObject({ schema: z.literal(1), entries: z.array(item).min(1) })
    .parse(input);
  const ids = new Set(entries.map((e) => e.id));
  if (ids.size !== entries.length) throw Error("经验编号重复");
  for (const e of entries) {
    for (const list of [
      e.sources,
      e.cases,
      e.scenarios,
      e.modules,
      e.paths,
      e.issues,
    ]) {
      if (new Set<unknown>(list).size !== list.length)
        throw Error("经验记录存在重复项 " + e.id);
    }
    if (
      e.relation === "related" &&
      e.issues.some((n) => !ids.has("issue-" + n))
    )
      throw Error("相邻检查缺少原始 Issue 记录 " + e.id);
  }
  return entries;
}
const file = "docs/p3-6/frontier/experience.json";
const local = resolve(__dirname, "../..", file);
// Source tree, dist, and test builds in a private output directory.
const library = validateExperience(
  JSON.parse(readFileSync(existsSync(local) ? local : resolve(file), "utf8")),
);
export function experience(): Item[] {
  return structuredClone(library);
}

function issueNumber(input: number | string) {
  let value = String(input).trim();
  if (value.startsWith(upstream)) value = value.slice(upstream.length);
  if (!/^#?[1-9]\d{0,8}$/.test(value))
    throw Error("请输入上游插件 Issue 编号或完整链接");
  return Number(value.replace(/^#/, ""));
}
function changedPath(input: string) {
  const s = input
    .trim()
    .replaceAll("\\", "/")
    .replace(/^(?:\.\/)+/, "");
  if (
    !s ||
    s.length > 512 ||
    s.startsWith("/") ||
    s.includes("//") ||
    s.split("/").some((x) => x === "." || x === "..") ||
    /[:<>\u0000-\u001f\u007f]/.test(s)
  )
    throw Error("变更路径必须位于仓库内");
  return s;
}
function hits(changed: string, known: string) {
  return (
    changed === known ||
    (known.endsWith("/") && changed.startsWith(known)) ||
    (changed.endsWith("/") && known.startsWith(changed))
  );
}
const weight = { high: 3, medium: 2, low: 1 };
// Multiple paths to the same history item are folded into one recommendation.
// An explicit issue outranks its related probe, then changed files and modules.
// Risk filters candidates; it does not make unrelated history a match.
export function recommend(query: ExperienceQuery = {}): Recommendation[] {
  const paths = Array.from(
    new Set((query.paths ?? []).map(changedPath)),
  ).sort();
  const issues = new Set((query.issues ?? []).map(issueNumber));
  const modules = new Set(
    (query.modules ?? []).map((m) => m.trim().toLowerCase()),
  );
  const filter = query.risk === undefined ? undefined : risk.parse(query.risk);
  const hasTrigger = paths.length + issues.size + modules.size > 0;
  if (!hasTrigger && !filter) return [];
  const found: Recommendation[] = [];
  for (const e of experience()) {
    if (filter && e.risk !== filter) continue;
    const link = e.issues.filter((i) => issues.has(i));
    const files = paths.filter((p) =>
      e.paths.some((pattern) => hits(p, pattern)),
    );
    const common = e.modules.filter((x) => modules.has(x));
    if (hasTrigger && !link.length && !files.length && !common.length) continue;
    const reasons: string[] = [];
    if (link.length)
      reasons.push(
        (e.relation === "direct" ? "原始问题 " : "相邻场景 ") +
          link.map((n) => "#" + n).join("、"),
      );
    if (files.length) reasons.push("涉及 " + files.join("、"));
    if (common.length) reasons.push("模块 " + common.join("、"));
    if (filter)
      reasons.push({ high: "高", medium: "中", low: "低" }[filter] + "风险");
    const score =
      (link.length ? (e.relation === "direct" ? 100 : 60) : 0) +
      (files.length ? 20 : 0) +
      (common.length ? 10 : 0) +
      weight[e.risk];
    found.push({ ...e, score, reasons });
  }
  return found.sort(
    (a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

export function experienceCLI(args: string[]) {
  const repeated = { type: "string", multiple: true } as const;
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      path: repeated,
      issue: repeated,
      module: repeated,
      risk: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help)
    return "node dist/frontier/experience.js [--path src/packages/install.command.ts] [--issue 313] [--module packages] [--risk high|medium|low] [--json]\n路径、编号和模块可重复。风险为精确筛选。省略筛选时列出历史经验。";
  const filtered = !!(
    values.path ||
    values.issue ||
    values.module ||
    values.risk !== undefined
  );
  const items = filtered
    ? recommend({
        paths: values.path,
        issues: values.issue,
        modules: values.module,
        risk: values.risk === undefined ? undefined : risk.parse(values.risk),
      })
    : experience();
  if (values.json)
    return JSON.stringify(
      {
        schema: 1,
        mode: filtered ? "recommend" : "library",
        advisoryOnly: true,
        items,
      },
      null,
      2,
    );
  const heading =
    "历史经验共匹配 " +
    items.length +
    " 条。仅供复验参考，未执行测试或提交 Issue。";
  return [
    heading,
    ...items.map((e) =>
      [
        e.id +
          " · " +
          e.kind +
          " · " +
          e.level +
          " · " +
          { high: "高", medium: "中", low: "低" }[e.risk] +
          "风险",
        ...("reasons" in e && Array.isArray(e.reasons)
          ? [e.reasons.join("，")]
          : []),
        e.summary,
        e.scope,
        "建议复验 " + e.verify,
        [...e.cases, ...e.scenarios].join("、"),
        e.reference,
        e.archive,
        ...e.sources.filter((url) => url !== e.reference),
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ].join("\n\n");
}
if (require.main === module) {
  try {
    console.log(experienceCLI(process.argv.slice(2)));
  } catch (e) {
    console.error(
      e instanceof z.ZodError
        ? "经验查询参数不符合格式"
        : e instanceof Error
          ? e.message
          : "经验查询失败",
    );
    process.exitCode = 2;
  }
}
