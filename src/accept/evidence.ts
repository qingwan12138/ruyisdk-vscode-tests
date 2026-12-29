import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { repository } from "../author/evidence";
import { hash } from "../target";
import { variants, followups } from "../frontier/catalog";
import { readJson, sha } from "../planner/input";
import { save } from "../planner/run";
import { gapsPlan, gapModules, edgePlan, edgeModules } from "../source/gaps";
import { bilingualControls, controls, judgeIndex } from "../controls/contract";
import { count } from "./data";
import { expected, missing } from "../source/run";
import { type Trial, tally } from "../source/records";
import { revisions, source } from "../source/reference";
import { observe } from "../explore/ledger";
import { reconcile, type Checkpoint } from "../explore/control";
import { fromDisk, verifyBundle } from "../explore/bundle";
import { reviewData } from "../explore/report";
import { events, select, validateCursor, closeCycle } from "../explore/events";
import { finished } from "../explore/cycle";
import { fixedData, sourceOutcome, combine } from "./data";

export function ids(list: string) {
  const items = list.split(",");
  assert.ok(
    items.length > 0 &&
      items.length <= 8 &&
      items.every((id) => /^[1-9]\d{7,15}$/.test(id)),
  );
  assert.equal(items.length, new Set(items).size, "重复的批次");
  return items;
}
async function ghRead(args: string[]) {
  for (let i = 0; ; i++) {
    try {
      return execFileSync("gh", args, {
        windowsHide: true,
        encoding: "utf8",
        timeout: 120000,
        stdio: "pipe",
        maxBuffer: 16777216,
      });
    } catch (e) {
      if (
        i >= 2 ||
        !/ETIMEDOUT|timed out|EOF|HTTP 50[234]|TLS|ECONNRESET/.test(String(e))
      )
        throw Error(
          "无法取得 Actions 记录，请检查凭据、网络及产物保留期 " +
            args.slice(0, 3).join(" "),
        );
      await delay((i + 1) * 1500);
    }
  }
}
const root = (run: string) => join("reports", "p3-actions", run);
const read = (run: string, file: string) =>
  readJson(join(root(run), file)) as any;
