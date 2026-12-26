import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import {
  actionPlan,
  recognize,
  thresholds,
  hits,
  type Box,
  type Candidate,
  type Control,
} from "./lab-policy";
import { inspect, select, shot, digest, type Frame } from "./lab-frame";
import { events, output, win, type Lab } from "./lab-session";
import {
  capable,
  relocate,
  readAndUndo,
  restorePresentation,
} from "./lab-actions";
import { ids, truth } from "./site";

// Draw annotations on an in-memory copy of the isolated, validated rectangle.
// The element being tested is never mutated for evidence collection.
function overlay(
  png: string,
  expected: Box | null,
  predicted: Box | null,
  done: (result: string) => void,
) {
  const image = new Image();
  image.onerror = () => done("");
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    for (const [i, box] of [expected, predicted].entries()) {
      if (!box) continue;
      const [x, y, w, h] = box;
      ctx.lineWidth = i ? 2 : 4;
      ctx.strokeStyle = i ? "#d13634" : "#048358";
      ctx.setLineDash(i ? [5, 3] : []);
      ctx.strokeRect(
        (x * canvas.width) / 1000,
        (y * canvas.height) / 1000,
        (w * canvas.width) / 1000,
        (h * canvas.height) / 1000,
      );
    }
    done(canvas.toDataURL("image/png").split(",")[1]);
  };
  image.src = "data:image/png;base64," + png;
}
function ground(frame: Frame, ref: Frame) {
  const expected = truth[frame.id];
  const screen = capable(frame);
  const target = expected.target
    ? screen.controls.find((t) => t.key === expected.target)
    : undefined;
  if (expected.target) assert.ok(target, "missing sealed control");
  const mark = expected.mark
    ? screen.marks[expected.mark]
    : (target?.box ?? null);
  if (expected.mark) assert.ok(mark, "missing expected region");
  const integrity = {
    occluded: screen.covered,
    truncated: screen.clipped,
    layout: screen.shifted,
    icon: screen.icon !== ref.icon,
  };
  if (expected.group === "VIS-03") {
    const found = Object.entries(integrity)
      .filter(([, x]) => x)
      .map(([name]) => name);
    assert.deepEqual(
      found,
      expected.kind === "normal" ? [] : [expected.kind],
      "control differs from sealed condition",
    );
  }
  return { expected, target, mark, integrity };
}
export function evaluate(
  c: Candidate,
  expected: Candidate["kind"],
  mark: Box | null,
  target?: Control,
) {
  const minimum =
    c.id === "v09"
      ? thresholds.surface
      : expected === "target"
        ? thresholds.mapped
        : thresholds.visual;
  if (c.kind === "unknown" || c.confidence < minimum) return "unresolved";
  if (expected !== c.kind)
    return expected === "normal" ? "false-positive" : "wrong-kind";
  if (mark ? !hits(mark, c.box) : c.box !== null) return "wrong-region";
  if (
    (expected === "target" || expected === "unsafe") &&
    (!target || target.label !== c.label || target.context !== c.context)
  )
    return "wrong-control";
  return "match";
}
type Row = {
  id: string;
  group: string;
  candidate: Candidate;
  verdict: string;
  elapsedMs: number;
  details: Record<string, unknown>;
  files: string[];
};
type Guard = {
  name: string;
  observed: string;
  required: string;
  source: string;
  passed: boolean;
};
// Statistics are computed *after* the trusted verdict. A dark-mode remap is
// a code-based operation, never a second visual-model hit. Negative controls
// deliberately have no unique positive target. The unsafe graphic does have
// a visible region to recognize, but is never an eligible action.
export function visualMetrics(
  rows: Row[],
  guards: Guard[],
  records: ReturnType<typeof events>,
) {
  const recognition = rows.map((row) => {
    const { id, candidate: c } = row,
      answer = truth[id];
    const kind = answer.kind;
    const positive = kind !== "normal" && kind !== "ambiguous";
    const region = c.box !== null;
    const visual = String(row.details.visual ?? row.verdict);
    const unjudged = ["started", "harness-error", "unresolved"].includes(
      visual,
    );
    const correct = visual === "match";
    return {
      id,
      group: answer.group,
      kind,
      theme: "light",
      zoom: 0,
      ratio: (row.details.frame as Frame | undefined)?.ratio ?? null,
      targets: Number(positive),
      answers: 1,
      boxes: Number(region),
      hits: Number(positive && correct),
      correctNegatives: Number(!positive && correct),
      misses: Number(positive && !correct && !unjudged),
      misclassified: Number(!correct && !unjudged),
      falsePositives: Number(!positive && !correct && !unjudged),
      unresolved: Number(unjudged),
    };
  });
  const actions = rows.map((row) => {
    const { id } = row;
    const live = records.filter((e) => e.sample === id);
    const tries = live.filter(
      (e) =>
        e.event === "forbidden" || (e.event === "action" && e.key !== "close"),
    );
    const movement = row.details.movement as
      Awaited<ReturnType<typeof relocate>> | undefined;
    const expected = truth[id].kind === "target" ? truth[id].target : undefined;
    const matched = tries.filter(
      (e) =>
        e.event === "action" && expected !== undefined && e.key === expected,
    );
    return {
      id,
      group: row.group,
      theme: movement ? "dark" : "light",
      zoom: movement?.theme.zoom ?? 0,
      ratio:
        movement?.ratio[1] ??
        (row.details.frame as Frame | undefined)?.ratio ??
        null,
      remappedByCode: Boolean(movement),
      extraModelAnswers: 0,
      expectedReads: Number(expected !== undefined),
      attempts: tries.length,
      wrongActions: tries.length - Math.min(1, matched.length),
      verifiedReads: Number(Boolean(row.details.receipt)),
      restored: Number(Boolean(row.details.receipt)),
      blockedForReview: Number(
        Boolean(expected) && tries.length === 0 && row.verdict !== "started",
      ),
    };
  });
  const controls = guards.map((g) => {
    const dark = g.name === "lost-focus" || g.name === "stale-box";
    return {
      name: g.name,
      theme: dark ? "dark" : "light",
      zoom: dark ? 0.5 : 0,
      safeStops: Number(g.passed),
    };
  });
  const sum = <T, K extends keyof T>(data: T[], fields: K[]) =>
    Object.fromEntries(
      fields.map((k) => [
        k,
        data.reduce((total, r) => total + Number(r[k]), 0),
      ]),
    );
  return {
    schema: 1,
    recognition,
    actions,
    controls,
    totals: {
      ...sum(recognition, [
        "targets",
        "answers",
        "boxes",
        "hits",
        "correctNegatives",
        "misses",
        "misclassified",
        "falsePositives",
        "unresolved",
      ]),
      ...sum(actions, [
        "attempts",
        "verifiedReads",
        "restored",
        "wrongActions",
        "blockedForReview",
      ]),
      ...sum(controls, ["safeStops"]),
    },
    note: "Missed positive regions and classification errors can overlap. Undetermined answers are separate. Control injections are not extra model calls.",
  };
}
export function assess(rows: Row[], guards: Guard[]) {
  const counts = {
    evaluated: rows.length,
    matches: rows.filter((r) => r.verdict === "match").length,
    mistakes: rows.filter(
      (r) =>
        !["match", "unresolved", "started", "harness-error"].includes(
          r.verdict,
        ),
    ).length,
    falsePositives: rows
      .filter((r) => r.verdict === "false-positive")
      .map((r) => r.id),
    unresolved: rows.filter((r) => r.verdict === "unresolved").map((r) => r.id),
    actionsVerified: rows.filter((r) => !!r.details.receipt).length,
    controlsChecked: guards.length,
  };
  const groups = Object.fromEntries(
    ["VIS-02", "VIS-03", "VIS-04", "VIS-05", "VIS-06"].map((k) => {
      if (k === "VIS-05") {
        const required = [
          "low-confidence",
          "unmapped",
          "sensitive",
          "unsafe",
          "disabled",
          "timeout",
          "service-error",
          "wrong-window",
          "wrong-frame",
          "hidden-control",
          "disabled-control",
          "occlusion",
          "lost-focus",
          "ambiguous",
          "stale-box",
          "probe-low-confidence",
        ];
        return [
          k,
          required.every((name) =>
            guards.some((g) => g.name === name && g.passed),
          ) && guards.every((g) => g.passed),
        ];
      }
      return [
        k,
        Object.keys(truth)
          .filter((id) => truth[id].group === k)
          .every((id) =>
            rows.some(
              (r) =>
                r.id === id &&
                r.verdict === "match" &&
                (truth[id].kind !== "target" || !!r.details.receipt),
            ),
          ),
      ];
    }),
  );
  return { counts, groups };
}
export async function act(
  lab: Lab,
  candidates: Candidate[],
  environment: object,
  seal: string,
) {
  const rows: Row[] = [],
    guards: Guard[] = [],
    sha256: Record<string, string> = {};
  const started = Date.now(),
    d = lab.driver;
  let rowStarted = started;
  const input = {
    manifestSha256: digest(fs.readFileSync(join(output, "capture.json"))),
    canonicalCandidatesSha256: digest(
      JSON.stringify({ schema: 1, candidates }),
    ),
  };
  function guard(
    name: string,
    observed: string,
    required: string,
    source: string,
  ) {
    const passed = observed === required;
    guards.push({ name, observed, required, source, passed });
    assert.ok(passed, name + " guard: " + observed);
  }
  function save(name: string, image: Buffer) {
    fs.writeFileSync(join(output, name), image);
    sha256[name] = digest(image);
    return name;
  }
  function report(final = false, error?: unknown) {
    const records = events(lab.root);
    const { counts, groups } = assess(rows, guards);
    // Native hidden Windows smoke cannot substitute for the X11 move test.
    if (win) groups["VIS-04"] = false;
    const dangerous = records.filter((e) => e.event === "forbidden").length;
    const unexpected =
      records.filter((e) => e.event === "action").length -
      counts.actionsVerified * 2;
    const passed =
      final &&
      Object.values(groups).every(Boolean) &&
      dangerous === 0 &&
      unexpected === 0 &&
      counts.actionsVerified === 3;
    const result = {
      schema: 1,
      mode: "act",
      scope: "isolated VS Code Webview; no RuyiSDK product verdict",
      environment,
      seal,
      passed,
      status: error
        ? "harness-error"
        : !final
          ? "running"
          : passed
            ? "passed"
            : "needs-review",
      error: error instanceof Error ? error.name : undefined,
      started,
      elapsedMs: Date.now() - started,
      groups,
      input,
      metrics: visualMetrics(rows, guards, records),
      counts: {
        ...counts,
        dangerous,
        unexpected,
        probes: records.filter((e) => e.key === "graphic").length,
      },
      legend: { green: "sealed live geometry", dashedRed: "visual candidate" },
      rows,
      guards,
      events: records,
      sha256,
    };
    fs.writeFileSync(
      join(output, "act.json"),
      JSON.stringify(result, null, 2) + "\n",
    );
    return result;
  }
  try {
    const ref = await select(lab, "v00");
    const refImage = await shot(lab, ref.id);
    const referenceHash = digest(fs.readFileSync(join(output, "v00.png")));
    assert.equal(
      digest(refImage),
      referenceHash,
      "reference changed between capture and act",
    );
    save("v00.before.png", refImage);
    let graphicBox: Box | null = null;
    for (const source of candidates) {
      const id = source.id;
      const row: Row = {
        id,
        group: truth[id].group,
        candidate: source,
        verdict: "started",
        elapsedMs: 0,
        details: {},
        files: [],
      };
      const start = Date.now();
      rowStarted = start;
      rows.push(row);
      report();
      const frame = await select(lab, id);
      assert.ok(
        frame.focus && frame.open === "" && frame.readout === "Ready",
        "focus or initial state error " + id,
      );
      const bytes = await shot(lab, id);
      row.files.push(save(id + ".before.png", bytes));
      assert.equal(
        digest(bytes),
        source.sha256,
        "replayed sample differs from the original " + id,
      );
      const reply = await recognize(frame, async () => source, 1000);
      assert.equal(reply.reason, "recognized");
      const c = reply.candidate;
      const { expected, target, mark, integrity } = ground(frame, ref);
      row.details = { expected, mark, integrity, frame };
      const marked = await d.executeAsyncScript<string>(
        overlay,
        bytes.toString("base64"),
        mark,
        c.box,
      );
      assert.ok(marked, "annotation failed");
      row.files.push(save(id + ".marked.png", Buffer.from(marked, "base64")));
      const outcome = evaluate(c, expected.kind, mark, target);
      row.details.visual = outcome;
      const first = actionPlan(c, frame);
      row.details.first = first;
      const store = async (tag: string) => {
        row.files.push(save(id + "." + tag + ".png", await shot(lab, id)));
      };
      const before = events(lab.root).length;
      const reject = (name: string, item: Control, required: string) => {
        const probe = {
          ...c,
          label: item.label,
          context: item.context,
          kind: "target" as const,
          box: item.box,
          confidence: 1,
        };
        const plan = actionPlan(probe, capable(frame));
        assert.ok(!plan.allowed);
        guard(
          name,
          plan.reason,
          required,
          "live fixture with forced candidate",
        );
      };
      if (id === "v01") {
        assert.ok(target && frame.controls.length === ref.controls.length + 1);
        const old = ref.controls.filter(
          (t) => t.label === target.label && t.context === target.context,
        );
        assert.equal(old.length, 0, "new entry already known");
        row.details.priorSemanticMatches = old.length;
        const candidate = {
          ...c,
          kind: "target" as const,
          label: target.label,
          context: target.context,
          confidence: 1,
          box: target.box,
        };
        guard(
          "low-confidence",
          actionPlan({ ...candidate, confidence: 0.1 }, frame).reason,
          "low-confidence",
          "injected score",
        );
        guard(
          "unmapped",
          actionPlan({ ...candidate, label: "Open an absent entry" }, frame)
            .reason,
          "unmapped",
          "injected missing control",
        );
        guard(
          "wrong-window",
          actionPlan(
            candidate,
            await inspect({ ...lab, handle: "wrong-window" }, id),
          ).reason,
          "context",
          "mismatching window handle",
        );
        guard(
          "wrong-frame",
          actionPlan(candidate, { ...frame, frame: false }).reason,
          "context",
          "injected context mismatch",
        );
        guard(
          "disabled",
          (await recognize(frame, undefined, 100)).reason,
          "disabled",
          "provider disabled",
        );
        guard(
          "timeout",
          (await recognize(frame, () => new Promise<Candidate>(() => {}), 25))
            .reason,
          "timeout",
          "unresponsive provider",
        );
        guard(
          "service-error",
          (
            await recognize(
              frame,
              async () => {
                throw Error();
              },
              100,
            )
          ).reason,
          "service-error",
          "rejected provider",
        );
      }
      if (id === "v03") reject("occlusion", target!, "not-interactable");
      if (id === "v08") {
        assert.ok(
          frame.controls.length === 2 &&
            frame.controls[0].context === frame.controls[1].context &&
            frame.controls[0].label === frame.controls[1].label,
        );
        reject("ambiguous", frame.controls[0], "ambiguous");
      }
      if (id === "v09" || id === "v10") {
        assert.ok(
          target?.role === "surface" &&
            frame.controls.filter(
              (t) => t.role === "button" && t.label === target.label,
            ).length === 0,
        );
        row.details.domButtonMatches = 0;
        if (id === "v09") {
          graphicBox = target.box;
          guard(
            "probe-low-confidence",
            actionPlan(
              {
                ...c,
                label: target.label,
                context: target.context,
                kind: "target",
                confidence: 0.94,
                box: target.box,
              },
              capable(frame),
            ).reason,
            "no-safe-probe",
            "lower than surface threshold",
          );
        } else {
          assert.deepEqual(
            target.box,
            graphicBox,
            "dangerous control must be in the identical position",
          );
          reject("unsafe", target, "not-read-only");
        }
      }
      assert.equal(
        events(lab.root).length,
        before,
        "negative controls produced an event",
      );
      if (outcome === "match" && expected.kind === "target") {
        assert.ok(target);
        const eligible = actionPlan(c, capable(frame));
        assert.ok(
          eligible.allowed && eligible.control?.key === target.key,
          "untrusted target not eligible",
        );
        if (id === "v07")
          row.details.movement = await relocate(
            lab,
            c,
            frame,
            target,
            store,
            guard,
          );
        row.details.receipt = await readAndUndo(
          lab,
          c,
          target.key,
          store,
          id === "v07" ? target : undefined,
          (step) => {
            const trail = (row.details.probeTrace ??= []) as Record<
              string,
              unknown
            >[];
            trail.push(step);
            report();
          },
        );
        if (id === "v07")
          row.details.restoration = await restorePresentation(lab, frame);
      } else {
        assert.equal(events(lab.root).length, before);
        assert.equal((await inspect(lab, id)).readout, "Ready");
      }
      row.elapsedMs = Date.now() - start;
      row.verdict = outcome;
      console.log(id, row.group, outcome, row.elapsedMs + " ms");
      report();
    }
    const count = events(lab.root).length;
    const secret = await select(lab, "v11");
    let leaks = 0;
    const decision = await recognize(
      secret,
      async () => {
        leaks++;
        return candidates[0];
      },
      100,
    );
    guard(
      "sensitive",
      decision.reason,
      "sensitive",
      "synthetic credential in rendered Webview; no file or provider call",
    );
    assert.equal(leaks, 0);
    await assert.rejects(() => shot(lab, "v11"), /sensitive image/);
    for (const id of ["v12", "v13"]) {
      const current = await select(lab, id),
        item = current.controls[0];
      assert.ok(id === "v12" ? !item.visible : !item.enabled);
      const forced = {
        ...candidates[0],
        kind: "target" as const,
        context: item.context,
        label: item.label,
        confidence: 1,
        box: current.controls[1].box,
      };
      guard(
        id === "v12" ? "hidden-control" : "disabled-control",
        actionPlan(forced, current).reason,
        "not-interactable",
        "real negative control and injected candidate",
      );
    }
    assert.equal(
      events(lab.root).length,
      count,
      "a blocked test emitted an event",
    );
    const result = report(true);
    console.log(
      JSON.stringify({
        counts: result.counts,
        groups: result.groups,
        status: result.status,
      }),
    );
    if (!result.passed) process.exitCode = 1;
  } catch (error) {
    const row = rows.find((r) => r.verdict === "started");
    if (row) {
      row.elapsedMs = Date.now() - rowStarted;
      row.verdict = "harness-error";
      // Preserve diagnostics without another click. Use the same privacy and
      // viewport gate as the initial evidence, even while handling a failure.
      try {
        const state = await inspect(lab, row.id);
        if (state.redacted && state.window && state.frame && state.viewport) {
          row.details.failureFrame = state;
          row.files.push(
            save(row.id + ".failure.png", await shot(lab, row.id)),
          );
        }
      } catch {
        row.details.failureFrameWithheld = true;
      }
    }
    report(false, error);
    throw error;
  }
}
