import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { readJson } from "../planner/input";
import { root, type portable } from "./ledger";
import { schema, details, variants } from "./catalog";

type Inputs = ReturnType<typeof portable>;
const line = z.string().trim().min(6).max(500);
const review = z
  .object({
    schema: z.literal(1),
    rows: z.array(
      z
        .object({
          id: z.string().regex(/^S\d{3}$/),
          scope: z.enum(["complete", "partial"]),
          observed: line,
          limit: line,
        })
        .strict(),
    ),
  })
  .strict();
export const ids = Array.from(
  { length: 82 },
  (_, i) => "S" + String(i + 1).padStart(3, "0"),
);
export function reviewed(raw: unknown, expected: string[]) {
  const { rows } = review.parse(raw);
  assert.deepEqual(
    rows.map((s) => s.id).sort(),
    [...expected].sort(),
    "范围审计必须逐项、互斥并对应原始清单",
  );
  return rows;
}
export const labels: Record<string, string> = {
  passed: "通过",
  failed: "断言失败",
  blocked: "前置阻塞",
  script: "脚本异常",
  environment: "环境异常",
  "not-run": "未运行",
  incomplete: "缺判定",
  "pass-only": "仅有通过",
  "with-failure": "含失败记录",
  "source-controlled": "受控源码",
  "ui-real": "真实界面",
  "host-fixture": "受控宿主",
  "ui-fixture": "真实界面 + 模拟 CLI",
  "ui-drill": "脚本演练",
  static: "静态检查",
  tool: "工具测试",
  "ui-real-generated": "生成测试 · 真实界面",
  "ui-real-generated-control": "生成测试 · 环境对照",
  "ui-real-confirm": "真实界面复核",
  "ui-real-repeat": "真实界面重试",
  "ui-real-baseline": "旧版对照",
  "ui-real-alternate": "替代条件",
  "ui-real-missing": "真实界面 · 缺失条件",
};
export const label = (s: string) => labels[s] ?? s;
export type Trial = {
  run: string;
  name: string;
  layer: string;
  status: string;
  note?: string;
};
export function coverage({ data, summary, memory }: Inputs) {
  const gap = Object.keys(schema);
  const audit = [
    ...reviewed(readJson(join(root, "scope.json")), gap),
    ...reviewed(
      readJson(join(root, "prior-scope.json")),
      ids.filter((k) => !gap.includes(k)),
    ),
  ];
  const source = readFileSync("docs/p3-2/0.1.9-beta.1/scenarios.md", "utf8")
    .replaceAll("\r\n", "\n")
    .split("\n");
  const reach = z
    .object({
      rows: z.array(
        z.object({
          run: z.string().regex(/^[1-9]\d{7,15}$/),
          id: z.string(),
          status: z.string(),
          summary: z.string(),
          version: z.string(),
        }),
      ),
    })
    .parse(readJson("docs/p3-6/reach/verified.json"));
  const rows = ids.map((id) => {
    const plan = source.find((l) => l.startsWith("|[" + id + "]"))!.split("|");
    const title = plan[2],
      risk = plan[3],
      layer = plan[4];
    const index = source.indexOf("### " + id);
    assert.ok(index >= 0 && title && ["高", "中", "低"].includes(risk));
    const expected = source
      .slice(index, index + 12)
      .find((l) => l.startsWith("- 预期　"))!
      .slice(5);
    const prev = data.prior.find((s) => s.id === id);
    const core = summary.find((t) => t.id === id);
    const related = memory.filter((x) => x.scenarios.includes(id));
    assert.ok(Boolean(core) !== Boolean(prev));
    const trials: Trial[] = [
      ...(prev?.evidence ?? []).map((t) => ({ ...t, name: "原验收" })),
      ...reach.rows
        .filter((r) => r.id === id)
        .map((r) => ({
          run: r.run,
          status: r.status,
          name: "独立复验",
          layer: "真实界面 · " + r.version,
          note: r.summary,
        })),
      ...data.rows
        .filter((r) => r.id === id)
        .map((r) => ({
          name: r.key,
          layer:
            r.layer === "ui-real"
              ? "真实界面 · " +
                details(r.key).version +
                " · " +
                (r.proof.cli ?? "版本未核实")
              : label(r.layer),
          run: r.run,
          status: r.status,
          note: r.error,
        })),
      ...data.lab
        .filter((r) => r.kind === id)
        .flatMap((r) =>
          r.rows.map((t) => ({
            name: id + " 专项",
            layer: id === "S023" ? "独立 CLI" : "真实宿主 · 受控输入",
            run: r.run,
            status: t.status,
            note: t.detail,
          })),
        ),
    ];
    const evaluation = audit.find((s) => s.id === id)!;
    const cases = trials.filter((r) => r.layer !== "ui-drill");
    const failures =
      cases.some((t) => t.status === "failed") || prev?.seen === "with-failure";
    assert.ok(trials.length > 0);
    return {
      ...evaluation,
      title,
      risk,
      layer,
      expected,
      group: core ? "补测" : "原验收",
      related,
      first: core?.first,
      last: core?.last,
      original: prev?.seen,
      trials,
      failures,
      pending: trials.some((t) => !["passed", "failed"].includes(t.status)),
    };
  });
  const counts = (list: typeof rows) => ({
    total: list.length,
    complete: list.filter((x) => x.scope === "complete").length,
    partial: list.filter((x) => x.scope === "partial").length,
    failures: list.filter((x) => x.failures).length,
  });
  const state = (phase: "first" | "last") => ({
    pass: summary.filter((s) => s[phase] === "passed").length,
    fail: summary.filter((s) => s[phase] === "failed").length,
    incomplete: summary.filter((s) => s[phase] === "incomplete").length,
  });
  const extra = data.rows.filter((r) => !variants.includes(r.key));
  const separate = extra.filter((r) => r.id.startsWith("X"));
  return {
    rows,
    counts: counts(rows),
    byRisk: ["高", "中", "低"].map((risk) => ({
      risk,
      ...counts(rows.filter((x) => x.risk === risk)),
    })),
    byGroup: ["原验收", "补测"].map((group) => ({
      group,
      ...counts(rows.filter((x) => x.group === group)),
    })),
    first: state("first"),
    last: state("last"),
    extra,
    separate,
  };
}
export type Report = ReturnType<typeof coverage>;
