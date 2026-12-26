import assert from "node:assert/strict";
const labels = [
  "passed",
  "failed",
  "blocked",
  "environment",
  "script",
  "not-run",
  "skipped",
  "known-limit",
  "insufficient",
] as const;
type Label = (typeof labels)[number];
type Stats = Record<Label | "total", number>;
export function count(rows: readonly { status: string }[]): Stats {
  const counts = Object.fromEntries(
    [...labels, "total"].map((k) => [k, 0]),
  ) as Stats;
  for (const row of rows) {
    const k = row.status as Label;
    assert.ok(labels.includes(k), "未知状态 " + String(k));
    counts[k]++;
    counts.total++;
  }
  return counts;
}
export function verifySum(groups: Record<string, Stats>, expected: number) {
  const all = count([]);
  for (const t of Object.values(groups)) {
    for (const k of labels) {
      assert.ok(Number.isSafeInteger(t[k]) && t[k] >= 0);
      all[k] += t[k];
    }
    assert.equal(
      labels.reduce((n, k) => n + t[k], 0),
      t.total,
    );
    all.total += t.total;
  }
  assert.equal(all.total, expected, "验收母数不匹配，不能发布合计");
  return all;
}
export function combine(results: string[]) {
  if (!results.length) return "gap";
  if (results.includes("failed")) return "failed";
  return results.every((s) => s === "passed") ? "passed" : "insufficient";
}
export function sourceOutcome(rows: { status: string }[], expected: number) {
  const statuses = rows.map((r) => {
    assert.ok(
      ["fail", "pass", "script", "environment", "insufficient"].includes(
        r.status,
      ),
    );
    return r.status === "fail"
      ? "failed"
      : r.status === "pass"
        ? "passed"
        : "insufficient";
  });
  return rows.length === expected ? combine(statuses) : "insufficient";
}
export function fixedData(
  run: string,
  records: any[],
  verdict: any,
  coverage: any,
) {
  const record = records.find((r) => String(r.run) === run);
  assert.ok(record?.full && String(verdict.run) === run);
  const byVersion = verdict.releases.map((v: any) => ({
    version: v.version,
    cli: v.cli,
    platforms: v.platforms.map((p: any) => {
      assert.equal(new Set(p.cases.map((x: any) => x.id)).size, p.cases.length);
      return { name: p.id, stats: count(p.cases) };
    }),
  }));
  assert.equal(byVersion.length, 2);
  assert.equal(new Set(byVersion.map((r: any) => r.cli)).size, 2);
  for (const v of byVersion)
    assert.equal(new Set(v.platforms.map((p: any) => p.name)).size, 9);
  const platform = verdict.releases.flatMap((v: any) =>
    v.platforms.flatMap((p: any) => p.cases),
  );
  const cross = coverage.cross.flatMap((c: any) => c.cases);
  assert.ok(
    [...platform, ...cross].every(
      (x) => !["passed", "failed"].includes(x.status) || x.verified === true,
    ),
    "存在未核实的业务结果",
  );
  const groups = {
    first: count(record.rows),
    platform: count(platform),
    cross: count(cross),
  };
  assert.deepEqual(
    [groups.first.total, groups.platform.total, groups.cross.total],
    [146, 796, 8],
  );
  const all = verifySum(groups, 950);
  const problems = new Map<string, number>();
  for (const s of [...record.rows, ...platform, ...cross])
    if (s.status !== "passed") {
      const key = String(s.id) + " " + String(s.status);
      problems.set(key, (problems.get(key) ?? 0) + 1);
    }
  const trouble = [...problems]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count);
  const history = coverage.history;
  assert.equal(history.length, 8);
  return {
    run,
    groups,
    all,
    byVersion,
    trouble,
    history: {
      matched: history.filter((h: any) => h.matched === true).length,
      total: history.length,
    },
    catalog: {
      decided: coverage.judged,
      total: coverage.total,
      pending: coverage.pending,
    },
  };
}
