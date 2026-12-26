import assert from "node:assert/strict";
import { join } from "node:path";
import { readJson, sha } from "../planner/input";
import {
  dispatchPlan,
  progress,
  routeEvents,
  type State,
  type Sample,
} from "./focus";
import type { Receipt } from "./collect";

const id = "60118f9b60443f9b";
const base = join("reports", "p3-frontier", "focus");
const fingerprint =
  "753f40fe0e47e57121f98e5b1f9b3f8b742429b3502c272b87a1fe09b48a5b33";
const run = "51952853566";
type EventProof = {
  request: State;
  replay: Sample;
  consumed: { session: string; hash: string };
};

export function eventProof(): EventProof {
  const fresh = readJson(
    join("reports", "p3-explore", "feed", "selection.json"),
  ) as Sample;
  const request = readJson(join(base, id, "session.json")) as State;
  const result = readJson(join(base, id, "result.json"));
  const consumed = readJson(
    join(base, "consumed", fingerprint + ".json"),
  ) as EventProof["consumed"];
  assert.equal(consumed.hash, sha(JSON.stringify(result)));
  return {
    request,
    replay: { until: fresh.until, feed: fresh.feed },
    consumed,
  };
}
export function verifyEvent(proof: EventProof, rows: Receipt[]) {
  const { request, replay, consumed } = proof;
  assert.ok(request.event);
  const route = routeEvents(request.event);
  const reread = routeEvents(replay);
  assert.equal(dispatchPlan(request).id, id);
  assert.ok(Date.parse(request.event.until) < Date.parse(replay.until));
  assert.equal(route.fingerprint, fingerprint);
  assert.equal(route.keys.length, 2);
  assert.equal(reread.fingerprint, fingerprint);
  const observed = rows.filter((r) => r.run === run);
  assert.deepEqual(
    observed.map((r) => r.key),
    request.keys,
  );
  assert.ok(observed.every((r) => r.commit === request.commit));
  const status = progress(observed, [], request.budget);
  assert.equal(status.complete, true);
  const result = {
    session: id,
    branch: request.branch,
    commit: request.commit,
    budget: request.budget,
    route: { policy: route.policy, matched: route.matched, fingerprint },
    runs: [run],
    ...status,
  };
  assert.deepEqual(consumed, {
    session: id,
    hash: sha(JSON.stringify(result)),
  });
  return {
    id,
    run,
    fingerprint,
    matched: route.matched.length,
    events: route.queue.length,
    keys: route.keys,
  };
}
