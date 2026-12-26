import assert from "node:assert/strict";
import { z } from "zod";
import { sha } from "../planner/input";
import { preview, stable, policy } from "./protocol";
import { enroll, type Verified } from "./queue";

const version = z.string().regex(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const git = z.string().regex(/^[a-f0-9]{40}$/);
const id = z.string().regex(/^[1-9]\d*$/);
const date = z.iso.datetime();
const identity = z.strictObject({
  revision: git,
  run: id,
  branch: z.string().regex(/^[A-Za-z0-9_./-]{1,180}$/),
  attempt: id,
  digest,
});
export type Origin = z.infer<typeof identity>;
const source = z.strictObject({
  tags: z.array(
    z.strictObject({
      kind: z.enum(["cli", "extension"]),
      version,
      time: date,
      sha: git,
      asset: z
        .string()
        .regex(/^sha256:[a-f0-9]{64}$/)
        .nullable(),
    }),
  ),
  tickets: z.array(
    z.strictObject({
      number: z.int().positive(),
      digest,
      state: z.enum(["open", "closed"]),
      updated: date,
    }),
  ),
});
export type Feed = z.infer<typeof source>;
export const linux64 = {
  [stable]:
    "sha256:27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292",
  [preview]:
    "sha256:f3d29d0943bdbeed56d5194aa3f1344abe5911c62ca33844258fafe66626445d",
};
const record = z.strictObject({
  id: digest,
  kind: z.enum(["extension", "cli", "issue"]),
  label: z.string().regex(/^[\w.-]+$/),
  time: date,
  refs: z.array(z.string().regex(/^[SI]\d+$/)),
  reason: z.enum([
    "approved",
    "no-plan",
    "identity",
    "changed",
    "missing-action",
    "archived",
  ]),
  proof: z.string().max(150),
});
type Event = z.infer<typeof record>;
export function events(
  input: Feed,
  b: Verified,
  from: string,
  until: string,
): Event[] {
  const live = source.parse(input);
  const time = (s: string) => Date.parse(date.parse(s));
  assert.ok(time(from) < time(until));
  const within = (s: string) => time(s) > time(from) && time(s) <= time(until);
  const find = (kind: "cli" | "extension", v: string) => {
    const m = live.tags.filter((x) => x.kind === kind && x.version === v);
    assert.ok(m.length <= 1, "同一标签存在多份发行");
    return m[0];
  };
  const base = find("extension", b.release.baseline),
    target = find("extension", b.release.version);
  const cli = find("cli", stable),
    alt = find("cli", preview);
  const exact = !!(
    target &&
    base &&
    cli &&
    target.sha === b.release.target &&
    base.sha === b.release.base &&
    target.asset === b.release.vsix &&
    cli.asset === linux64[stable]
  );
  const out: Event[] = [];
  const emit = (item: Omit<Event, "id">, data: unknown) => {
    const k = sha(JSON.stringify([policy, b.digest, data]));
    if (out.some((x) => x.id === k)) return;
    out.push(record.parse({ ...item, id: k }));
  };
  for (const tag of live.tags.filter((x) => within(x.time))) {
    const ext = tag.kind === "extension";
    const planned = ext
      ? tag.version === b.release.version
      : tag.version === preview || tag.version === stable;
    const valid =
      planned &&
      exact &&
      (ext || tag.version === stable || tag.asset === linux64[preview]);
    const routes = b.routes.filter(
      (r) => r.recipe !== "none" && (ext || r.recipe === "progress"),
    );
    emit(
      {
        kind: tag.kind,
        label: tag.version,
        time: tag.time,
        reason: !planned
          ? "no-plan"
          : !valid
            ? "identity"
            : !routes.length
              ? "missing-action"
              : "approved",
        proof: tag.sha + " " + (tag.asset ?? "无可核对资产"),
        refs: valid ? routes.map((r) => r.id) : [],
      },
      [tag, base, target, cli, alt],
    );
  }
  for (const item of live.tickets.filter((x) => within(x.updated))) {
    const ticket = b.tickets.find((x) => x.number === item.number);
    const ref = "I" + item.number;
    const jobs = ticket ? enroll(b, "issues", [ref]) : [];
    const valid =
      exact &&
      jobs.every(
        (x) => x.job.cli !== preview || alt?.asset === linux64[preview],
      );
    const reason = !ticket
      ? item.state === "closed"
        ? "archived"
        : "no-plan"
      : item.digest !== ticket.digest
        ? "changed"
        : !valid
          ? "identity"
          : !jobs.length
            ? "missing-action"
            : "approved";
    emit(
      {
        kind: "issue",
        label: ref,
        time: item.updated,
        reason,
        refs: reason === "approved" ? [ref] : [],
        proof: item.state + " " + item.digest,
      },
      [item, target, cli, alt],
    );
  }
  return out.sort(
    (a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id),
  );
}
export function select(list: Event[], prior: string[], b: Verified) {
  const done = [...new Set(prior.map((x) => digest.parse(x)))].sort();
  const queue = list.filter((e) => !done.includes(e.id));
  const refs = [...new Set(queue.flatMap((e) => e.refs))].sort();
  assert.ok(enroll(b, "all", refs).length <= 64 && refs.length <= 100);
  return { queue, refs, done, duplicates: list.length - queue.length };
}
const cursor = z.strictObject({
  format: z.literal(1),
  policy: z.literal(policy),
  origin: identity,
  done: z.array(digest).max(10000),
  hash: digest,
});
export function closeCycle(
  plan: ReturnType<typeof select>,
  origin: Origin,
  finished: string[],
) {
  assert.ok(finished.every((x) => plan.refs.includes(x)));
  const verified = plan.queue.filter(
    (e) =>
      e.reason === "approved" &&
      e.refs.length &&
      e.refs.every((x) => finished.includes(x)),
  );
  const done = [
    ...new Set([...plan.done, ...verified.map((x) => x.id)]),
  ].sort();
  const data = {
    format: 1 as const,
    policy,
    origin: identity.parse(origin),
    done,
  };
  return cursor.parse({ ...data, hash: sha(JSON.stringify(data)) });
}
export function validateCursor(raw: unknown, origin: Origin) {
  const x = cursor.parse(raw);
  assert.deepEqual(x.origin, origin, "跨版本、分支或来源的检查点");
  const { hash, ...data } = x;
  assert.equal(hash, sha(JSON.stringify(data)));
  return x;
}
