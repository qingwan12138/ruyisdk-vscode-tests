import assert from "node:assert/strict";
import { Blocked } from "../results";
import type { SearchView } from "./contract";
type Row = { category: string; name: string };
export const stages = [
  "start",
  "match",
  "expanded",
  "absent",
  "restored",
] as const;
export type Stage = (typeof stages)[number];
export const matchText = "  QeMu  ",
  missText = "zZ-P3-Not-In-Index-491";
export const scenarioId = "P3-AUTO-S042";
export function expected(rows: Row[]) {
  const categories = [...new Set(rows.map((r) => r.category))].sort();
  const matches = (text: string) =>
    rows.filter((r) =>
      [r.category, r.name].some((field) =>
        field.toLowerCase().includes(text.trim().toLowerCase()),
      ),
    );
  const q = matches(matchText);
  if (
    categories.length < 2 ||
    !q.length ||
    q.some((r) => r.category !== "emulator") ||
    matches(missText).length
  )
    throw new Blocked("真实索引不能构造单分类命中和零命中对照");
  return { categories, packages: q.map((r) => r.name).sort() };
}
export function judge(rows: Row[], states: Record<Stage, SearchView>) {
  const { categories, packages } = expected(rows);
  for (const stage of stages) {
    const v = states[stage];
    assert.ok(v, "缺少阶段快照 " + stage);
    if (stage === "match" || stage === "expanded") {
      assert.equal(
        v.message,
        "Searching 'QeMu'",
        stage + " 未保留大小写或误报无结果",
      );
      assert.deepEqual(v.roots, ["emulator"], stage + " 过滤分类错误");
      assert.equal(v.falseEmpty, false, "存在命中时出现过无结果提示");
      if (stage === "expanded")
        assert.deepEqual(
          v.children,
          packages,
          "插件展开结果与全量 CLI 索引不同",
        );
    } else if (stage === "absent") {
      assert.equal(
        v.message,
        "Searching '" + missText + "': No results found.",
      );
      assert.deepEqual(v.roots, []);
      assert.deepEqual(v.children, []);
    } else {
      assert.equal(v.message, "");
      assert.deepEqual(v.roots, categories, stage + " 缺少真实分类");
    }
  }
}
