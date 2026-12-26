import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFrontRun, validateTask, assignment, reduceRows } from "./collect";
import { details } from "./catalog";
const run = "51947571104",
  branch = "codex/beta1-issues",
  commit = "a".repeat(40),
  spec = "S007-en,S007-base-zh";
const ticket = "f".repeat(16) + "-" + commit;
test("run, title, commit and isolated task identity cannot be rebound", () => {
  const ok = {
    run,
    commit,
    branch,
    attempt: "1",
    name: "S007-en",
    keys: "S007-en",
    schema: 1,
    platform: "linux",
    arch: "x64",
    rows: [{ task: details("S007-en"), status: "failed" }],
  };
  const title = "P3 verify frontier " + spec + " " + ticket;
  const ctx = { run, commit, branch, title };
  assert.equal(parseFrontRun(ctx), spec);
  validateTask(ok, ctx, assignment(spec, "S007-en"));
  for (const stale of [
    { title: title + "X" },
    { commit: "b".repeat(40) },
    { branch: "main" },
    { title: title.replace(spec, "S007-zh,S007-zh") },
  ])
    assert.throws(() => parseFrontRun({ ...ctx, ...stale }));
  for (const diff of [
    { run: "51947571105" },
    { commit: "b".repeat(40) },
    { branch: "main" },
    { attempt: "2" },
    { keys: "S007-zh" },
    { arch: "arm64" },
    { rows: [] },
    { rows: [{ task: details("S007-base-zh"), status: "passed" }] },
  ])
    assert.throws(() =>
      validateTask({ ...ok, ...diff }, ctx, assignment(spec, "S007-en")),
    );
});
test("high-risk coverage never counts a partial set or transferred observation as complete", () => {
  const make = (key: string, status: string, n = 1, complete = true) => ({
    key,
    status,
    run: String(51947571104 + n),
    complete,
  });
  const rows = reduceRows([
    make("S019-linux", "passed"),
    make("S019-mac", "not-run"),
    make("S074", "failed"),
    make("S074", "passed", 2),
    make("S079-active", "passed"),
    make("S008", "passed", 2, false),
    make("S024", "failed"),
  ]);
  assert.equal(rows.length, 25);
  const find = (id: string) => rows.find((r) => r.id === id)!;
  assert.equal(find("S019").all, false);
  assert.equal(find("S019").any, true);
  assert.equal(find("S079").any, false);
  assert.equal(find("S008").any, false);
  assert.equal(find("S024").layer, "source-controlled");
  assert.equal(find("S074").all, true);
  assert.equal(find("S074").first, "failed");
  assert.equal(find("S074").last, "passed");
  assert.throws(() =>
    reduceRows([make("S074", "failed"), make("S074", "passed")]),
  );
});