const wizardGroups = [
  "p3-controls-filter",
  "p3-controls-query",
  "p3-controls-selection",
  "p3-controls-create",
];
const artifacts = new Set([
  ...wizardGroups,
  "p3-controls-focus",
  "p3-controls-zh",
  "p2-review",
  "p2-preview",
  "p2-verdict",
  "p3-selection",
  "p3-cursor",
  "p3-round-3",
  "p3-source-checks",
]);
export async function fetchRun(
  run: string,
  workflow: string,
  offline: boolean,
) {
  const dir = root(run);
  fs.mkdirSync(dir, { recursive: true });
  const path = join(dir, "context.json");
  if (!offline) {
    const m = JSON.parse(
      await ghRead(["api", "repos/" + repository + "/actions/runs/" + run]),
    );
    assert.equal(String(m.id), run);
    assert.equal(m.event, "workflow_dispatch");
    assert.equal(m.status, "completed", "任务未结束 " + run);
    assert.equal(m.run_attempt, 1, "请使用新批次，避免混入复跑证据");
    assert.equal(m.head_repository.full_name, repository);
    assert.equal(m.path, ".github/workflows/" + workflow + ".yml");
    save(path, {
      run,
      workflow,
      branch: m.head_branch,
      commit: m.head_sha,
      repository,
      conclusion: m.conclusion,
      at: m.updated_at,
      ...(workflow === "p3-replay" &&
      typeof m.display_title === "string" &&
      /^P3 verify (?:vision|lab|frontier) /.test(m.display_title)
        ? { title: m.display_title }
        : {}),
    });
  }
  const ctx = read(run, "context.json");
  assert.ok(
    ctx.run === run &&
      ctx.repository === repository &&
      ctx.workflow === workflow,
  );
  assert.match(ctx.commit, /^[0-9a-f]{40}$/);
  const fetch = async (name: string) => {
    assert.ok(
      artifacts.has(name) ||
        (workflow === "p3-replay" &&
          ([
            "p3-lab-S018",
            "p3-lab-S053",
            "p3-lab-X002",
            "p3-lab-X003",
            "p3-lab-S023",
            "p3-vision-act",
            "p3-vision-recheck",
            "p3-vision-capture",
            "p3-front-controls",
          ].includes(name) ||
            [...variants, ...followups].some(
              (key) => name === "p3-front-" + key,
            ))) ||
        (workflow === "p3-replay" &&
          /^p3-verify-(?:S035|S038|S061|I312|I313)$/.test(name)) ||
        /^p3-raw-[a-z]+-[a-f0-9]{16}$/.test(name) ||
        /^p3-independent-PKG-27[12]$/.test(name),
    );
    const to = join(dir, name);
    if (fs.existsSync(to)) return;
    assert.ok(!offline, "本地缺少 " + to);
    const part = to + ".stage-" + randomUUID();
    await ghRead([
      "run",
      "download",
      run,
      "--repo",
      repository,
      "-n",
      name,
      "-D",
      part,
    ]);
    fs.renameSync(part, to);
  };
  return { ctx, fetch };
}
export async function fixed(run: string, offline: boolean) {
  const { ctx, fetch } = await fetchRun(run, "p0", offline);
  for (const item of ["p2-verdict", "p2-preview", "p2-review"])
    await fetch(item);
  const coverage = read(run, "p2-review/coverage.json");
  const aggregate = fixedData(
    run,
    read(run, "p2-preview/records.json"),
    read(run, "p2-verdict/verdict.json"),
    coverage,
  );
  assert.ok(fs.existsSync(join(root(run), "p2-preview", "index.html")));
  return { ctx, ...aggregate };
}
export async function sources(
  run: string,
  offline: boolean,
  gaps = false,
  edges = false,
) {
  assert.ok(!(gaps && edges));
  const plan = edges ? edgePlan : gaps ? gapsPlan : expected;
  const { ctx, fetch } = await fetchRun(run, "p3-replay", offline);
  await fetch("p3-source-checks");
  const report = read(run, "p3-source-checks/results.json");
  assert.equal(String(report.run), run);
  assert.equal(report.commit, ctx.commit);
  assert.equal(report.platform, "linux");
  assert.equal(report.arch, "x64");
  assert.deepEqual(report.revisions, revisions);
  assert.deepEqual(report.planned, plan);
  assert.ok(
    report.complete && String(report.runtime).startsWith("VS Code 1.149.0 "),
  );
  const rows = report.rows as Trial[];
  assert.equal(
    rows.length,
    Object.values(plan).reduce((a, b) => a + b),
  );
  assert.deepEqual(missing(rows, plan), []);
  assert.deepEqual(report.counts, tally(rows));
  if (edges || gaps)
    assert.equal(
      Object.keys(report.blobs).length,
      edges ? edgeModules : gapModules,
    );
  else assert.ok(Object.keys(report.blobs).length > 10);
  for (const [key, digest] of Object.entries(report.blobs)) {
    const [revision, file] = key.split(":");
    assert.ok(Object.values(revisions).includes(revision));
    assert.equal(
      sha(source(file, revision === revisions.base ? "base" : "target")),
      digest,
    );
  }
  const cases = Object.entries(plan).map(([id, n]) => {
    const records = rows.filter((r) => r.id === id);
    const layer = ["S002", "S003", "S006"].includes(id)
      ? "static"
      : ["S004", "S005"].includes(id)
        ? "tool"
        : "host-fixture";
    for (const r of records) {
      assert.equal(r.layer, layer);
      assert.deepEqual(
        read(run, "p3-source-checks/" + rows.indexOf(r) + ".json"),
        r,
      );
    }
    return {
      id,
      layer,
      status: sourceOutcome(records, n),
      variants: records.map((r) => ({
        index: rows.indexOf(r),
        name: r.variant,
        status: r.status,
        detail: r.error?.split("\n")[0],
      })),
    };
  });
  return {
    run,
    ctx,
    cases,
    group: edges ? "edges" : gaps ? "gaps" : "core",
    counts: report.counts,
    engine: report.runtime,
  };
}
export function author() {
  const folder = "docs/p3-6/author";
  const lines = fs
    .readFileSync(join(folder, "SHA256SUMS"), "utf8")
    .trim()
    .split(/\r?\n/);
  const checked = new Set<string>();
  for (const line of lines) {
    const m = /^([0-9a-f]{64})  ([a-zA-Z0-9-]+\.(?:png|patch|json))$/.exec(
      line,
    );
    assert.ok(m);
    assert.ok(!checked.has(m[2]));
    checked.add(m[2]);
    assert.equal(hash(join(folder, m[2])), m[1], "证据摘要不符 " + m[2]);
  }
  for (const name of [
    "report.json",
    "original.json",
    "repair.json",
    "repair.patch",
    "candidate.patch",
    "fault.patch",
    "ui-live.json",
    "ui-retest.json",
    "ui-fault.json",
  ])
    assert.ok(checked.has(name));
  const r = readJson(join(folder, "report.json")) as any;
  assert.equal(r.trials.length, 6);
  assert.deepEqual(
    r.trials.map((t: any) => t.status),
    ["failed", "failed", "failed", "passed", "script", "passed"],
  );
  assert.equal(r.scenario, "S042");
  assert.equal(r.count, 13);
  assert.ok(
    r.trials.every(
      (x: any) => x.assertions === r.assertions && x.assertionCount === r.count,
    ),
  );
  assert.equal(new Set(r.trials.map((t: any) => t.run)).size, 6);
  return {
    base: r.base,
    logic: r.business,
    hash: r.assertions,
    live: r.live,
    trials: r.trials.map((t: any) => ({
      run: t.run,
      label: t.label,
      commit: t.commit,
      revision: t.revision,
      status: t.status,
      passed: t.passed,
      total: t.assertionCount,
    })),
  };
}
export async function cycles(runs: string[], offline: boolean) {
  const b = verifyBundle(fromDisk());
  let done: string[] = [];
  let previous: string | null = null;
  let commit = "",
    branch = "";
  const chain = [];
  const assessments: ReturnType<typeof reviewData>[] = [];
  for (const run of runs) {
    const { ctx, fetch } = await fetchRun(run, "p3-replay", offline);
    if (!commit) {
      commit = ctx.commit;
      branch = ctx.branch;
    }
    assert.ok(ctx.commit === commit && ctx.branch === branch);
    for (const item of ["p3-selection", "p3-cursor"]) await fetch(item);
    const f = read(run, "p3-selection/selection.json");
    const inbox = read(run, "p3-cursor/inbox.json");
    const origin = {
      run,
      branch,
      revision: commit,
      attempt: "1",
      digest: b.digest,
    };
    const cursor = validateCursor(read(run, "p3-cursor/cursor.json"), origin);
    assert.deepEqual(f.ctx, origin);
    assert.deepEqual(inbox.origin, origin);
    assert.equal(f.prior.parent, previous);
    assert.deepEqual(f.prior.done, done);
    const plan = select(
      events(f.feed, b, "2026-12-13T00:00:00Z", f.until),
      done,
      b,
    );
    assert.deepEqual(f.plan, plan);
    let decided: string[] = [];
    let trials = 0;
    if (plan.refs.length) {
      await fetch("p3-round-3");
      const cp = read(run, "p3-round-3/checkpoint.json") as Checkpoint;
      assert.equal(cp.context.run, run);
      assert.equal(cp.context.revision, commit);
      assert.equal(cp.phase, 3);
      assert.deepEqual(cp.context.only, plan.refs);
      assert.equal(cp.context.scope, "all");
      assert.equal(cp.context.branch, branch);
      assert.equal(cp.context.digest, b.digest);
      assert.ok(cp.records.length <= 64);
      for (const r of cp.records) {
        assert.ok(r.run === run && r.revision === commit && r.attempt === "1");
        assert.equal(r.directory, "p3-raw-" + r.slot.id);
        if (Object.keys(r.hashes).length) await fetch(r.directory);
      }
      const rebuilt = reconcile(b, cp.context, 3, (s, o) =>
        observe(root(run), s, o, b),
      );
      assert.deepEqual(
        JSON.parse(JSON.stringify(rebuilt)),
        cp,
        "运行原件和汇总不符 " + run,
      );
      const data = reviewData(cp, b);
      const report = read(run, "p3-round-3/report.json");
      assert.deepEqual(JSON.parse(JSON.stringify(data)), report);
      decided = finished(plan, cp);
      trials = cp.records.length;
      assessments.push(data);
    }
    assert.deepEqual(inbox.decisions, decided);
    assert.equal(inbox.drill, f.status.drill);
    const fixed = [];
    if (inbox.drill) {
      assert.ok(
        f.status.modelRequests === 0 &&
          f.status.generated === false &&
          f.status.result === "unavailable",
      );
      for (const id of ["PKG-271", "PKG-272"]) {
        const name = "p3-independent-" + id;
        await fetch(name);
        const dirs = fs
          .readdirSync(join(root(run), name))
          .filter((f) => /^p1-ui-[a-zA-Z0-9]+$/.test(f));
        assert.equal(dirs.length, 1);
        const folder = name + "/" + dirs[0] + "/";
        const r = read(run, folder + "report.json");
        assert.equal(r.cases.length, 1);
        const c = r.cases[0];
        assert.deepEqual(
          [r.run, r.revision, r.backend, r.ruyi.version, r.version, c.id],
          [run, commit, "real", "0.55.0", "0.1.9-beta.1", id],
        );
        assert.equal(c.screenshot, "0.1.9-beta.1-" + id + ".png");
        const files = ["calls.jsonl", "raw.log", "report.json", c.screenshot];
        const proofs = Object.fromEntries(
          files.map((file) => {
            const p = join(root(run), folder, file);
            assert.ok(fs.statSync(p).size > 0);
            return [file, hash(p)];
          }),
        );
        fixed.push({ id, status: c.status, folder, proofs });
      }
    }
    assert.deepEqual(closeCycle(plan, origin, decided), cursor);
    done = cursor.done;
    previous = run;
    chain.push({
      run,
      trials,
      fixed,
      refs: plan.refs,
      duplicates: plan.duplicates,
      decided,
      done: done.length,
      missing: inbox.missing.length,
      drill: inbox.drill,
    });
  }
  assert.ok(assessments.length > 0);
  return { commit, branch, chain, assessments };
}
export function coverage(
  events: Awaited<ReturnType<typeof cycles>>,
  batches: Awaited<ReturnType<typeof sources>>[],
  generated: ReturnType<typeof author>,
  wizards: Awaited<ReturnType<typeof wizardBatch>>[] = [],
) {
  return events.assessments[0].scenarios.map((s) => {
    const attempts = events.assessments.flatMap((x) =>
      x.scenarios
        .filter((y) => s.id === y.id && y.ids.length > 0)
        .map((y) => ({
          run: x.context.run,
          first: y.first,
          status: y.outcome,
          confirmed: y.confirmed,
          steps: y.ids,
        })),
    );
    const checks = batches.flatMap((x) =>
      x.cases.filter((y) => s.id === y.id).map((y) => ({ ...y, run: x.run })),
    );
    const ui = wizards.flatMap((x) =>
      x.cases.filter((y) => y.id === s.id).map((y) => ({ ...y, run: x.run })),
    );
    // Retries can supply missing evidence, never erase failed business assertions.
    const observed = ui.filter(
      (x) => x.status === "failed" || x.status === "passed",
    );
    const live: string[] = s.id === "S042" ? generated.live : [];
    // A negative live check always survives a green locator exercise or a different path.
    const status = combine([
      ...attempts.map((t) => t.status),
      ...checks.map((t) => t.status),
      ...(observed.length ? observed : ui).map((t) => t.status),
      ...live,
    ]);
    return {
      id: s.id,
      title: s.title,
      risk: s.risk,
      layer: s.layer,
      backend: s.backend,
      limit: s.limit,
      preconditions: s.preconditions,
      expected: s.expected,
      steps: s.steps,
      status,
      attempts,
      checks,
      ui,
      generated: !!live.length,
    };
  });
}

