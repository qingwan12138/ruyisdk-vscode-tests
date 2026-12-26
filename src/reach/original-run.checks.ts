import assert from "node:assert/strict";
import test from "node:test";
import {
  originalSession,
  programs,
  originalCause,
  parseOriginal,
} from "./original-session";
const branch = "codex/beta1-issues",
  commit = "b".repeat(40);
test("a selection has stable individual receipts across grouping, distinct approvals and replays", () => {
  const [a, b] = programs();
  const both = originalSession({ branch, commit, specs: [a.spec, b.spec] });
  const single = originalSession({ branch, commit, specs: [b.spec] });
  assert.deepEqual(single.requests[0], both.requests[1]);
  assert.notEqual(single.id, both.id);
  assert.deepEqual(
    both.requests.map((r) => r.refs),
    ["I312", "I313"],
  );
  assert.equal(single.requests[0].ticket.endsWith("-" + commit), true);
  for (const overrides of [
    { branch: "main" },
    { specs: [b.spec, b.spec] },
    { specs: [] },
    { specs: ["all"] },
    { specs: ["original-313-000000"] },
    { specs: [b.spec], refs: "S035" },
    { salt: "/tmp" },
  ])
    assert.throws(() =>
      originalSession({ branch, commit, specs: [a.spec], ...overrides }),
    );
  const sampled = originalSession({
    branch,
    commit,
    specs: [b.spec],
    salt: "1234567890abcdef",
  });
  assert.notEqual(sampled.requests[0].ticket, single.requests[0].ticket);
});
test("read-only paths reject hidden scheduling and invalid source combinations", () => {
  for (const args of [
    [],
    ["--all"],
    ["--issue", "312", "--offline", "--execute"],
    ["--issue", "312", "--issue", "313"],
    ["--new", "--issue", "312"],
    ["--resume", "../evil"],
    ["--resume", "b".repeat(16), "--execute"],
    ["--issue", "312", "--resume", "b".repeat(16)],
    ["--issue", "313", "--provider", "api"],
    ["--issue", "312", "--offline", "--provider", "codex-cli"],
  ])
    assert.throws(() => parseOriginal(args));
  assert.ok(!parseOriginal(["--issue", "312"]).execute);
  assert.equal(parseOriginal(["--issue", "312", "--execute"]).execute, true);
});
test("archived evidence may be read but never schedules or asks a model", () => {
  assert.equal(parseOriginal(["--sample"]).sample, true);
  assert.equal(parseOriginal(["--recheck", "--offline"]).recheck, true);
  for (const args of [
    ["--sample", "--execute"],
    ["--recheck", "--new"],
    ["--sample", "--recheck"],
    ["--recheck", "--issue", "312"],
    ["--sample", "--provider", "codex-cli"],
    ["--sample", "--resume", "b".repeat(16)],
  ])
    assert.throws(() => parseOriginal(args));
});
test("original evidence classifies an unrelated failure separately and cannot rebind a run", () => {
  assert.match(
    originalCause("I312", "failed", ["#312 主动取消显示安装失败"]),
    /复现/,
  );
  assert.doesNotMatch(
    originalCause("I312", "failed", ["取消后进度未关闭"]),
    /已复现/,
  );
  assert.doesNotMatch(
    originalCause("I313", "failed", ["#312 主动取消显示安装失败"]),
    /已复现/,
  );
  assert.doesNotMatch(originalCause("I313", "blocked", []), /通过|已复现/);
  assert.doesNotMatch(originalCause("I313", "passed", []), /已修复/);
});
