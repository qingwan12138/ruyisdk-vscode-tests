import assert from "node:assert/strict";
import { satisfies } from "semver";
import { beta } from "../explore/protocol";
type Resource = Record<string, string>;
export function i18nDefects(en: Resource, zh: Resource) {
  const keys = [...new Set([...Object.keys(en), ...Object.keys(zh)])];
  const issues: { key: string; problem: string }[] = [];
  const args = (x: string) => (x.match(/\{\d+}/g) ?? []).sort().join();
  for (const key of keys) {
    if (!en[key]?.trim() || !zh[key]?.trim())
      issues.push({ key, problem: "资源键缺失或译文为空" });
    else {
      if (args(en[key]) !== args(zh[key]))
        issues.push({ key, problem: "参数序号或数量变化" });
      if (en[key].split("\n").length !== zh[key].split("\n").length)
        issues.push({ key, problem: "换行数变化，需核实语义" });
    }
  }
  return issues;
}
export function decline(
  before: Resource,
  after: Resource,
  key: string,
  translation: string,
) {
  assert.ok(!Object.hasOwn(before, key));
  assert.equal(after[key], translation);
  for (const [k, v] of Object.entries(before))
    assert.equal(after[k], v, "拒绝删除后，原有键丢失或发生变化 " + k);
}
export function finiteProgress(x: {
  message: string;
  current: number;
  previous: number;
  complete: boolean;
}) {
  assert.ok(
    Number.isFinite(x.current) &&
      x.previous >= 0 &&
      x.current >= x.previous &&
      x.current <= 100,
    "百分比异常",
  );
  if (!x.complete) assert.ok(x.current < 100, "尚未完成却显示 100%");
  assert.doesNotMatch(
    x.message,
    /NaN|Infinity|-\s*\d+(?:\.\d+)?\s*(?:[hms]|[kKmMgG]?i?B)\b/,
    "进度消息含无效数字或负数",
  );
}
export function judgeRelease(pkg: any, lock: any) {
  for (const value of [pkg, lock, lock.packages[""]])
    assert.equal(value.version, beta);
  const dep = "@vscode/test-electron";
  for (const value of [pkg, lock.packages[""]]) {
    assert.equal(value.engines.node, ">=22.12.0");
    assert.equal(value.engines.vscode, "^1.88.0");
    assert.ok(
      satisfies(
        lock.packages["node_modules/" + dep].version,
        value.devDependencies[dep],
      ),
    );
  }
}
