import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { readJson } from "../planner/input";
import { root, type portable } from "./ledger";
import { schema, details, variants } from "./catalog";
import { wizardReceipt } from "./wizard";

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
  "node-fixture": "固定源码 + 模拟选择器",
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
  const { earlier, combined, real } = wizardReceipt();
  const revised: Record<string, [string, string]> = {
    S065: [
      "中英文界面各测空列表、全部版本无本机二进制。分别出现对应语言的错误提示，无空选择器或创建调用。恢复可用版本后出现三个候选。",
      "工作区前后均为空，监视期间未观察到根目录写入。仅约束隔离工作区，CLI 输入由测试提供。",
    ],
    S066: [
      "中英文各从同一列表先选 generic 再选 standard。前者要求 A、B、C，提示配置缺少所需特性。后者要求 A、B，可见三个兼容候选。",
      "两次查询的配置和工具链原文分别相同。真实界面配合模拟 CLI，未提交创建。",
    ],
    S067: [
      "录屏和七个选择状态确认 GNU 版本互斥，筛选后 LLVM 仍保持选中。唯一模拟创建请求与最终勾选的 GNU 1.0.0 和 LLVM 7.0.0 一致。",
      "另用真实 Ruyi 0.55.0 对照 gnu-plct 同名版本切换。真实对照不覆盖多工具链创建和落盘。",
    ],
    S068: [
      "真实界面分别以鼠标和空格全选，保留一个 GNU 版本、Clang 和 LLVM。取消、清空确认后重开均无残留勾选，创建调用为零。",
      "监听器注册和释放次数来自固定源码配合模拟选择器。批量选择不指定 GNU 必须保留哪个版本。",
    ],
    S073: [
      "受控创建失败后，进度在两秒内消失，环境树仍为空且无激活项。旧通知未处理时可重试另一目标，随后打开的详情仍指向 p3-first。",
      "两秒为本次测试上限。时间取自模拟 CLI 与真实窗口采样，确认进度关闭和错误详情点击顺序。重试成功为模拟返回。",
    ],
  };
  assert.deepEqual(
    [...new Set(combined.rows.map((r) => r.key.slice(0, 4)))].sort(),
    Object.keys(revised),
  );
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
    if (revised[id]) {
      assert.equal(evaluation.scope, "partial");
      assert.ok(prev);
      for (const round of [...earlier, combined]) {
        for (const row of round.rows.filter((t) => t.key.slice(0, 4) === id)) {
          trials.push({
            run: round.run,
            name:
              (round === combined ? "向导联合复核" : "向导补测") +
              (row.key.endsWith("-zh") ? " · 简中" : " · 英文"),
            layer: "ui-fixture",
            status: row.status,
            note:
              row.status === "script"
                ? "中文工作台未找到英文入口，未进入业务判断"
                : round === combined
                  ? "含步骤截图与逐条调用复核"
                  : "保留当批取证范围",
          });
        }
      }
      if (id === "S067")
        trials.push({
          run: real.run,
          name: "VENV-05 选版对照",
          layer: "ui-real",
          status: real.status,
          note: real.tool + " · Ruyi " + real.cli + " · 仅验证同名版本互斥",
        });
      if (id === "S068")
        trials.push({
          run: combined.run,
          name: "独立源码对照",
          layer: "node-fixture",
          status:
            combined.listener?.status === "pass" ? "passed" : "incomplete",
          note: "取消、空选确认各注册和释放一次",
        });
      evaluation.scope = "complete";
      [evaluation.observed, evaluation.limit] = revised[id];
    }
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
