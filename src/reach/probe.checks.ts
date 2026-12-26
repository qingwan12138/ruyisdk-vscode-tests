import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { repository } from "../author/evidence";
import {
  parseProbe,
  planFor,
  bind,
  pickRun,
  once,
  nameOf,
  accepts,
  wantsSecond,
  inspectPairs,
  type Request,
} from "./probe";

const commit = "a".repeat(40),
  branch = "codex/beta1-issues";
const plan = (...args: string[]) => planFor(parseProbe(args));
const jobs = plan("--case", "S038", "--live", "--compare");
const ref = bind(branch, commit, jobs);
const q = ref.requests[0];
const run = (r: Request = q, id = 51800000001) => ({
  id,
  head_sha: commit,
  head_branch: branch,
  head_repository: { full_name: repository },
  path: ".github/workflows/p3-replay.yml",
  status: "completed",
  conclusion: "failure",
  run_attempt: 1,
  event: "workflow_dispatch",
  display_title: nameOf(r),
});

test("only the three approved scenarios can be scheduled, with explicit execution", () => {
  assert.ok(!parseProbe(["--case", "S038"]).execute);
  assert.deepEqual(
    plan("--case", "S035").map((x) => x.refs),
    ["S035"],
  );
  assert.deepEqual(plan("--issue", "312"), plan("--case", "S035"));
  assert.deepEqual(
    plan("--issue", "313"),
    plan("--case", "S038", "--live", "--compare"),
  );
  assert.deepEqual(
    jobs.map((x) => x.spec),
    ["live", "live-0.1.8"],
  );
  assert.deepEqual(
    plan("--case", "S038", "--compare").map((x) => x.spec),
    ["0.1.9-beta.1", "0.1.8"],
  );
  assert.equal(plan("--case", "S035,S038,S061").length, 1);
  for (const args of [
    [],
    ["--case", "all"],
    ["--issue", "115"],
    ["--case", "S061", "--compare"],
    ["--case", "S035", "--live"],
    ["--case", "S038", "--confirm"],
    ["--case", "S038", "--issue", "313"],
    ["--case", "S035", "--case", "S038"],
    ["--case", "S035", "--backend", "fixture"],
    ["--case", "S035", "--new"],
    ["--resume", "../../evil"],
  ])
    assert.throws(() => plan(...args));
  for (const b of [
    "main",
    "refs/heads/main",
    "release",
    "codex/../main",
    "codex/p3-s042-auto",
  ])
    assert.throws(() => bind(b, commit, jobs));
});
test("recovery only adopts one matching ticket on exactly this scenario and commit", () => {
  const different = ref.requests[1];
  assert.notEqual(q.ticket, different.ticket);
  assert.equal(bind(branch, commit, jobs).id, ref.id);
  assert.notEqual(bind(branch, commit, jobs, "0000000000000000").id, ref.id);
  assert.equal(
    pickRun(q, [run(different), run(q, 51800000002)]),
    "51800000002",
  );
  assert.equal(pickRun(q, [run(different)]), undefined);
  assert.throws(() => pickRun(q, [run(), run(q, 51800000002)]));
  for (const bad of [
    { head_sha: "f".repeat(40) },
    { head_branch: "main" },
    { head_repository: { full_name: "other/fork" } },
    { run_attempt: 2 },
    { event: "push" },
    { path: ".github/workflows/p0.yml" },
  ])
    assert.throws(() => pickRun(q, [{ ...run(), ...bad }]));
  assert.throws(() => accepts(q, run(different), "51800000001"));
});
test("one lost dispatch response never turns into an automatic second POST", async () => {
  const dir = mkdtempSync(join(tmpdir(), "probe-once-"));
  try {
    let posts = 0;
    const send = () => {
      posts++;
      throw Error("EOF");
    };
    await assert.rejects(once(dir, q, true, send, async () => undefined));
    assert.equal(posts, 1);
    assert.equal(
      await once(dir, q, true, send, async () => "51800000001"),
      "51800000001",
    );
    assert.equal(
      await once(dir, q, false, send, async () => undefined),
      "51800000001",
    );
    assert.equal(posts, 1);
    await assert.rejects(
      once(dir, ref.requests[1], false, send, async () => undefined),
    );
    assert.equal(posts, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("a conditional independent rerun is never launched for unavailable evidence", () => {
  const conditional = plan("--case", "S061", "--confirm");
  assert.equal(conditional.length, 2);
  assert.equal(wantsSecond(conditional, "failed"), true);
  for (const s of [
    "passed",
    "blocked",
    "environment",
    "script",
    "not-run",
    "skipped",
    undefined,
  ])
    assert.equal(wantsSecond(conditional, s), false);
  assert.equal(wantsSecond(plan("--case", "S061"), "failed"), false);
});
test("paired outputs must match the requested mode, official version, case and revision", () => {
  const rows = ref.requests.map((r, i) => ({
    run: String(51800000001 + i),
    commit,
    id: "S038",
    version: i ? "0.1.8" : "0.1.9-beta.1",
    status: i ? "passed" : "failed",
    unpaused: true,
    pkg: "emulator/qemu-system-riscv-upstream@11.0.0",
  }));
  const ids = rows.map((r) => r.run);
  inspectPairs(ref.requests, ids, rows);
  for (const change of [
    { commit: "b".repeat(40) },
    { id: "S061" },
    { version: "0.1.8" },
    { run: "51900000001" },
    { unpaused: false },
    { pkg: "board-util/wlink@1.2.3" },
  ])
    assert.throws(() =>
      inspectPairs(ref.requests, ids, [{ ...rows[0], ...change }, rows[1]]),
    );
  assert.throws(() => inspectPairs(ref.requests, ids, rows.slice(1)));
});
