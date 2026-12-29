import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { wizardBatch } from "../accept/evidence";
import { hash } from "../target";
import {
  controls,
  prompts,
  validateSelection,
  visibleVersion,
  validateQueryFailure,
} from "./contract";
import {
  checkEmpty,
  checkLifecycle,
  checkRecording,
  type Reply,
} from "./proof";

const cases = ["S065", "S065-zh", "S067", "S073"] as const;
type Key = (typeof cases)[number];
type Step = { stage: string; at: number; image: string; data: any };

export function checkPickerSteps(steps: Step[], trace: Reply[]) {
  const a = "gnu@1.0.0",
    b = "gnu@2.0.0",
    c = "llvm@7.0.0";
  const expected = [[], [a], [a, c], [b, c], [b], [a], [a, c]];
  assert.equal(steps.length, expected.length);
  const picks = steps.map(({ data }, i) => {
    const rows = data as { name: string; checked: boolean }[];
    assert.ok(
      rows.every(
        (r) => typeof r.checked === "boolean" && r.name.includes("Installed"),
      ),
    );
    const key = (r: { name: string }) => visibleVersion(r.name);
    assert.deepEqual(
      rows.map(key).sort(),
      [4, 5].includes(i) ? [a, b] : [a, b, c],
    );
    const checked = rows
      .filter((r) => r.checked)
      .map(key)
      .sort();
    assert.deepEqual(checked, expected[i]);
    return checked;
  });
  const requests = trace.filter((c) => c.args.includes("venv"));
  assert.equal(requests.length, 1);
  const [req] = requests;
  assert.equal(req.code, 0);
  assert.equal(req.kind, "S067");
  assert.ok(req.at! >= steps.at(-1)!.at);
  validateSelection(req.args);
  assert.equal(req.args[0], "venv");
  assert.equal(req.args.length, 8);
  assert.ok(req.args.includes("--without-sysroot"));
  return { picks, args: req.args };
}

export function checkCalls(calls: string[][], trace: Reply[]) {
  const wizard = (args: string[]) =>
    args.some((s) => ["profile-v1", "toolchain", "venv"].includes(s));
  assert.deepEqual(
    calls.filter(wizard),
    trace.map((c) => c.args),
    "向导请求次数、顺序或参数与 CLI 调用日志不一致",
  );
  assert.ok(!calls.some((args) => args.includes("install")));
}

function recheck(key: Key, report: any, dir: string) {
  const a = report.cases[0].actual,
    trace = a.trace as Reply[],
    steps = a.steps as Step[];
  const calls = readFileSync(join(dir, "calls.jsonl"), "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line).args as string[]);
  checkCalls(calls, trace);
  for (const step of steps)
    assert.equal(step.image, key.slice(0, 4) + "-" + step.stage + ".png");
  const stages = steps.map((s) => s.stage);
  if (key === "S067") {
    checkRecording(a.video, steps);
    const path = join(dir, "S067-selection.mp4");
    const file = readFileSync(path);
    assert.ok(file.length > 1000 && file.toString("ascii", 4, 8) === "ftyp");
    assert.equal(hash(path), a.video.sha256, "录屏与执行时解码的原文件不一致");
    assert.ok(trace.at(-1)!.at! <= a.video.stop);
    return {
      ...checkPickerSteps(steps, trace),
      video: a.video,
    };
  }
  if (key === "S073") {
    const timing = checkLifecycle(a.frames, trace, a.lifecycle);
    assert.deepEqual(a.timing, timing);
    assert.deepEqual(stages, [
      "before-create",
      "available",
      "selected",
      "pending",
      "error",
      "after-failure",
      "unhandled",
      "retry",
      "center",
      "details",
    ]);
    assert.deepEqual(steps[6].data, a.lifecycle.inbox);
    assert.deepEqual(steps[0].data, a.lifecycle.before);
    assert.deepEqual(steps[5].data, a.lifecycle.afterFailure);
    assert.ok(
      steps[8].data.includes("Failed to create venv") &&
        steps[8].data.includes("Venv created successfully."),
    );
    validateQueryFailure(key, steps[4].data.text, steps[9].data);
    assert.doesNotMatch(steps[9].data, /p3-next/);
    return {
      timing,
      unhandled: a.lifecycle.inbox,
      after: a.lifecycle.afterFailure,
    };
  }
  const lang = key === "S065" ? "en" : "zh-cn";
  assert.match(a.menu, lang === "en" ? /\bFile\b/ : /文件/);
  if (lang === "zh-cn")
    assert.match(report.langpack, /^ms-ceintl\.vscode-language-pack-zh-hans@/i);
  checkEmpty(lang, a.frames, trace, a.workspace);
  assert.deepEqual(stages, ["empty", "foreign", "available"]);
  const notes = steps.slice(0, 2).map((s) => s.data.text);
  assert.deepEqual(notes, [prompts[lang].none, prompts[lang].none]);
  const recovered = steps[2].data
    .map((r: { name: string; checked: boolean }) => {
      assert.equal(r.checked, false);
      assert.ok(r.name.includes(prompts[lang].installed));
      return visibleVersion(r.name);
    })
    .sort();
  assert.deepEqual(recovered, ["gnu@1.0.0", "gnu@2.0.0", "llvm@7.0.0"]);
  return { notes, workspace: a.workspace, recovered };
}

// The focused suite is supplemental. It never overwrites the initial P3 result.
export async function reviewWizard(
  run: string,
  offline: boolean,
  grouped = false,
) {
  assert.match(run, /^[1-9]\d{7,15}$/);
  const batch = await wizardBatch(
    run,
    offline,
    false,
    grouped ? "grouped" : cases,
  );
  assert.ok(batch.ctx.branch.startsWith("codex/"));
  const rows = batch.cases.map((c) => {
    const dir = join("reports", "p3-actions", run, c.prefix);
    const r = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
    const focus = cases.find((k) => k === c.id);
    const proof =
      c.status === "passed" && focus ? recheck(focus, r, dir) : undefined;
    return {
      key: c.id,
      status: c.status,
      language: r.language,
      prefix: c.prefix,
      detail: proof ? controls[c.id.slice(0, 4)] : c.detail,
      files: Object.fromEntries(
        [
          "report.json",
          "raw.log",
          ...c.files,
          ...(c.status === "passed"
            ? ["calls.jsonl", "P3-" + c.id.slice(0, 4) + ".json.result"]
            : []),
        ].map((name) => [name, hash(join(dir, name))]),
      ),
      proof,
    };
  });
  const passed = rows.every((r) => r.status === "passed");
  assert.equal(batch.ctx.conclusion, passed ? "success" : "failure");
  return {
    run,
    branch: batch.ctx.branch,
    commit: batch.ctx.commit,
    conclusion: batch.ctx.conclusion,
    backend: "fixture",
    rows,
  };
}

if (require.main === module) {
  const { values } = parseArgs({
    options: {
      run: { type: "string" },
      offline: { type: "boolean" },
      grouped: { type: "boolean" },
    },
  });
  reviewWizard(values.run ?? "", !!values.offline, !!values.grouped)
    .then((receipt) => {
      const path = join(
        "reports",
        "p3-actions",
        receipt.run,
        "wizard-review.json",
      );
      writeFileSync(path, JSON.stringify(receipt, null, 2) + "\n");
      console.log(
        path,
        receipt.rows.map((r) => [r.key, r.status]),
      );
      if (receipt.conclusion !== "success") process.exitCode = 1;
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 2;
    });
}
