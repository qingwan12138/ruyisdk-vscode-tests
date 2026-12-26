import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import {
  enroll,
  start,
  scopes,
  verifySlot,
  nextRound,
  type Slot,
  type Verified,
} from "./queue";
import { summarize, type Evidence, type Identity } from "./ledger";
import { policy } from "./protocol";

export type Context = Identity & {
  scope: ReturnType<typeof scopes.parse>;
  limit: number;
  branch: string;
  digest: string;
  only?: string[];
};
type Reader = (s: Slot, id: Identity) => Evidence;
export type Checkpoint = {
  policy: string;
  context: Context;
  phase: number;
  records: Evidence[];
  next: Slot[];
  deferred: Slot[];
  total: number;
  summary: ReturnType<typeof summarize>;
  stop: string;
};
export function checkResume(
  previous: Checkpoint,
  ctx: Context,
  read: Reader,
): Evidence[] {
  const p = previous.context;
  assert.equal(previous.policy, policy);
  assert.equal(ctx.branch, p.branch);
  assert.equal(ctx.revision, p.revision);
  assert.equal(ctx.scope, p.scope);
  assert.deepEqual(ctx.only, p.only);
  assert.equal(ctx.digest, p.digest);
  assert.notEqual(ctx.run, p.run);
  assert.ok(p.limit <= ctx.limit && previous.records.length <= p.limit);
  const valid: Evidence[] = [];
  for (const item of previous.records) {
    const original = read(verifySlot(item.slot), item);
    assert.equal(original.revision, ctx.revision);
    assert.equal(original.status, item.status);
    assert.equal(original.signature, item.signature);
    assert.ok(
      Object.keys(original.hashes).length > 0,
      "旧证据缺失，不得恢复结论",
    );
    assert.deepEqual(original.hashes, item.hashes);
    valid.push(original);
  }
  summarize(valid);
  return valid;
}
export function reconcile(
  b: Verified,
  ctx: Context,
  phase: number,
  read: Reader,
  previous: Evidence[] = [],
): Checkpoint {
  assert.equal(ctx.digest, b.digest);
  assert.ok(Number.isSafeInteger(phase) && phase >= 0 && phase <= 3);
  assert.ok(
    Number.isSafeInteger(ctx.limit) && ctx.limit >= 0 && ctx.limit <= 64,
  );
  const all = enroll(b, ctx.scope, ctx.only);
  const initial = start(all, ctx.scope === "probe");
  const records: Evidence[] = [],
    history = new Map(previous.map((r) => [r.slot.id, r]));
  let next: Slot[] = [],
    deferred: Slot[] = [];
  for (let round = 0; round <= phase; round++) {
    const candidates =
      round === 0
        ? initial
        : ctx.scope === "probe"
          ? []
          : nextRound(all, records, 64, b.release.baseline).picked;
    const fresh: Slot[] = [];
    for (const slot of candidates) {
      const old = history.get(slot.id);
      if (old) {
        assert.ok(isDeepStrictEqual(slot, old.slot));
        records.push(old);
        history.delete(slot.id);
      } else fresh.push(slot);
    }
    const remaining = Math.max(
      0,
      ctx.limit -
        previous.length -
        records.filter((r) => r.run === ctx.run).length,
    );
    next = phase === 3 && round === phase ? [] : fresh.slice(0, remaining);
    deferred.push(...fresh.slice(next.length));
    if (round === phase) break;
    for (const slot of next) records.push(read(slot, ctx));
    if (round === 0 && deferred.length) {
      next = [];
      break;
    }
  }
  if (phase === 3) assert.equal(history.size, 0, "检查点包含未知任务");
  const unique = (list: Slot[]) => [
    ...new Map(list.map((s) => [s.id, s])).values(),
  ];
  deferred = unique(deferred).filter(
    (s) => !records.some((r) => r.slot.id === s.id),
  );
  assert.ok(records.length + next.length <= ctx.limit);
  return {
    policy,
    context: ctx,
    phase,
    records,
    next,
    deferred,
    total: initial.length,
    summary: summarize(records),
    stop: deferred.length
      ? records.length + next.length >= ctx.limit
        ? "budget"
        : "rounds"
      : next.length
        ? "dispatch"
        : records.some((r) => r.status === "script" || r.status === "not-run")
          ? "evidence-gap"
          : "complete",
  };
}
