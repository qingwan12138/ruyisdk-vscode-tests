import test from "node:test";
import assert from "node:assert/strict";
import {
  parseFocus,
  routeEvents,
  dispatchPlan,
  retryKeys,
  nextAction,
  verifyResult,
  progress,
  policy,
  reportLine,
} from "./focus";
import { bind } from "../reach/probe";
import type { Receipt } from "./collect";
import { readJson } from "../planner/input";
const sha = "7".repeat(40),
  branch = "codex/local",
  run = "51951063711";
const sample = () =>
  structuredClone(readJson("docs/p3-6/frontier/feed.json") as any);
const selected = ["S023-bash-preview", "S023-sh-preview"];
const receipt = (key: string, status = "passed", error?: string) =>
  ({
    key,
    id: key.slice(0, 4),
    status,
    commit: sha,
    run,
    complete: ["passed", "failed"].includes(status),
    raw: "b".repeat(64),
    proof: { report: "a".repeat(64), raw: "a".repeat(64) },
    error,
  }) as Receipt;
test("a one-shot local batch accepts reviewed keys only, capped with a read-only default", () => {
  const o = parseFocus(["--case", "S001,S023-sh"]);
  assert.equal(!!o.execute, false);
  for (const args of [
    [],
    ["--case", "all"],
    ["--case", "*"],
    ["--case", "S001,S001"],
    ["--case", "S023"],
    ["--case", "S019-mac", "--case", "S025"],
    ["--events", "--case", "S025"],
    ["--case", "S001,S020", "--budget", "1"],
    ["--budget", "0", "--events"],
    ["--events", "--budget", "1"],
    ["--events", "--budget", "7"],
    ["--offline", "--execute", "--events"],
    ["--resume", "../x"],
    ["--resume", "1".repeat(16), "--events"],
    ["--offline", "--case", "S001"],
    ["--case", "S001", "--budget", "4.1"],
  ])
    assert.throws(() => parseFocus(args), args.join(" "));
  assert.doesNotThrow(() => parseFocus(["--events", "--offline"]));
  assert.doesNotThrow(() =>
    parseFocus(["--resume", "f".repeat(16), "--offline"]),
  );
});
test("verified extension, CLI and open #307 select only the approved Bash/sh pair", () => {
  const data = sample(),
    f = routeEvents(data);
  assert.deepEqual(f.keys, selected);
  assert.equal(f.matched.length, 3);
  assert.equal(f.queue.length, 10);
  assert.equal(f.policy, policy);
  for (const k of [
    "tag",
    "asset",
    "body",
    "closed",
    "missing",
    "duplicate",
    "target",
  ]) {
    const copy = sample(),
      t = copy.feed.tickets.find((t: any) => t.number === 307),
      cli = copy.feed.tags.find(
        (t: any) => t.kind === "cli" && t.version.startsWith("0.56"),
      );
    if (k === "tag") cli.sha = sha;
    if (k === "asset") cli.asset = "sha256:" + "f".repeat(64);
    if (k === "body") t.digest = "f".repeat(64);
    if (k === "closed") t.state = "closed";
    if (k === "missing")
      copy.feed.tickets = copy.feed.tickets.filter(
        (row: any) => row.number !== 307,
      );
    if (k === "target")
      copy.feed.tags.find(
        (t: any) => t.kind === "extension" && t.version.includes("beta"),
      ).sha = sha;
    if (k === "duplicate") {
      copy.feed.tickets.push({ ...t });
      assert.throws(() => routeEvents(copy));
      continue;
    }
    assert.deepEqual(routeEvents(copy).keys, [], k);
  }
});
test("new unknown inputs cannot enter a ticket, and unrelated activity does not re-arm prior work", () => {
  const data = sample(),
    f = routeEvents(data);
  data.feed.tickets.push({
    ...data.feed.tickets[0],
    number: 999999,
    state: "open",
  });
  const extra = routeEvents(data);
  assert.equal(
    extra.queue.at(-1)?.reason === "no-plan" ||
      extra.queue.some((e) => e.reason === "no-plan"),
    true,
  );
  assert.equal(extra.fingerprint, f.fingerprint);
  assert.deepEqual(extra.keys, selected);
});
test("commit, contract, ticket and exact key order must be bound during recovery", () => {
  const state = { branch, commit: sha, keys: ["S051-zh", "X001"], budget: 4 };
  const first = dispatchPlan(state);
  assert.equal(first.requests[0].spec, state.keys.join(","));
  const second = dispatchPlan(state, ["X001"], run);
  assert.notEqual(first.id, second.id);
  assert.equal(second.requests[0].spec, "X001");
  assert.throws(() => dispatchPlan({ ...state, branch: "main" }));
  assert.throws(() => dispatchPlan({ ...state, keys: ["S001,S010"] }));
  assert.throws(() => dispatchPlan(state, ["S007-zh"], run));
  assert.throws(() => dispatchPlan({ ...state, budget: 2 }, ["X001"], run));
  const req = first.requests[0],
    rows = state.keys.map((k) => receipt(k));
  const verified = {
    ctx: {
      run,
      commit: sha,
      branch,
      title: "P3 verify frontier " + req.spec + " " + req.ticket,
    },
    rows,
    failures: [],
  };
  verifyResult(req, run, verified);
  for (const change of [
    { rows: [rows[0]] },
    { rows: [...rows, rows[0]] },
    { ctx: { ...verified.ctx, commit: "4".repeat(40) } },
    {
      ctx: {
        ...verified.ctx,
        title:
          "P3 verify frontier " +
          req.spec +
          " " +
          bind(branch, sha, [{ refs: "frontier", spec: "S001" }]).requests[0]
            .ticket,
      },
    },
    { failures: ["missing"] },
    { rows: [rows[0], { ...rows[1], run: "51515151515" }] },
  ])
    assert.throws(() => verifyResult(req, run, { ...verified, ...change }));
});
test("retry only proven transient transfer errors once, never accept a missing business result", () => {
  const first = [
    receipt("S001", "environment", "curl exit 28"),
    receipt("S008", "failed", "TLS"),
    receipt("S025", "script", "ETIMEDOUT"),
    receipt("S074", "environment", "等待界面超时"),
    receipt("S037", "blocked", "HTTP 403"),
  ];
  assert.deepEqual(retryKeys(first, 1), ["S001"]);
  assert.deepEqual(retryKeys(first, 0), []);
  assert.deepEqual(retryKeys([{ ...first[0], raw: "" }], 1), []);
  assert.deepEqual(retryKeys([{ ...first[0], proof: {} }], 1), []);
  assert.equal(nextAction(first[0]), "environment");
  assert.equal(nextAction(first[1]), "review");
  assert.equal(nextAction(first[2]), "script");
  assert.equal(nextAction(receipt("S024", "failed")), "review");
  assert.equal(nextAction(receipt("S077", "not-run")), "insufficient");
  const second = [{ ...first[0], run: "51951063712" }];
  const p = progress(first, second, 6);
  assert.equal(p.complete, false);
  assert.deepEqual(p.remaining, []);
  assert.equal(p.fresh.length, 5);
  assert.equal(p.initial[0].run, run);
  assert.throws(() => progress(first, [receipt("S025")], 6));
  assert.throws(() => progress(first, [first[0]], 6));
  assert.ok(
    !reportLine({ ...first[1], error: "unsafe\n|<img>" }).includes("<img>"),
  );
});
test("a verified assertion failure closes execution once; the decision remains failed", () => {
  const first = [
    receipt("S001", "environment", "curl exit 28"),
    receipt("S008", "failed"),
  ];
  const next = [{ ...receipt("S001"), run: "51951063712" }];
  const p = progress(first, next, 3);
  assert.equal(p.complete, true);
  assert.equal(p.success, false);
  assert.equal(p.initial[0].status, "environment");
  assert.deepEqual(
    p.fresh.map((r) => r.status),
    ["passed", "failed"],
  );
});
