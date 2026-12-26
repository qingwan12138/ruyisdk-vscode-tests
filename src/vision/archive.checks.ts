import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
import { tmpdir } from "node:os";
import { archiveCLI, verifyVision, visionSummary } from "./archive";
import { archiveRoot } from "./archive-evidence";

function privateCopy(check: (dir: string) => void) {
  const base = resolve(tmpdir()),
    dir = fs.mkdtempSync(join(base, "p3-vision-check-"));
  try {
    check(dir);
  } finally {
    assert.ok(
      dirname(dir) === base &&
        /^p3-vision-check-[A-Za-z0-9]{6}$/.test(basename(dir)),
    );
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
function changed(
  file: string,
  mutation: (bytes: Buffer) => Buffer,
  run: () => unknown,
) {
  const old = fs.readFileSync(file);
  try {
    fs.writeFileSync(file, mutation(Buffer.from(old)));
    assert.throws(run);
  } finally {
    fs.writeFileSync(file, old);
  }
}
function edit(action: (data: any) => void) {
  return (old: Buffer) => {
    const data = JSON.parse(old.toString());
    action(data);
    return Buffer.from(JSON.stringify(data));
  };
}
test("the initial mismatch and v09 timeout survive a successful recheck", () => {
  const x = visionSummary();
  assert.deepEqual(
    x.runs.map((r) => r.conclusion),
    ["failure", "success", "failure", "success"],
  );
  assert.equal(x.initialCapture.identical, false);
  assert.equal(x.capture.identical, true);
  assert.deepEqual(
    x.fixed.map((c) => [c.id, c.uiMatchesCli.length]),
    [
      ["PKG-271", 7],
      ["PKG-272", 2],
    ],
  );
  assert.equal(x.first.error, "TimeoutError");
  assert.equal(x.first.rows[8].verdict, "harness-error");
  assert.equal(x.first.rows[8].receipt, undefined);
  assert.deepEqual(x.first.unexecuted, ["v10"]);
  assert.equal(x.recheck.rows[8].receipt?.method, "probe");
  assert.equal(
    x.recheck.rows[8].receipt?.before,
    x.recheck.rows[8].receipt?.restored,
  );
  assert.equal(x.recheck.rows[9].receipt, undefined);
  assert.equal(Object.keys(x.first.guards).length, 12);
  assert.equal(Object.keys(x.recheck.guards).length, 16);
  assert.equal(x.recheck.metrics.hits, 8);
  assert.equal(x.recheck.metrics.correctNegatives, 2);
  assert.equal(x.recheck.metrics.verifiedReads, 3);
  assert.equal(x.recheck.metrics.wrongActions, 0);
  assert.equal(x.cost.calls, 3);
  assert.equal(x.cost.amount, null);
  assert.equal(x.rows.length, 6);
  assert.deepEqual(JSON.parse(archiveCLI(["--json"])), {
    verified: "archive",
    ...x,
  });
  assert.throws(() => archiveCLI(["--execute"]));
});
test("the compact archive binds the screenshot, prediction, costs and first verdict", () => {
  privateCopy((dir) => {
    fs.cpSync(archiveRoot, dir, { recursive: true });
    const run = () => visionSummary(dir);
    run();
    changed(
      join(dir, "v03.png"),
      (b) => {
        b[34] ^= 1;
        return b;
      },
      run,
    );
    changed(
      join(dir, "observations.json"),
      edit((x) => x.records[1].plan.usage.output_tokens++),
      run,
    );
    changed(
      join(dir, "candidates.json"),
      edit((x) => x.candidates[8].box[0]++),
      run,
    );
    changed(
      join(dir, "archive.json"),
      edit((x) => (x.first = x.recheck)),
      run,
    );
    assert.throws(() => verifyVision(dir, dir));
    run();
  });
});
// The source artifacts are deliberately outside git. Run this extra test
// with 'node dist/vision/archive.checks.js --artifacts' on the evidence host.
if (process.argv.includes("--artifacts"))
  test("all original artifacts are mandatory and cross-bound to independent receipts", () => {
    privateCopy((root) => {
      const v = visionSummary();
      for (const { run } of v.runs)
        fs.cpSync(join("reports/p3-actions", run), join(root, run), {
          recursive: true,
        });
      const run = () => verifyVision(root);
      assert.deepEqual(run(), v);
      const p = (i: number) => join(root, v.runs[i].run);
      const act = (i: number) =>
        join(p(i), "p3-vision-" + v.runs[i].mode, "p3-vision");
      changed(
        join(p(0), "context.json"),
        edit((x) => (x.commit = v.runs[1].commit)),
        run,
      );
      changed(
        join(act(0), "v02.png"),
        () => fs.readFileSync(join(act(0), "v00.png")),
        run,
      );
      changed(
        join(act(1), "v01.png"),
        (b) => {
          b[130] ^= 1;
          return b;
        },
        run,
      );
      changed(
        join(act(2), "act.json"),
        edit((x) => (x.rows[8].verdict = "match")),
        run,
      );
      changed(
        join(act(3), "act.json"),
        edit((x) => x.guards.pop()),
        run,
      );
      changed(
        join(act(3), "act.json"),
        edit(
          (x) => (x.events.find((e: any) => e.sample === "v09").active = false),
        ),
        run,
      );
      changed(
        join(act(3), "v09.after.png"),
        (b) => {
          b[144] ^= 1;
          return b;
        },
        run,
      );
      const folder = join(p(2), "p3-independent-PKG-271"),
        pkg = join(folder, fs.readdirSync(folder)[0]);
      changed(
        join(pkg, "report.json"),
        edit((x) => (x.backend = "fixture")),
        run,
      );
      changed(join(pkg, "calls.jsonl"), () => Buffer.from("{}\n"), run);
      changed(
        join(pkg, "raw.log"),
        (b) => Buffer.concat([b, Buffer.from("\n")]),
        run,
      );
      assert.deepEqual(run(), v);
    });
  });
