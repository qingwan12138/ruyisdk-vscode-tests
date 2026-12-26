import { z } from "zod";
import assert from "node:assert/strict";
import { sha } from "../planner/input";
import type { verifyBundle } from "./bundle";
import {
  base,
  beta,
  host,
  originalHost,
  stable,
  preview,
  makeJob,
  decodeJob,
  policy,
  type Job,
  type Recipe,
} from "./protocol";
export type Verified = ReturnType<typeof verifyBundle>;
export const scopes = z.enum(["probe", "all", "release", "issues"]);
export const states = z.enum([
  "passed",
  "failed",
  "script",
  "environment",
  "blocked",
  "not-run",
]);
const reasons = z.enum([
  "first",
  "missing",
  "repeat",
  "baseline",
  "alternate",
  "transient",
  "confirm",
]);
type Reason = z.infer<typeof reasons>;
type Intent = { job: Job; refs: string[] };
export type Slot = Intent & { reason: Reason; id: string };
export type Observation = {
  slot: Slot;
  status: z.infer<typeof states>;
  signature: string;
  missing: string[];
  retryable?: boolean;
};
export function key(job: Job) {
  return sha(JSON.stringify([policy, decodeJob(job)])).slice(0, 16);
}
function intent(job: Job, refs: string[]): Intent {
  return { job, refs: [...new Set(refs)].sort() };
}
export function slot(job: Job, refs: string[], reason: Reason): Slot {
  return { ...intent(job, refs), reason, id: reason + "-" + key(job) };
}
const envelope = z.strictObject({
  job: z.unknown(),
  refs: z
    .array(z.string().regex(/^[IS]\d{1,10}$/))
    .min(1)
    .max(250),
  reason: reasons,
  id: z.string(),
});
export function verifySlot(raw: unknown) {
  const x = envelope.parse(raw);
  const item = slot(decodeJob(x.job), x.refs, x.reason);
  assert.deepEqual(item, x, "非法任务编号或版本");
  return item;
}
function merge(list: Intent[]) {
  const index = new Map<string, Intent>();
  for (const { job, refs } of list) {
    const id = key(job);
    index.set(id, intent(job, [...(index.get(id)?.refs ?? []), ...refs]));
  }
  return [...index.values()];
}
export function enroll(
  b: Verified,
  scope: z.infer<typeof scopes>,
  only?: string[],
) {
  const requested: Intent[] = [];
  const include = (ref: string) => !only || only.includes(ref);
  if (scope !== "issues")
    for (const r of b.routes) {
      if (r.recipe !== "none" && include(r.id))
        requested.push(
          intent(makeJob(r.recipe, b.release.version, b.release.cli), [r.id]),
        );
    }
  if (scope !== "release")
    for (const t of b.tasks) {
      if (!t.recipe || !include(t.ref)) continue;
      const ticket = b.tickets.find((x) => x.ref === t.ref)!;
      // Only named conditions in the reporter's environment can override the default. Comparisons in comments are never inputs.
      const env = ticket.sections
        .filter((s) => s.source.includes(".B"))
        .map((s) => s.text)
        .join("\n")
        .split(/##\s*(?:复现|操作|预期|期望)/)[0];
      const cli =
        env.includes(preview) && !env.includes(stable) ? preview : stable;
      const vscode = env.includes(originalHost) ? originalHost : host;
      requested.push(
        intent(makeJob(t.recipe, b.release.version, cli, vscode), [t.ref]),
      );
    }
  return merge(requested).filter(
    (x) =>
      scope !== "probe" ||
      x.job.recipe === "recover" ||
      x.job.recipe === "board" ||
      ["home", "readonly", "cards"].includes(x.job.recipe),
  );
}
const replace = (job: Job, name: Recipe) =>
  makeJob(name, job.version, job.cli, job.host);
export function start(list: Intent[], direct = false) {
  // First exercise the existing notification assertion. The same-HOME proof is a separate job.
  return merge(
    list.map((s) =>
      s.job.recipe === "recover" && !direct
        ? intent(replace(s.job, "cancel"), s.refs)
        : s,
    ),
  ).map((s) => slot(s.job, s.refs, "first"));
}
export function nextRound(
  all: Intent[],
  results: Observation[],
  limit: number,
  baseline = base,
) {
  assert.ok(Number.isSafeInteger(limit) && limit >= 0 && limit <= 64);
  const available = Math.max(0, limit - results.length);
  const desired: Slot[] = [];
  const add = (job: Job, refs: string[], reason: Reason) => {
    const target = slot(job, refs, reason);
    if (
      results.some((r) => r.slot.id === target.id) ||
      desired.some((s) => s.id === target.id)
    )
      return;
    desired.push(target);
  };
  for (const r of results) {
    const { job, refs, reason } = r.slot;
    if (
      reason === "missing" &&
      job.recipe === "recover" &&
      ["failed", "passed"].includes(r.status)
    )
      add(job, refs, "confirm");
    if (!["first", "transient"].includes(reason)) continue;
    if (r.status === "environment" && r.retryable && reason === "first") {
      add(job, refs, "transient");
      continue;
    }
    if (!["passed", "failed"].includes(r.status)) continue;
    if (job.recipe === "cancel" && r.missing.includes("retry")) {
      const plain = replace(job, "recover");
      const wanted = all.find((s) => key(s.job) === key(plain));
      if (wanted) add(plain, wanted.refs, "missing");
    }
    if (r.status === "failed") add(job, refs, "repeat");
    if (job.recipe === "progress") {
      if (job.version !== baseline)
        add(makeJob("progress", baseline, job.cli, job.host), refs, "baseline");
      add(
        makeJob(
          "progress",
          job.version,
          job.cli === stable ? preview : stable,
          job.host,
        ),
        refs,
        "alternate",
      );
    }
  }
  return {
    picked: desired.slice(0, available),
    deferred: desired.slice(available),
  };
}
