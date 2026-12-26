import { test } from "node:test";
import assert from "node:assert/strict";
import { fromDisk, verifyBundle } from "./bundle";
import {
  events,
  select,
  closeCycle,
  validateCursor,
  type Feed,
} from "./events";
import { base, beta, stable, preview } from "./protocol";

const b = verifyBundle(fromDisk());
const issue = b.tickets.find((t) => t.number === 311)!;
const time = "2026-12-17T12:00:00Z";
const sample: Feed = {
  tags: [
    {
      kind: "extension",
      version: base,
      time: "2026-11-13T06:43:33Z",
      sha: b.release.base,
      asset: "sha256:" + "1".repeat(64),
    },
    {
      kind: "extension",
      version: beta,
      time,
      sha: b.release.target,
      asset: b.release.vsix,
    },
    {
      kind: "cli",
      version: stable,
      time: "2026-12-03T10:28:33Z",
      sha: "a".repeat(40),
      asset:
        "sha256:27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292",
    },
    {
      kind: "cli",
      version: preview,
      time,
      sha: "b".repeat(40),
      asset:
        "sha256:f3d29d0943bdbeed56d5194aa3f1344abe5911c62ca33844258fafe66626445d",
    },
  ],
  tickets: [
    {
      number: issue.number,
      digest: issue.digest,
      state: issue.state,
      updated: issue.updated,
    },
  ],
};
const context = {
  run: "10101",
  attempt: "1",
  revision: "a".repeat(40),
  branch: "codex/test",
  digest: b.digest,
};
const windowStart = "2026-12-13T00:00:00Z";
const now = "2026-12-26T00:00:00Z";

test("live catch-up selects verified release data, then changed Issues independently and ignores duplicate scans", () => {
  const initial = select(events(sample, b, windowStart, time), [], b);
  assert.ok(initial.refs.includes("S034") && !initial.refs.includes("I311"));
  assert.equal(initial.queue.filter((e) => e.kind === "cli").length, 1);
  assert.ok(initial.refs.includes("S026"));
  const completed = closeCycle(initial, context, initial.refs);
  const next = select(events(sample, b, windowStart, now), completed.done, b);
  assert.deepEqual(next.refs, ["I311"]);
  const final = closeCycle(next, context, next.refs);
  assert.deepEqual(
    select(events(sample, b, windowStart, now), final.done, b).refs,
    [],
  );
  assert.deepEqual(validateCursor(final, context), final);
  assert.throws(() =>
    validateCursor(final, { ...context, revision: "c".repeat(40) }),
  );
  assert.throws(() => validateCursor({ ...final, done: [] }, context));
});
test("changed release bytes, new Issues, updated comments and missing plans go to the inbox, never execute stale tests", () => {
  const fresh = structuredClone(sample);
  fresh.tags[1].asset = "sha256:" + "a".repeat(64);
  fresh.tickets[0].digest = "c".repeat(64);
  fresh.tickets.push({ ...fresh.tickets[0], number: 1000 });
  const q = select(events(fresh, b, windowStart, now), [], b);
  assert.deepEqual(q.refs, []);
  assert.equal(q.queue.filter((x) => x.reason === "approved").length, 0);
  assert.equal(q.queue.filter((x) => x.kind === "issue").length, 2);
  assert.equal(closeCycle(q, context, []).done.length, 0);
  assert.throws(() => events(fresh, b, now, time));
});
test("deferred or incomplete receipts cannot advance discovery; changed state can trigger new independent evidence", () => {
  const list = events(sample, b, windowStart, now);
  const first = select(list, [], b);
  const interrupted = closeCycle(first, context, ["S034"]);
  assert.ok(select(list, interrupted.done, b).refs.includes("I311"));
  const done = closeCycle(first, context, first.refs);
  const copy = structuredClone(sample);
  copy.tickets[0].state = "closed";
  copy.tickets[0].updated = "2026-12-25T12:00:00Z";
  const changed = select(events(copy, b, windowStart, now), done.done, b);
  assert.deepEqual(changed.refs, ["I311"]);
  assert.notEqual(
    changed.queue[0].id,
    first.queue.find((x) => x.kind === "issue")!.id,
  );
});

import { finished, outage } from "./cycle";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
test("no receipt from skipped, deferred, environment or script outcomes, and no unsigned verdict", () => {
  const plan = select(events(sample, b, windowStart, now), [], b);
  const slot = { refs: ["I311"], reason: "first" };
  const cp: any = {
    records: [{ slot, status: "failed", binary: {}, hashes: { log: "hash" } }],
    next: [],
    deferred: [],
  };
  assert.deepEqual(finished(plan, cp), ["I311"]);
  cp.deferred = [slot];
  assert.deepEqual(finished(plan, cp), []);
  cp.deferred = [];
  cp.records[0].hashes = {};
  assert.deepEqual(finished(plan, cp), []);
  cp.records[0].hashes = { log: "hash" };
  for (const status of ["script", "environment", "not-run", "blocked"]) {
    cp.records[0].status = status;
    assert.deepEqual(finished(plan, cp), []);
  }
});
test("explicit outage drill leaves a failed attempt and never executes generated input", async () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), "p3-outage-"));
  try {
    const x = await outage(dir);
    assert.equal(x.modelRequests, 0);
    assert.equal(x.generated, false);
    assert.equal(
      fs.globSync("drill/*/attempts/*/failed.json", { cwd: dir }).length,
      1,
    );
    assert.equal(fs.globSync("drill/*/plan.json", { cwd: dir }).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
