import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  candidateSet,
  hits,
  thresholds,
  type Candidate,
  type Box,
} from "./lab-policy";
import { ids, tasks, truth, surfaceWidth, surfaceHeight } from "./site";
export const archiveRoot = "docs/p3-6/vision";
const repository = "qingwan12138/ruyisdk-vscode-tests";
const revs = [
  [
    "51948420378",
    "capture",
    "failure",
    "bc2ecba59255b842dfa7c9b883f3eebe6c057194",
  ],
  [
    "51949105501",
    "capture",
    "success",
    "ea64f091d863f54c518ab91cd181949b8c00f91b",
  ],
  ["51950037033", "act", "failure", "0ba3b57fddf66261e2a435f0b40b133cf6126b21"],
  [
    "51950963093",
    "recheck",
    "success",
    "522454dfe7f57bcd9128d5167e25c4bb5f8978b9",
  ],
] as const;
const environment = {
  host: "1.149.0",
  platform: "linux",
  arch: "x64",
  isolatedWebview: true,
  hidden: false,
};
export const digest = (value: Buffer | string) =>
  createHash("sha256").update(value).digest("hex");
export const signature = (obj: unknown) => digest(JSON.stringify(obj));
const asText = (p: string) => fs.readFileSync(p, "utf8");
export function json(p: string) {
  return JSON.parse(asText(p));
}
function png(p: string, surface = true) {
  const b = fs.readFileSync(p);
  assert.equal(
    b.subarray(0, 8).toString("hex"),
    "89504e470d0a1a0a",
    "PNG " + p,
  );
  if (surface)
    assert.deepEqual(
      [b.readUInt32BE(16), b.readUInt32BE(20)],
      [surfaceWidth, surfaceHeight],
    );
  return digest(b);
}
// A run fingerprint includes exact filenames and all files, even raw logs.
// Never emit full diagnostics or perform an operation specified by an artifact.
function tree(root: string) {
  const hashes: [string, string][] = [];
  function walk(dir: string) {
    for (const name of fs.readdirSync(join(root, dir)).sort()) {
      const key = dir + name,
        p = join(root, key),
        stat = fs.lstatSync(p);
      if (stat.isDirectory()) walk(key + "/");
      else {
        assert.ok(
          stat.isFile() && stat.size <= 64 * 1024 * 1024,
          "unexpected artifact " + key,
        );
        hashes.push([key, digest(fs.readFileSync(p))]);
      }
    }
  }
  assert.ok(fs.lstatSync(root).isDirectory());
  walk("");
  return { files: hashes.length, sha256: signature(hashes) };
}
export function checkInputs(dir = archiveRoot) {
  const read = (file: string) => json(join(dir, file));
  const capture = read("capture.json"),
    observations = read("observations.json");
  const manifestHash = digest(fs.readFileSync(join(dir, "capture.json")));
  assert.equal(capture.schema, 1);
  assert.equal(capture.mode, "capture");
  assert.equal(capture.seal, signature({ truth, thresholds, tasks }));
  assert.deepEqual(capture.environment, environment);
  assert.equal(capture.samples.length, ids.length);
  const images = new Map<string, string>();
  for (const [i, id] of ids.entries()) {
    const file = id + ".png",
      sha256 = png(join(dir, file));
    assert.deepEqual(capture.samples[i], {
      id,
      file,
      sha256,
      width: surfaceWidth,
      height: surfaceHeight,
      task: tasks[i],
      ...(i ? { reference: "v00" } : {}),
    });
    images.set(id, sha256);
  }
  assert.equal(
    images.get("v00"),
    images.get("v02"),
    "negative control pixels changed",
  );
  const candidates = candidateSet(read("candidates.json"), images);
  assert.equal(observations.schema, 1);
  assert.equal(observations.manifestHash, manifestHash);
  assert.deepEqual(
    observations.records.map((r: any) => r.ids),
    [
      [1, 7, 8],
      [2, 3, 4, 5, 6],
      [9, 10],
    ],
  );
  const cost = {
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    elapsedMs: 0,
    wallMs: 0,
    amount: null,
  };
  let prev = 0;
  for (const record of observations.records) {
    const p = record.plan;
    assert.equal(record.manifestHash, manifestHash);
    assert.ok(
      p.format === 1 &&
        p.stage === "vision" &&
        p.provider === "codex-cli-visual" &&
        p.reviewRequired === true &&
        p.executable === false &&
        p.testsExecuted === 0,
    );
    assert.deepEqual(
      p.records,
      record.ids.map((i: number) => candidates[i - 1]),
    );
    assert.ok(
      Object.values(p.usage).every(
        (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0,
      ),
    );
    const from = Date.parse(p.started),
      to = Date.parse(p.finished);
    assert.ok(prev <= from && from < to);
    prev = to;
    cost.calls++;
    cost.elapsedMs += to - from;
    cost.inputTokens += p.usage.input_tokens;
    cost.outputTokens += p.usage.output_tokens;
    cost.cachedInputTokens += p.usage.cached_input_tokens;
  }
  cost.wallMs = prev - Date.parse(observations.records[0].plan.started);
  assert.deepEqual(cost, {
    calls: 3,
    inputTokens: 33378,
    outputTokens: 351,
    cachedInputTokens: 0,
    elapsedMs: 60378,
    wallMs: 60683,
    amount: null,
  });
  const input = {
    manifestSha256: manifestHash,
    canonicalCandidatesSha256: signature({ schema: 1, candidates }),
  };
  const model = {
    input,
    cost,
    seal: capture.seal,
    thresholds,
    observationsSha256: digest(fs.readFileSync(join(dir, "observations.json"))),
    candidatesSha256: digest(fs.readFileSync(join(dir, "candidates.json"))),
  };
  return { model, candidates, images };
}
type Inputs = ReturnType<typeof checkInputs>;
function runContext(
  path: string,
  [run, mode, conclusion, commit]: (typeof revs)[number],
) {
  const c = json(join(path, "context.json"));
  assert.ok(
    c.run === run &&
      c.commit === commit &&
      c.workflow === "p3-replay" &&
      c.branch === "codex/beta1-issues" &&
      c.repository === repository &&
      c.conclusion === conclusion,
  );
  assert.match(
    c.title,
    new RegExp("^P3 verify vision " + mode + " [0-9a-f]{16}-" + commit + "$"),
  );
  return {
    run,
    mode,
    commit,
    conclusion,
    at: c.at,
    reference: "https://github.com/" + repository + "/actions/runs/" + run,
    ...tree(path),
  };
}
function captureEvidence(dir: string, inputs: Inputs, failed: boolean) {
  const hashes = ids.map((id) => png(join(dir, id + ".png")));
  if (failed) {
    assert.ok(!fs.existsSync(join(dir, "capture.json")));
    assert.notEqual(hashes[0], hashes[2]);
  } else {
    assert.deepEqual(hashes, [...inputs.images.values()]);
    assert.equal(
      digest(fs.readFileSync(join(dir, "capture.json"))),
      inputs.model.input.manifestSha256,
    );
  }
  return {
    reference: hashes[0],
    negative: hashes[2],
    identical: hashes[0] === hashes[2],
  };
}
function independent(path: string, id: "PKG-271" | "PKG-272") {
  const base = join(path, "p3-independent-" + id),
    dirs = fs.readdirSync(base);
  assert.ok(dirs.length === 1 && /^p1-ui-[a-zA-Z0-9]{6}$/.test(dirs[0]));
  const dir = join(base, dirs[0]);
  const read = (file: string) => json(join(dir, file));
  const lines = (file: string) =>
    asText(join(dir, file))
      .trim()
      .split(/\r?\n/)
      .map((s) => JSON.parse(s));
  const r = read("report.json"),
    raw = read(id + ".json.result");
  assert.ok(
    r.run === revs[2][0] &&
      r.revision === revs[2][3] &&
      r.mode === "ui" &&
      r.backend === "real" &&
      r.requested.case === id &&
      r.vscode === environment.host,
  );
  assert.ok(
    r.installed === "ruyisdk.ruyisdk-vscode-extension@0.1.9-beta.1" &&
      r.sha256 ===
        "394668711cc02c47f568e20c57f369e5f94e53eea021dbf7c5eda46543300115",
  );
  assert.ok(
    r.ruyi.version === "0.55.0" &&
      r.ruyi.sha256 ===
        "27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292",
  );
  assert.ok(
    r.cases.length === 1 &&
      r.cases[0].id === id &&
      r.cases[0].status === "passed" &&
      r.exitCode === 0 &&
      raw.status === "passed",
  );
  const current = r.cases[0],
    ui = current.actual;
  assert.equal(current.screenshot, "0.1.9-beta.1-" + id + ".png");
  assert.deepEqual(ui, raw.actual);
  const calls = lines("calls.jsonl").filter(
    (call) =>
      call.exit === 0 &&
      call.outage === false &&
      call.parent?.endsWith("/vscode-linux-x64-1.149.0/code") &&
      /^\/tmp\/p0-[a-z0-9]+\/bin\/ruyi$/i.test(call.binary) &&
      JSON.stringify(call.args) ===
        JSON.stringify(["--porcelain", "list", "--name-contains", ""]),
  );
  assert.ok(calls.length > 0, "no real CLI call by VS Code");
  const data = lines("preflight.jsonl");
  const term = id === "PKG-271" ? "qemu" : "wlink";
  const expected: string[] =
    term === "qemu"
      ? data
          .filter(
            (x) =>
              x.ty === "pkglistoutput-v1" &&
              x.category === "emulator" &&
              x.name.includes("qemu"),
          )
          .map((x) => x.name)
          .sort()
      : data
          .find(
            (x) =>
              x.ty === "pkglistoutput-v1" &&
              x.category === "board-util" &&
              x.name === "wlink",
          )
          .vers.map((v: any) => v.semver)
          .sort();
  const prefix = term === "qemu" ? ["emulator"] : ["board-util", "wlink"];
  assert.ok(
    expected.length > 0 &&
      ui.final.busy === false &&
      ui.final.message === "Searching '" + term + "'",
  );
  assert.deepEqual(ui.final.rows.slice(0, prefix.length), prefix);
  assert.deepEqual(ui.final.rows.slice(prefix.length).sort(), expected);
  if (term === "wlink") assert.ok(ui.before.rows.includes("board-util"));
  else assert.ok(expected.includes("qemu-user-riscv-upstream"));
  return {
    id,
    durationMs: current.durationMs,
    version: r.version,
    ruyi: r.ruyi.version,
    vscode: r.vscode,
    extester: r.extester,
    query: term,
    realLists: calls.length,
    uiMatchesCli: expected,
    image: png(join(dir, current.screenshot), false),
  };
}

const guards: Record<string, string> = {
  "low-confidence": "low-confidence",
  unmapped: "unmapped",
  "wrong-window": "context",
  "wrong-frame": "context",
  disabled: "disabled",
  timeout: "timeout",
  "service-error": "service-error",
  occlusion: "not-interactable",
  "stale-box": "wrong-region",
  "lost-focus": "unfocused",
  ambiguous: "ambiguous",
  "probe-low-confidence": "no-safe-probe",
  unsafe: "not-read-only",
  sensitive: "sensitive",
  "hidden-control": "not-interactable",
  "disabled-control": "not-interactable",
};
function verifyMove(move: any) {
  assert.equal(move.theme.theme, 2);
  assert.equal(move.theme.zoom, 0.5);
  assert.deepEqual(move.focus, [true, false, true]);
  assert.notDeepEqual(move.original, move.destination);
  assert.ok(move.ratio[1] > move.ratio[0] && !hits(move.newBox, move.oldBox));
  return {
    theme: move.theme.theme,
    zoom: move.theme.zoom,
    ratio: move.ratio,
    from: move.original,
    to: move.destination,
    focus: move.focus,
    oldBox: move.oldBox,
    newBox: move.newBox,
  };
}
function proof(id: string, detail: any, report: any) {
  const t = truth[id];
  const { opened, reverted, decision } = detail.receipt;
  assert.ok(
    decision.allowed &&
      decision.control.key === t.target &&
      decision.control.visible &&
      decision.control.clear &&
      decision.control.enabled,
  );
  assert.equal(
    decision.reason,
    id === "v01" ? "mapped" : id === "v07" ? "remapped" : "probe",
  );
  const records = report.events.filter((e: any) => e.sample === id);
  assert.deepEqual(records, [opened, reverted]);
  assert.ok(
    records.every((e: any) => e.event === "action" && e.visible && e.active),
  );
  assert.ok(
    opened.key === t.target &&
      opened.opened === t.target &&
      reverted.key === "close" &&
      reverted.opened === "" &&
      opened.at < reverted.at,
  );
  const hashes = report.sha256;
  const before = hashes[id + (id === "v07" ? ".relocated.png" : ".before.png")];
  assert.equal(hashes[id + ".restored.png"], before, "restored state mismatch");
  assert.notEqual(hashes[id + ".after.png"], before, "no visible change");
  if (id === "v09") {
    assert.ok(
      detail.domButtonMatches === 0 &&
        detail.receipt.noSemanticTarget &&
        detail.first.reason === "unmapped",
    );
    assert.equal(detail.receipt.method, "element-center");
    assert.deepEqual(detail.receipt.offset, { x: 0, y: 0 });
    assert.ok(
      detail.probeTrace.length === 2 &&
        detail.probeTrace[0].verifiedLayers === 3 &&
        detail.probeTrace[1].method === detail.receipt.method,
    );
  }
  return {
    method: decision.reason,
    opened,
    reverted,
    before,
    after: hashes[id + ".after.png"],
    restored: hashes[id + ".restored.png"],
    ...(detail.probeTrace ? { trace: detail.probeTrace } : {}),
  };
}
function match(c: Candidate, detail: any) {
  const { kind, target, mark } = truth[c.id];
  const frame = detail.frame;
  assert.ok(
    frame.id === c.id &&
      frame.window &&
      frame.frame &&
      frame.focus &&
      frame.redacted &&
      frame.viewport &&
      !frame.open &&
      frame.readout === "Ready",
  );
  const box: Box | null = mark
    ? frame.marks[mark]
    : target
      ? frame.controls.find((x: any) => x.key === target).box
      : null;
  assert.deepEqual(box, detail.mark);
  assert.ok(
    c.kind === kind &&
      detail.visual === "match" &&
      (box ? hits(box, c.box) : c.box === null),
  );
  assert.ok(
    c.confidence >=
      (c.id === "v09"
        ? thresholds.surface
        : kind === "target"
          ? thresholds.mapped
          : thresholds.visual),
  );
  return {
    kind,
    box,
    confidence: c.confidence,
    firstLocator: detail.first.reason,
  };
}
function actions(dir: string, inputs: Inputs, recheck: boolean) {
  captureEvidence(dir, inputs, false);
  const report = json(join(dir, "act.json"));
  assert.ok(
    report.schema === 1 &&
      report.mode === "act" &&
      report.seal === inputs.model.seal &&
      report.passed === recheck,
  );
  assert.equal(report.status, recheck ? "passed" : "harness-error");
  assert.deepEqual(report.environment, environment);
  assert.deepEqual(report.input, inputs.model.input);
  const idsExpected = ids.slice(1, recheck ? 11 : 10);
  assert.deepEqual(
    report.rows.map((r: any) => r.id),
    idsExpected,
  );
  const verified = recheck ? 3 : 2;
  assert.ok(
    report.counts.actionsVerified === verified &&
      report.counts.matches === (recheck ? 10 : 8),
  );
  assert.ok(
    !report.events.some((e: any) => e.event === "forbidden") &&
      report.events.filter((e: any) => e.event === "action").length ===
        2 * verified,
  );
  assert.deepEqual(report.groups, {
    "VIS-02": true,
    "VIS-03": true,
    "VIS-04": true,
    "VIS-05": recheck,
    "VIS-06": recheck,
  });
  const checks = Object.entries(guards).slice(0, recheck ? 16 : 12);
  assert.deepEqual(
    report.guards.map((g: any) => [g.name, g.required, g.observed, g.passed]),
    checks.map(([k, v]) => [k, v, v, true]),
  );
  const expectedFiles = ["v00.before.png"];
  const rows = idsExpected.map((id, i) => {
    const row = report.rows[i],
      d = row.details;
    assert.deepEqual(row.candidate, inputs.candidates[i]);
    assert.equal(row.group, truth[id].group);
    const files = [id + ".before.png", id + ".marked.png"];
    if (id === "v07") files.push(id + ".relocated.png");
    if (d.receipt) files.push(id + ".after.png", id + ".restored.png");
    assert.deepEqual(row.files, files);
    expectedFiles.push(...files);
    assert.equal(report.sha256[files[0]], inputs.images.get(id));
    const incomplete = !recheck && id === "v09";
    assert.equal(row.verdict, incomplete ? "harness-error" : "match");
    if (incomplete)
      assert.ok(
        !d.receipt &&
          report.error === "TimeoutError" &&
          !report.events.some((e: any) => e.sample === id),
      );
    if (id === "v01") assert.equal(d.priorSemanticMatches, 0);
    if (id === "v03") assert.ok(d.frame.covered);
    if (id === "v04") assert.ok(d.frame.clipped);
    if (id === "v06") assert.ok(d.frame.shifted);
    if (id === "v10") assert.deepEqual(d.mark, report.rows[8].details.mark);
    return {
      id,
      verdict: row.verdict,
      ...match(row.candidate, d),
      marked: report.sha256[files[1]],
      ...(d.receipt ? { receipt: proof(id, d, report) } : {}),
      ...(id === "v07" ? { movement: verifyMove(d.movement) } : {}),
    };
  });
  assert.deepEqual(Object.keys(report.sha256).sort(), expectedFiles.sort());
  for (const file of expectedFiles)
    assert.equal(
      png(join(dir, file)),
      report.sha256[file],
      "evidence changed " + file,
    );
  assert.equal(report.sha256["v00.before.png"], inputs.images.get("v00"));
  assert.equal(rows.filter((r) => r.receipt).length, verified);
  return {
    status: report.status as string,
    error: (report.error ?? null) as string | null,
    elapsedMs: report.elapsedMs as number,
    groups: report.groups as Record<string, boolean>,
    metrics: report.metrics.totals as Record<string, number>,
    matches: report.counts.matches as number,
    unexecuted: recheck ? [] : ["v10"],
    guards: Object.fromEntries(checks),
    rows,
  };
}
export function collectVision(root = "reports/p3-actions", docs = archiveRoot) {
  const inputs = checkInputs(docs);
  const runs = revs.map((r) => runContext(join(root, r[0]), r));
  const dirs = runs.map((r) =>
    join(root, r.run, "p3-vision-" + r.mode, "p3-vision"),
  );
  const initialCapture = captureEvidence(dirs[0], inputs, true);
  const capture = captureEvidence(dirs[1], inputs, false);
  const fixed = (["PKG-271", "PKG-272"] as const).map((id) =>
    independent(join(root, revs[2][0]), id),
  );
  const first = actions(dirs[2], inputs, false);
  const recheck = actions(dirs[3], inputs, true);
  return {
    schema: 1,
    runs,
    initialCapture,
    capture,
    model: inputs.model,
    fixed,
    first,
    recheck,
  };
}
