import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { portable, root, verifyLedger, type Ledger } from "./ledger";
import { board } from "./board";
import { markdown } from "./archive";
import { coverage, reviewed, ids } from "./coverage";
import { checkWizardReceipt, wizardReceipt } from "./wizard";

test("82 IDs have evidence, scoped != passed, drills and comparisons cannot replace an initial verdict", () => {
  const input = portable();
  const c = coverage(input);
  assert.deepEqual(
    c.rows.map((x) => x.id),
    ids,
  );
  assert.deepEqual(
    c.byGroup.map((x) => x.total),
    [57, 25],
  );
  assert.deepEqual(
    c.byRisk.map((x) => x.total),
    [49, 31, 2],
  );
  assert.equal(c.counts.complete + c.counts.partial, 82);
  assert.ok(c.counts.partial > 0);
  assert.deepEqual(c.first, { pass: 14, fail: 8, incomplete: 3 });
  assert.deepEqual(c.last, { pass: 19, fail: 6, incomplete: 0 });
  assert.deepEqual(
    c.rows.filter((x) => x.last === "failed").map((r) => r.id),
    ["S011", "S023", "S024", "S077", "S078", "S079"],
  );
  const d = c.rows.find((x) => x.id === "S039")!;
  assert.ok(
    d.trials.some((t) => t.name === "S039-finish" && t.status === "passed"),
  );
  assert.ok(
    d.trials.some((t) => t.name === "S039-cancel" && t.status === "failed"),
  );
  assert.equal(d.last, undefined);
  assert.equal(d.scope, "complete");
  assert.ok(d.failures);
  assert.equal(c.rows.find((r) => r.id === "S007")!.scope, "partial");
  assert.ok(
    c.rows
      .find((r) => r.id === "S038")!
      .trials.some((t) => t.name === "独立复验"),
  );
  assert.equal(c.separate.length, 1);
  assert.equal(c.separate[0].id, "X001");
  assert.equal(input.event.matched, 3);
  assert.equal(input.event.keys.length, 2);
});
test("portable archive rejects missing attempts, source confusion, changed digest, invented success and event reuse", () => {
  const { data } = portable();
  for (const corrupt of [
    (d: Ledger) => d.rows.shift(),
    (d: Ledger) => (d.rows[0].layer = "source-controlled"),
    (d: Ledger) =>
      (d.rows.find((r) => r.key === "S039-cancel")!.status = "passed"),
    (d: Ledger) =>
      (d.rows.find((r) => r.key === "S039-finish")!.proof.cli = "0.56.0"),
    (d: Ledger) =>
      (d.rows.find((r) => r.key === "S039-finish")!.proof.screenshot =
        "0".repeat(64)),
    (d: Ledger) => (d.context[0].commit = "1".repeat(40)),
    (d: Ledger) => d.lab.splice(1, 1),
    (d: Ledger) => (d.lab[0].conclusion = "success"),
    (d: Ledger) => (d.event.consumed.session = "0".repeat(16)),
    (d: Ledger) => (d.event.replay.until = d.event.request.event!.until),
    (d: Ledger) => d.materials.pop(),
    (d: Ledger) => d.prior[0].evidence.splice(0, 1),
    (d: Ledger) => (d.visual = "0".repeat(64)),
  ]) {
    const d = structuredClone(data);
    corrupt(d);
    assert.throws(() => verifyLedger(d), String(corrupt).slice(0, 100));
  }
});
test("ambiguous and duplicate scope notes fail closed", () => {
  const audit = JSON.parse(readFileSync(join(root, "scope.json"), "utf8"));
  const keys = audit.rows.map((r: any) => r.id);
  assert.equal(reviewed(audit, keys).length, 25);
  audit.rows[0].scope = "passed";
  assert.throws(() => reviewed(audit, keys));
  audit.rows[0] = audit.rows[1];
  assert.throws(() => reviewed(audit, keys));
});
test("wizard audit preserves the first script error, both languages and separate real and simulated evidence", () => {
  const input = portable();
  const c = coverage(input);
  const receipt = wizardReceipt();
  const original = JSON.parse(
    readFileSync(join(root, "prior-scope.json"), "utf8"),
  ).rows;
  assert.deepEqual(
    c.rows
      .filter((r) =>
        original.some((p: any) => p.id === r.id && r.scope !== p.scope),
      )
      .map((r) => r.id),
    ["S065", "S066", "S067", "S068", "S073"],
  );
  const linked = c.rows.flatMap((r) =>
    r.trials.filter((t) => t.run === receipt.combined.run),
  );
  assert.equal(linked.filter((t) => t.layer === "ui-fixture").length, 7);
  assert.equal(linked.filter((t) => t.layer === "node-fixture").length, 1);
  assert.equal(
    c.rows.filter((r) => r.trials.some((t) => t.run === receipt.real.run))
      .length,
    1,
  );
  assert.deepEqual(
    c.byRisk.map((x) => x.complete),
    [35, 14, 1],
  );
  assert.equal(
    c.rows
      .find((r) => r.id === "S065")!
      .trials.filter((t) => t.status === "script" && t.run === "52525754106")
      .length,
    1,
  );
  assert.equal(
    c.rows
      .find((r) => r.id === "S067")!
      .trials.find((t) => t.run === receipt.real.run)!.layer,
    "ui-real",
  );
  const edited = structuredClone(receipt);
  edited.combined.backend = "real";
  assert.throws(() => checkWizardReceipt(edited));
  const missing = structuredClone(receipt);
  missing.combined.rows.pop();
  assert.throws(() => checkWizardReceipt(missing));
  receipt.earlier[0].rows[1].status = "passed";
  assert.throws(() => checkWizardReceipt(receipt));
});
test("published HTML and markdown match actual receipts and reject script injection", () => {
  const input = portable();
  const c = coverage(input),
    html = board(c, input);
  for (const [name, text] of [
    ["index.html", html],
    ["coverage.md", markdown(c)],
  ]) {
    assert.equal(
      readFileSync(join(root, name), "utf8").replaceAll("\r\n", "\n") === text,
      true,
      name,
    );
  }
  assert.equal(html.match(/class="record"/g)?.length, 82);
  assert.equal(html.match(/<script>/g)?.length, 1);
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /<(?:iframe|script src=|img src=)/);
  c.rows[0].title = "</summary><script>alert(2)</script>";
  c.rows[0].trials[0].note = "</td><img src=x onerror=alert(3)>";
  const changed = board(c, input);
  assert.equal(changed.match(/<script>/g)?.length, 1);
  assert.doesNotMatch(changed, /<img src=x/);
  c.rows[0].trials[0].run = '"><link href=abc>';
  assert.throws(() => board(c, input));
});
