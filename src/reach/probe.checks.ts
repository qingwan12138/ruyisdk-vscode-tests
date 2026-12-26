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
  findTicket,
  readMatchingRun,
  once,
  nameOf,
  accepts,
  wantsSecond,
  waitForGroup,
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
test("a pending GitHub title may settle without loosening identity checks or posting again", async () => {
  const id = String(run().id),
    sleep = async () => {};
  const queued = {
    ...run(),
    display_title: "P3 discovery replay",
    status: "queued",
    conclusion: null,
  };
  const paths: string[] = [];
  const result = await readMatchingRun(
    q,
    id,
    async (path: string) => {
      paths.push(path);
      return paths.length < 3 ? queued : run();
    },
    sleep,
  );
  assert.equal(result.display_title, nameOf(q));
  assert.equal(paths.length, 3);
  assert.equal(new Set(paths).size, 1);
  assert.ok(paths[0].endsWith("/runs/" + id));
  for (const row of [
    { ...queued, head_sha: "c".repeat(40) },
    { ...queued, head_branch: "main" },
    { ...queued, display_title: nameOf(ref.requests[1]) },
    { ...queued, status: "completed" },
  ]) {
    let reads = 0;
    await assert.rejects(
      readMatchingRun(
        q,
        id,
        async () => {
          reads++;
          return row;
        },
        sleep,
      ),
    );
    assert.equal(reads, 1);
  }
  let reads = 0;
  await assert.rejects(
    readMatchingRun(
      q,
      id,
      async () => {
        reads++;
        return queued;
      },
      sleep,
    ),
  );
  assert.equal(reads, 4);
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
test("a fresh checkout reuses the existing remote run and never posts on an incomplete search", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "probe-reuse-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let posts = 0;
  const post = () => {
    posts++;
    return "51800000004";
  };
  const read = (req: Request) =>
    findTicket(req, async (path) => {
      assert.ok(path.includes("head_sha=" + commit));
      assert.ok(path.includes("branch=codex%2Fbeta1-issues"));
      return { total_count: 1, workflow_runs: [run()] };
    });
  assert.equal(await once(dir, q, true, post, read), "51800000001");
  const next = ref.requests[1];
  for (const bad of [
    {},
    { total_count: 1, workflow_runs: [] },
    { total_count: 1001, workflow_runs: [] },
    { total_count: 2, workflow_runs: [run(), run()] },
  ])
    await assert.rejects(
      once(dir, next, true, post, (req) => findTicket(req, async () => bad)),
    );
  await assert.rejects(
    once(dir, next, true, post, async () => {
      throw Error("offline");
    }),
  );
  assert.equal(
    await once(dir, next, false, post, async () => "51800000002"),
    "51800000002",
  );
  assert.equal(posts, 0);
});
test("look beyond the first page and refuse ambiguous remote dispatches", async () => {
  const first = Array.from({ length: 100 }, (_, i) =>
    run(ref.requests[1], 51800000100 + i),
  );
  const lookup = (extra: ReturnType<typeof run>[]) =>
    findTicket(q, async (url) => ({
      total_count: 100 + extra.length,
      workflow_runs: url.endsWith("page=1") ? first : extra,
    }));
  assert.equal(await lookup([run()]), "51800000001");
  await assert.rejects(lookup([run(), run(q, 51800000002)]));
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
test("a missing control retains only the available run and cannot produce a paired success", async () => {
  for (const first of [false, true]) {
    const saved: string[] = [];
    const blocked = ref.requests[Number(first)];
    const ok = ref.requests[Number(!first)];
    const failure = Error("missing counterpart");
    await assert.rejects(
      waitForGroup(
        ref.requests,
        async (request) => {
          if (request === blocked) throw failure;
          return "51800000002";
        },
        async (request, id) => {
          assert.equal(request, ok);
          saved.push(id);
        },
      ),
      (e) => e === failure,
    );
    assert.deepEqual(saved, ["51800000002"]);
  }
  const ids = await waitForGroup(
    ref.requests,
    async (request) => (request === q ? "51800000001" : "51800000002"),
    async () => assert.fail("complete group"),
  );
  assert.deepEqual(ids, ["51800000001", "51800000002"]);
});
test("paired outputs must match the requested mode, official version, case and revision", () => {
  const rows = ref.requests.map((r, i) => ({
    run: String(51800000001 + i),
    commit,
    id: "S038",
    version: i ? "0.1.8" : "0.1.9-beta.1",
    status: i ? "passed" : "failed",
    program: "program",
    observer: "observer",
    indexRowsSha256: "index",
    vscode: "1.149.0",
    extester: "8.32.0",
    ruyiDigest: "ruyi",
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
    { pkg: "emulator/qemu-system-riscv-upstream@11.1.0" },
    { indexRowsSha256: "changed" },
    { ruyiDigest: undefined },
    { observer: "different" },
  ])
    assert.throws(() =>
      inspectPairs(ref.requests, ids, [{ ...rows[0], ...change }, rows[1]]),
    );
  assert.throws(() => inspectPairs(ref.requests, ids, rows.slice(1)));
});
