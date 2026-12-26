import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { priorRows, verifyPrior, type PriorRow } from "./prior";

// Portable regression vector. Derive the expected projection from the public
// run list and the original per-group outcomes, independently of priorRows().
function fixture(): PriorRow[] {
  const a = JSON.parse(fs.readFileSync("docs/p3-6/acceptance.json", "utf8"));
  const { passed, failed } = a.scenarioIdsByObservation as Record<
    string,
    string[]
  >;
  return [...passed, ...failed].sort().map((id) => {
    const n = Number(id.slice(1));
    const didFail = failed.includes(id);
    const status = didFail ? "failed" : "passed";
    const evidence: PriorRow["evidence"] = [];
    const event = a.events.find((v: { refs: string[] }) => v.refs.includes(id));
    if (event) {
      const run = event.run;
      if (n === 34) {
        for (const layer of ["ui-real-missing", "ui-real-confirm"])
          evidence.push({ run, layer, status });
      } else {
        evidence.push({
          run,
          layer: "ui-real",
          status: n === 42 ? "passed" : status,
        });
        if ([9, 22, 26, 39].includes(n))
          evidence.push({ run, layer: "ui-real-repeat", status });
        if (n === 26 || n === 39)
          evidence.push(
            { run, layer: "ui-real-baseline", status: "failed" },
            { run, layer: "ui-real-alternate", status: "passed" },
          );
      }
    } else {
      const group = [27, 33, 38, 43, 44, 46, 80, 82].includes(n)
        ? "edges"
        : n >= 52
          ? "gaps"
          : "core";
      const layer = [2, 3, 6].includes(n)
        ? "static"
        : n <= 5
          ? "tool"
          : "host-fixture";
      for (const source of a.sources)
        if (source.group === group)
          evidence.push({ run: source.run, layer, status });
    }
    if (n === 42) {
      for (const [i, { run, status }] of a.independentAuthor.entries())
        evidence.push({
          run,
          layer:
            i < 2
              ? "ui-real-generated"
              : i < 4
                ? "ui-real-generated-control"
                : "ui-drill",
          status,
        });
    }
    if (n === 43)
      for (const { run } of a.index)
        evidence.push({ run, layer: "ui-fixture", status });
    if (n >= 64 && n <= 73) {
      const stages = [
        n === 70 ? "environment" : "script",
        n <= 66 ? "not-run" : n === 73 ? "environment" : "passed",
        "passed",
        "passed",
      ];
      for (const [i, { run }] of a.wizards.entries())
        evidence.push({ run, layer: "ui-fixture", status: stages[i] });
    }
    evidence.sort((l, r) => Number(l.run) - Number(r.run));
    return { id, seen: didFail ? "with-failure" : "pass-only", evidence };
  });
}
test("portable prior ledger retains 57 historical decisions and 160 layered observations", () => {
  const rows = fixture();
  verifyPrior(rows);
  assert.equal(rows.flatMap((x) => x.evidence).length, 160);
  assert.equal(rows.filter((x) => x.seen === "with-failure").length, 19);
});
test("a retry, alternate CLI or locator drill never replaces original evidence", () => {
  const rows = fixture();
  function reject(id: string, mutate: (row: PriorRow) => void) {
    const copy = structuredClone(rows);
    mutate(copy.find((x) => x.id === id)!);
    assert.throws(() => verifyPrior(copy));
  }
  reject("S070", (r) => {
    r.seen = "pass-only";
  });
  reject("S070", (r) => r.evidence.shift());
  reject("S070", (r) => {
    r.evidence = r.evidence.filter((x) => x.layer !== "ui-fixture");
  });
  reject("S064", (r) => {
    r.evidence = r.evidence.filter((x) => x.status !== "not-run");
  });
  reject("S042", (r) => {
    r.evidence[0].status = "passed";
  });
  reject("S042", (r) => {
    r.evidence.find((x) => x.layer === "ui-drill")!.layer = "ui-real";
  });
  reject("S026", (r) => {
    r.evidence.pop();
  });
  reject("S043", (r) => {
    r.evidence[0].run = "51956757978";
  });
  reject("S038", (r) => {
    r.evidence[0].run = rows[0].evidence[1].run;
  });
  reject("S070", (r) => {
    r.evidence.push({ ...r.evidence[0] });
  });
  reject("S002", (r) => {
    r.id = "S001";
  });
  assert.throws(() => verifyPrior(rows.slice(1)));
});
test("a substituted local report is rejected by its byte digest before parsing", (t) => {
  const original = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (file: string, ...args: []) => {
    if (file === "reports/p3-final/report.json")
      return Buffer.from("not the original report");
    return original(file, ...args);
  });
  assert.throws(priorRows, /历史报告摘要/);
});
if (process.argv.includes("--artifacts")) {
  test("byte-verified raw history matches the portable vector", () =>
    assert.deepEqual(priorRows(), fixture()));
}
