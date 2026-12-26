import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Acceptance } from "../accept/run";
import { schema } from "./catalog";

type Evidence = { run: string; layer: string; status: string };
export type PriorRow = {
  id: string;
  seen: "pass-only" | "with-failure";
  evidence: Evidence[];
};

const sha = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
const manifest = "docs/p3-6/acceptance.json";
const reportFile = "reports/p3-final/report.json";

// The receipt has group totals but not every wizard failure, retry or UI slot.
// Pin the ordered projection of the byte-verified original for portable review.
// Neither the later reach experiments nor the frontier reruns belong to this batch.
const projection =
  "acadace2327fd6458d04079a5f9ca1f1cd083cb786580dd86b6cff923ef5be09";

function receipt() {
  const a = JSON.parse(readFileSync(manifest, "utf8"));
  const { passed, failed, gap, insufficient } =
    a.scenarioIdsByObservation as Record<string, string[]>;
  assert.equal(a.schema, 1);
  assert.deepEqual(
    [passed.length, failed.length, gap.length, insufficient.length],
    [38, 19, 25, 0],
  );
  assert.deepEqual(gap, Object.keys(schema));
  const catalog = Array.from(
    { length: 82 },
    (_, i) => "S" + String(i + 1).padStart(3, "0"),
  );
  assert.deepEqual([...passed, ...failed, ...gap].sort(), catalog);
  const c = a.counts;
  assert.deepEqual(
    [c.catalog, c.total, c.passed, c.failed, c.gap, c.partial],
    [82, 57, 38, 19, 25, 0],
  );
  return { a, catalog, failed, decided: [...passed, ...failed].sort() };
}

function seen(evidence: Evidence[]): PriorRow["seen"] {
  // Controls and locator drills cannot decide the generated live-index result.
  const business = evidence.filter(
    (x) =>
      x.layer !== "ui-drill" &&
      x.layer !== "ui-real-generated-control" &&
      (x.status === "passed" || x.status === "failed"),
  );
  assert.ok(business.length, "无原始业务判定");
  return business.some((x) => x.status === "failed")
    ? "with-failure"
    : "pass-only";
}

export function verifyPrior(rows: PriorRow[]): void {
  const { a, failed, decided } = receipt();
  assert.deepEqual(
    rows.map((x) => x.id),
    decided,
    "原有判定集合或顺序不符",
  );
  const runs = new Set<string>(
    [
      ...a.sources,
      ...a.events,
      ...a.index,
      ...a.wizards,
      ...a.independentAuthor,
    ].map((x) => x.run),
  );
  const canonical = rows.map((row) => {
    assert.equal(
      row.seen,
      failed.includes(row.id) ? "with-failure" : "pass-only",
      row.id,
    );
    assert.equal(row.seen, seen(row.evidence), row.id);
    const evidence = row.evidence.map(({ run, layer, status }) => {
      assert.ok(runs.has(run), row.id + " 的运行不在源验收清单中");
      return { run, layer, status };
    });
    assert.equal(
      new Set(evidence.map((e) => JSON.stringify(e))).size,
      evidence.length,
      row.id + " 证据重复",
    );
    return { id: row.id, seen: row.seen, evidence };
  });
  assert.deepEqual(rows, canonical);
  assert.equal(
    sha(JSON.stringify(canonical)),
    projection,
    "首次观测、复验或分层证据与原报告不符",
  );
}

function authorLayer(label: string) {
  if (label === "真实首轮" || label === "独立复验") return "ui-real-generated";
  if (label === "真实对照") return "ui-real-generated-control";
  assert.ok(label === "故障演练" || label === "演练修复复测");
  return "ui-drill";
}

export function priorRows(): PriorRow[] {
  const { a, catalog } = receipt();
  const bytes = readFileSync(reportFile);
  assert.equal(sha(bytes), a.rawReportSha256, "P3 历史报告摘要与验收清单不符");
  const report: Acceptance = JSON.parse(bytes.toString("utf8"));
  assert.equal(report.schema, 2);
  assert.deepEqual(report.version, a.version);
  assert.deepEqual(report.counts, a.counts);
  assert.deepEqual(
    report.scenarios.map((s) => s.id),
    catalog,
  );
  const generated: Evidence[] = report.generated.trials.map(
    ({
      run,
      label,
      status,
    }: {
      run: string;
      label: string;
      status: string;
    }) => ({ run, layer: authorLayer(label), status }),
  );
  assert.deepEqual(
    generated
      .filter((t) => t.layer === "ui-real-generated")
      .map((t) => t.status),
    report.generated.live,
  );
  const rows: PriorRow[] = [];
  for (const s of report.scenarios) {
    const evidence: Evidence[] = [];
    for (const x of s.checks) {
      assert.equal(x.id, s.id);
      evidence.push({ run: x.run, layer: x.layer, status: x.status });
    }
    // Keep the original fixture timeout, script errors and not-run rows.
    // S070's subsequent visible VS Code error does not erase the host failure.
    for (const x of s.ui) {
      assert.equal(x.id, s.id);
      evidence.push({ run: x.run, layer: "ui-fixture", status: x.status });
    }
    for (const attempt of s.attempts) {
      const sample = report.sample.find((x) => x.run === attempt.run);
      assert.ok(sample && s.backend === "real");
      for (const slot of attempt.steps) {
        const match: { reason: string; status: string }[] =
          sample.records.filter((x) => x.slot === slot);
        assert.equal(match.length, 1);
        const { reason, status } = match[0];
        evidence.push({
          run: attempt.run,
          layer: reason === "first" ? "ui-real" : "ui-real-" + reason,
          status,
        });
      }
    }
    assert.equal(s.generated, s.id === "S042");
    if (s.generated) evidence.push(...generated);
    if (s.status === "gap") {
      assert.equal(evidence.length, 0);
      continue;
    }
    evidence.sort((x, y) => Number(x.run) - Number(y.run));
    const observation = seen(evidence);
    assert.equal(
      s.status,
      observation === "pass-only" ? "passed" : "failed",
      s.id,
    );
    rows.push({ id: s.id, seen: observation, evidence });
  }
  verifyPrior(rows);
  return rows;
}
