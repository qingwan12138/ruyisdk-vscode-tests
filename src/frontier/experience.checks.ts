import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { catalog } from "../catalog";
import {
  experience,
  experienceCLI,
  recommend,
  validateExperience,
} from "./experience";

test("every reviewed experience points to archived evidence, real scenarios and registered cases", () => {
  const plans = readFileSync("docs/p3-2/0.1.9-beta.1/scenarios.md", "utf8");
  const ids = new Set(catalog.map((x) => x.id));
  for (const entry of experience()) {
    const doc = readFileSync(entry.archive, "utf8");
    for (const source of entry.sources)
      assert.ok(
        doc.includes(source.split("/").at(-1)!),
        entry.id + " " + source,
      );
    for (const id of entry.scenarios)
      assert.ok(plans.includes("### " + id), id);
    for (const id of entry.cases)
      assert.ok(ids.has(id) || ["P3-S043", "P3-S070"].includes(id), id);
    if (entry.relation === "direct")
      assert.ok(entry.reference.endsWith("/" + entry.issues[0]));
  }
});
test("direct issue evidence precedes adjacent results without conflating symptoms", () => {
  for (const [n, next] of [
    [312, "S035"],
    [313, "S038"],
  ] as const) {
    const result = recommend({ issues: [n, "#" + n] });
    assert.deepEqual(
      result.map((x) => x.id),
      ["issue-" + n, next, ...(n === 312 ? ["S039-cancel"] : [])],
    );
    assert.deepEqual(
      result.map((x) => x.relation),
      ["direct", "related", ...(n === 312 ? ["related"] : [])],
    );
    assert.deepEqual(recommend({ issues: [result[0].reference] }), result);
  }
  assert.equal(recommend({ issues: [231] })[0].kind, "已知限制");
  assert.equal(recommend({ issues: [304] })[0].kind, "修复对照");
  assert.equal(experience().find((x) => x.id === "S070")?.kind, "误报纠正");
  assert.equal(experience().find((x) => x.id === "S061")?.kind, "限定时序");
});
test("path normalization, risk and module selection are stable, deduplicated and do not leak mutations", () => {
  const x = recommend({
    paths: [
      ".\\src\\packages\\install.command.ts",
      "src/packages/install.command.ts",
    ],
    risk: "high",
  });
  assert.ok(
    x.some((i) => i.id === "S035") && x.every((i) => i.risk === "high"),
  );
  assert.equal(x.length, new Set(x.map((i) => i.id)).size);
  assert.ok(recommend({ modules: ["VENV"] }).some((e) => e.id === "S070"));
  assert.deepEqual(recommend(), []);
  assert.deepEqual(
    recommend({ paths: ["src/unrelated.ts"], issues: [999999] }),
    [],
  );
  assert.deepEqual(
    recommend({ paths: ["src/packages/install.command.ts.bak"] }),
    [],
  );
  const copy = experience();
  x[0].cases.length = 0;
  copy[0].cases[0] = "FAKE";
  assert.ok(!experience().some((i) => i.cases.includes("FAKE")));
  assert.ok(recommend({ risk: "medium" }).every((i) => i.risk === "medium"));
});
test("untrusted IDs, URL substitutions, unknown actions and stale archive formats fail closed", () => {
  assert.throws(() =>
    recommend({ issues: ["https://github.com/other/x/issues/312"] }),
  );
  assert.throws(() => recommend({ paths: ["src/../home"] }));
  assert.throws(() => experienceCLI(["--execute"]));
  const entries = experience();
  for (const fault of [
    { reference: "https://invalid.test" },
    { archive: "../hidden.md" },
    { sources: ["https://invalid.test"] },
    { command: "run" },
    { id: entries[1].id },
  ]) {
    assert.throws(() =>
      validateExperience({
        schema: 1,
        entries: [{ ...entries[0], ...fault }, ...entries.slice(1)],
      }),
    );
  }
  assert.throws(() => validateExperience({ schema: 2, entries }));
  const output = JSON.parse(experienceCLI(["--issue", "313", "--json"]));
  assert.equal(output.advisoryOnly, true);
  assert.equal(output.items.length, 2);
  for (const row of output.items)
    assert.ok(!("status" in row) && !("command" in row));
});
