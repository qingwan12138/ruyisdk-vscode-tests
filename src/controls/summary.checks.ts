import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wizardSummary } from "./summary";

test("Actions summary counts missing cases and rejects stale or duplicate reports without rendering raw output", (t) => {
  const root = mkdtempSync(join(tmpdir(), "wizard-summary-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = "12345678",
    revision = "d".repeat(40);
  const expected = ["S065", "S065-zh"];
  const emit = (dir: string, language: string, status: string) => {
    const folder = join(root, "p1-ui-" + dir);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "report.json"),
      JSON.stringify({
        run,
        revision,
        mode: "ui",
        language,
        backend: "fixture",
        cases: [
          {
            id: "P3-S065",
            status,
            error: "[untrusted](https://example.invalid/)",
          },
        ],
      }),
    );
  };
  const check = () => wizardSummary(root, expected, run, revision);
  emit("aaaaaa", "en", "script");
  const a = check();
  assert.ok(!a.ok);
  assert.match(a.text, /脚本异常/);
  assert.match(a.text, /缺少报告/);
  assert.match(a.text, /0 \/ 2 .*去重共 1 项/);
  assert.doesNotMatch(a.text, /untrusted|example\.invalid/);
  emit("bbbbbb", "zh-cn", "failed");
  assert.match(check().text, /断言失败/);
  assert.equal(
    wizardSummary(root, expected, run, "a".repeat(40)).errors.length,
    2,
  );
  emit("cccccc", "zh-cn", "script");
  assert.equal(check().errors.length, 1);
  emit("dddddd", "en", "passed");
  assert.ok(!check().ok);
  assert.throws(() => wizardSummary(root, ["S065", "S065"], run, revision));
  assert.throws(() => wizardSummary(root, ["S065|weird"], run, revision));
});
