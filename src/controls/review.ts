import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { wizardBatch } from "../accept/evidence";
import { sha } from "../planner/input";
import { revisions } from "../source/reference";
import { checkProfiles, checkExits } from "./options";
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

const basic = ["S065", "S065-zh", "S067", "S073"] as const;
export const cases = [...basic, "S066", "S066-zh", "S068"] as const;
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

export function recheck(key: Key, report: any, dir: string) {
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
  if (key === "S068") {
    const exits = checkExits(steps, trace, a.frames, a.bulkKeys);
    assert.deepEqual(exits, a.exits);
    return { exits };
  }
  const lang = key.endsWith("-zh") ? "zh-cn" : "en";
  assert.match(a.menu, lang === "en" ? /\bFile\b/ : /文件/);
  if (lang === "zh-cn")
    assert.match(report.langpack, /^ms-ceintl\.vscode-language-pack-zh-hans@/i);
  if (key.startsWith("S066")) {
    const selection = checkProfiles(lang, steps, trace, a.frames);
    assert.deepEqual(selection, a.profiles);
    return { selection };
  }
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

export function checkListenerRun(raw: any, run: string, commit: string) {
  assert.equal(raw.run, run);
  assert.equal(raw.commit, commit);
  assert.equal(raw.attempt, 1);
  assert.equal(raw.upstream, revisions.target);
  // All seven dependencies read by the isolated S068 harness are immutable.
  assert.equal(
    sha(JSON.stringify(raw.blobs)),
    "255be19084b4e8849d9f599c7b562e10e4d0b0eeddf6bac10a44e1c677faf846",
  );
  assert.equal(raw.rows.length, 1);
  const [{ id, layer, status, evidence }] = raw.rows;
  assert.deepEqual([id, layer], ["S068", "node-fixture"]);
  const { pickers, requests, commands } = evidence;
  assert.ok(
    ["pass", "fail", "script", "environment", "insufficient"].includes(status),
  );
  assert.equal(raw.counts[status], 1);
  if (status === "pass") {
    assert.deepEqual(requests, []);
    assert.deepEqual(commands, []);
    const init = ["listen-change", "listen-accept", "listen-hide", "show"];
    assert.deepEqual(
      pickers.map((p: any) => p.events),
      [
        [...init, "change", "hide", "dispose"],
        [...init, "change", "change", "accept", "dispose"],
      ],
    );
    assert.ok(pickers.every((p: any) => p.disposed === true));
    assert.deepEqual(pickers[1].selections[1], []);
    for (const p of pickers) {
      assert.equal(p.selections[0].length, 2);
      assert.ok(p.selections[0].includes("llvm@7.0.0"));
      assert.ok(
        ["gnu@1.0.0", "gnu@2.0.0"].some((k) => p.selections[0].includes(k)),
      );
    }
  }
  return { id, layer, status, upstream: raw.upstream, pickers };
}

// The focused suite is supplemental. It never overwrites the initial P3 result.
export async function reviewWizard(
  run: string,
  offline: boolean,
  expected: readonly string[] | "grouped" = basic,
) {
  assert.match(run, /^[1-9]\d{7,15}$/);
  if (expected !== "grouped")
    assert.ok(expected.every((id) => cases.some((k) => k === id)));
  const batch = await wizardBatch(run, offline, false, expected);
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
  let listener;
  if (rows.some((r) => r.key === "S068")) {
    const file = join(
      "reports",
      "p3-actions",
      run,
      expected === "grouped" ? "p3-controls-selection" : "p3-controls-focus",
      "picker-events.json",
    );
    listener = {
      ...checkListenerRun(
        JSON.parse(readFileSync(file, "utf8")),
        run,
        batch.ctx.commit,
      ),
      sha256: hash(file),
    };
  }
  const passed =
    rows.every((r) => r.status === "passed") &&
    (!listener || listener.status === "pass");
  assert.equal(batch.ctx.conclusion, passed ? "success" : "failure");
  return {
    run,
    branch: batch.ctx.branch,
    commit: batch.ctx.commit,
    conclusion: batch.ctx.conclusion,
    backend: "fixture",
    rows,
    ...(listener ? { listener } : {}),
  };
}

if (require.main === module) {
  const { values } = parseArgs({
    options: {
      run: { type: "string" },
      offline: { type: "boolean" },
      grouped: { type: "boolean" },
      refs: { type: "string" },
    },
  });
  assert.ok(
    !values.grouped || values.refs === undefined,
    "整组与定向清单不能混用",
  );
  reviewWizard(
    values.run ?? "",
    !!values.offline,
    values.grouped ? "grouped" : values.refs?.split(","),
  )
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