export function wizardLayout(
  index: boolean,
  focus?: readonly string[] | "grouped",
) {
  if (focus === "grouped") {
    assert.ok(!index);
    return {
      groups: [...wizardGroups, "p3-controls-zh"],
      keys: [
        ...Object.keys(controls),
        ...bilingualControls.map((k) => k + "-zh"),
      ].sort(),
    };
  }
  if (focus) {
    assert.ok(
      !index && focus.length > 0 && new Set(focus).size === focus.length,
    );
    assert.ok(
      focus.every(
        (k) =>
          Object.hasOwn(controls, k) ||
          bilingualControls.some((id) => k === id + "-zh"),
      ),
    );
  }
  return {
    groups: index || focus ? ["p3-controls-focus"] : wizardGroups,
    keys: focus
      ? [...focus].sort()
      : index
        ? ["S043"]
        : Object.keys(controls).sort(),
  };
}

export async function wizardBatch(
  run: string,
  offline: boolean,
  index = false,
  focus?: readonly string[] | "grouped",
) {
  const { groups, keys } = wizardLayout(index, focus);
  const { ctx, fetch } = await fetchRun(run, "p3-replay", offline);
  const cases = [];
  for (const group of groups) {
    await fetch(group);
    const jsons = fs
      .readdirSync(join(root(run), group), { withFileTypes: true })
      .filter((f) => f.isDirectory());
    for (const dir of jsons) {
      assert.match(dir.name, /^p1-ui-[\w-]{6}$/);
      const prefix = group + "/" + dir.name + "/";
      const r = read(run, prefix + "report.json");
      assert.ok(
        r.run === run &&
          r.revision === ctx.commit &&
          r.attempt === 1 &&
          r.trial === 1,
      );
      assert.equal(r.backend, "fixture");
      assert.equal(r.mode, "ui");
      assert.equal(r.cases.length, 1);
      const c = r.cases[0],
        id = String(c.id).slice(3);
      const key =
        focus && bilingualControls.includes(id) && r.language === "zh-cn"
          ? id + "-zh"
          : id;
      if (focus) assert.equal(r.language, key.endsWith("-zh") ? "zh-cn" : "en");
      if (focus === "grouped")
        assert.equal(group === "p3-controls-zh", key.endsWith("-zh"));
      assert.ok(
        (index ? id === "S043" : Object.hasOwn(controls, id)) &&
          c.id === "P3-" + id &&
          r.requested.case === c.id,
      );
      const base = join(root(run), prefix);
      assert.ok(fs.statSync(join(base, "raw.log")).size > 0);
      if (c.status === "not-run") {
        assert.equal(r.counts["not-run"], 1);
        assert.equal(r.exitCode, 2);
        cases.push({
          id: key,
          status: "not-run",
          prefix,
          files: [] as string[],
          detail: r.failureKind + " · " + String(r.error).split("\n")[0],
          sha256: hash(join(base, "report.json")),
        });
        continue;
      }
      assert.equal(
        r.installed,
        "ruyisdk.ruyisdk-vscode-extension@0.1.9-beta.1",
      );
      assert.equal(
        r.sha256,
        "394668711cc02c47f568e20c57f369e5f94e53eea021dbf7c5eda46543300115",
      );
      assert.deepEqual(
        [
          r.vscode,
          r.extester,
          r.arch,
          r.platform,
          r.ruyi.simulated,
          r.ruyi.version,
        ],
        ["1.149.0", "8.32.0", "x64", "linux", true, "0.55.0"],
      );
      const proof = read(run, prefix + c.id + ".json.result");
      for (const k of Object.keys(proof)) assert.deepEqual(proof[k], c[k]);
      assert.ok(
        ["passed", "failed", "script", "environment", "blocked"].includes(
          c.status,
        ),
      );
      assert.equal(r.counts[c.status], 1);
      assert.equal(c.screenshot, "0.1.9-beta.1-" + c.id + ".png");
      const files: string[] = [];
      const steps = c.actual.steps ?? [];
      for (const img of [c.screenshot, ...steps.map((s: any) => s.image)]) {
        assert.match(img, /^[\w.-]+\.png$/);
        const bytes = fs.readFileSync(join(base, img));
        assert.ok(bytes.length > 1000 && bytes.readUInt32BE(0) === 0x89504e47);
        files.push(img);
      }
      const trace = c.actual.trace ?? [];
      if (index && (c.status === "passed" || c.status === "failed")) {
        const { cli, observed } = c.actual;
        assert.deepEqual(
          steps.map((s: any) => s.stage),
          ["initial", "cached", "empty", "failed", "recovered", "final"],
        );
        assert.deepEqual(steps[1].data.rows, ["toolchain", "cedar-mill-24"]);
        assert.deepEqual(steps[2].data.rows, []);
        assert.deepEqual(observed, {
          empty: steps[2].data.message,
          failed: steps[3].data.message,
          recovered: steps[5].data.message,
          rows: steps[5].data.rows,
        });
        assert.deepEqual(
          [...new Set(cli.map((s: any) => s.mode))],
          ["cached", "unavailable", "recovered"],
        );
        const cmd = ["--porcelain", "list", "--name-contains", ""];
        for (const row of cli) assert.deepEqual(row.args, cmd);
        const invocations = fs
          .readFileSync(join(base, "calls.jsonl"), "utf8")
          .trim()
          .split(/\r?\n/)
          .map((s) => JSON.parse(s).args);
        assert.ok(
          invocations.filter(
            (args) => JSON.stringify(args) === JSON.stringify(cmd),
          ).length >= cli.length,
        );
        const logs = fs
          .readdirSync(base)
          .filter((n) => n.endsWith("-RuyiSDK.log"));
        assert.ok(
          logs.some((f) =>
            fs
              .readFileSync(join(base, f), "utf8")
              .includes("Failed to list packages: P3_INDEX_UNAVAILABLE"),
          ),
        );
        if (c.status === "passed") {
          judgeIndex(observed);
          assert.equal(r.runnerExit, 0);
        } else assert.throws(() => judgeIndex(observed), assert.AssertionError);
      }
      if (!index && c.status === "passed") {
        assert.ok(steps.length && trace.length);
        assert.equal(r.runnerExit, 0);
        const calls = fs
          .readFileSync(join(base, "calls.jsonl"), "utf8")
          .trim()
          .split(/\r?\n/)
          .map((line) => JSON.parse(line));
        assert.ok(
          trace.every((x: any) =>
            calls.some(
              (y) => JSON.stringify(x.args) === JSON.stringify(y.args),
            ),
          ),
        );
        assert.deepEqual(c.actual.unexpected, []);
      }
      const error = String(c.error ?? "").split("\n")[0];
      cases.push({
        id: key,
        status: String(c.status),
        prefix,
        files,
        detail:
          index && c.actual.observed
            ? "列表失败时显示 " +
              c.actual.observed.failed +
              "，恢复后显示 " +
              c.actual.observed.recovered
            : error || c.actual.errorNotice?.text || controls[id],
        sha256: hash(join(base, "report.json")),
      });
    }
  }
  cases.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(
    cases.map((t) => t.id),
    keys,
  );
  return { run, ctx, cases, counts: count(cases) };
}
