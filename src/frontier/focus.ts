import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { events, linux64, type Feed } from "../explore/events";
import { fromDisk, verifyBundle } from "../explore/bundle";
import { preview, beta } from "../explore/protocol";
import { bind, nameOf, type Request } from "../reach/probe";
import { sha } from "../planner/input";
import { recommend } from "./experience";
import { selection, details, cliVersion } from "./catalog";
import type { Receipt } from "./collect";

// Separate approval for the new two-way observation. Neither body text nor
// arbitrary event labels can become command-line arguments.
export const policy = "frontier-307-v1";
const cliCommit = "14e356a3b198b4079e461a9a825ca7b0a9fd3b6d";
const taskKeys = ["S023-bash-preview", "S023-sh-preview"];
const digest = (obj: unknown) => sha(JSON.stringify(obj));
const runId = /^[1-9]\d{7,15}$/;
export type Sample = { until: string; feed: Feed };
export function routeEvents({ until, feed }: Sample) {
  const bundle = verifyBundle(fromDisk());
  const queue = events(feed, bundle, "2026-12-13T00:00:00Z", until);
  const ids = feed.tickets.map((x) => x.number);
  assert.equal(new Set(ids).size, ids.length, "一次采集不能有多个同编号 Issue");
  const wanted = queue.filter(
    (e) =>
      e.reason === "approved" &&
      ((e.kind === "extension" && e.label === beta) ||
        (e.kind === "cli" &&
          e.label === preview &&
          e.proof === cliCommit + " " + linux64[preview]) ||
        (e.kind === "issue" &&
          e.label === "I307" &&
          e.proof.startsWith("open "))),
  );
  const history = recommend({ issues: [307] }).find(
    (x) =>
      x.relation === "direct" &&
      x.scenarios.includes("S023") &&
      x.cases.includes("BUILD-307"),
  );
  const matched =
    history &&
    wanted.length === 3 &&
    new Set(wanted.map((e) => e.kind)).size === 3
      ? wanted.map((e) => e.id).sort()
      : [];
  const keys = matched.length ? [...taskKeys] : [];
  const contracts = keys.map((key) => [
    key,
    cliVersion(key),
    details(key).digest,
  ]);
  const fingerprint = digest([policy, bundle.digest, matched, contracts]);
  return {
    policy,
    queue,
    matched,
    keys,
    fingerprint,
    history: history?.id ?? null,
    contracts,
  };
}

export function parseFocus(args: string[]) {
  const { values: v, tokens } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    tokens: true,
    options: {
      case: { type: "string" },
      events: { type: "boolean" },
      resume: { type: "string" },
      budget: { type: "string" },
      execute: { type: "boolean" },
      offline: { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  const keys = tokens.filter((t) => t.kind === "option").map((t) => t.name);
  assert.equal(keys.length, new Set(keys).size, "参数不可重复");
  assert.ok(!v.offline || !v.execute, "离线不允许外发");
  const budget = v.budget ?? "4";
  assert.match(budget, /^[1-6]$/, "每次最多六个用例，含重试");
  if (v.help) assert.equal(keys.length, 1);
  else if (v.resume !== undefined) {
    assert.match(v.resume, /^[0-9a-f]{16}$/);
    assert.ok(keys.every((k) => ["resume", "execute", "offline"].includes(k)));
  } else if (v.events) assert.ok(v.case === undefined && Number(budget) >= 2);
  else {
    assert.ok(!v.offline && v.case);
    selection(v.case);
    assert.ok(v.case.split(",").length <= Number(budget));
  }
  return { ...v, budget: Number(budget) };
}
export type State = {
  branch: string;
  commit: string;
  keys: string[];
  budget: number;
  event?: Sample;
};
export function dispatchPlan(s: State, retry?: string[], previous?: string) {
  const { branch, commit, keys, budget } = s;
  assert.ok(Number.isInteger(budget) && budget >= 1 && budget <= 6);
  assert.ok(keys.length > 0 && keys.length <= budget);
  keys.forEach(details);
  selection(keys.join(","));
  const route = s.event && routeEvents(s.event);
  if (route) {
    assert.equal(route.keys.length, 2);
    assert.deepEqual(keys, route.keys);
  }
  if (retry !== undefined) {
    assert.match(previous!, runId);
    assert.ok(retry.length > 0 && retry.length + keys.length <= budget);
    assert.deepEqual(
      keys.filter((k) => retry.includes(k)),
      retry,
    );
  } else assert.equal(previous, undefined);
  const salt = previous
    ? digest([policy, previous, keys]).slice(0, 16)
    : route?.fingerprint.slice(0, 16);
  return bind(
    branch,
    commit,
    [{ refs: "frontier", spec: (retry ?? keys).join(",") }],
    salt,
  );
}
type Group = {
  ctx: { run: string; commit: string; branch: string; title: string };
  rows: Receipt[];
  failures: string[];
};
export function verifyResult(q: Request, id: string, g: Group) {
  assert.match(id, runId);
  const { run, commit, branch, title } = g.ctx;
  assert.deepEqual(
    [run, commit, branch, title],
    [id, q.commit, q.branch, nameOf(q)],
  );
  assert.deepEqual(g.failures, [], "部分原件未能验证，禁止自动续发");
  assert.deepEqual(g.rows.map((r) => r.key).sort(), q.spec.split(",").sort());
  for (const r of g.rows)
    assert.ok(
      r.run === id &&
        r.commit === q.commit &&
        r.id === details(r.key).id &&
        r.complete === ["passed", "failed"].includes(r.status),
    );
}
export function nextAction(row: Receipt) {
  if (row.status === "environment") return "environment";
  if (row.status === "script") return "script";
  if (!row.complete) return "insufficient";
  return row.status === "failed" ? "review" : "done";
}
export function retryKeys(records: Receipt[], budget: number) {
  const hash = /^[0-9a-f]{64}$/;
  // UI readiness, assertion failures, installation state, HTTP 403 and unknown
  // timeouts never qualify. Retry only an evidenced transport interruption.
  const transport =
    /\b(?:ECONNRESET|ETIMEDOUT|EAI_AGAIN|TLS handshake timeout|curl(?: exit |: \()(?:18|28|35|56)\b|HTTP(?:\/[12](?:\.\d)?)? 50[234])\b/i;
  return records
    .filter(
      (r) =>
        !r.complete &&
        nextAction(r) === "environment" &&
        hash.test(r.raw) &&
        hash.test(r.proof?.report) &&
        hash.test(r.proof?.raw) &&
        transport.test(r.error ?? ""),
    )
    .slice(0, Math.max(0, budget))
    .map((r) => r.key);
}
export function progress(
  initial: Receipt[],
  second: Receipt[],
  budget: number,
) {
  assert.ok(initial.length > 0 && initial.length + second.length <= budget);
  assert.equal(new Set(initial.map((r) => r.key)).size, initial.length);
  const planned = retryKeys(initial, budget - initial.length);
  if (second.length) {
    assert.deepEqual(
      second.map((r) => r.key),
      planned,
    );
    assert.equal(new Set(second.map((r) => r.run)).size, 1);
    assert.ok(
      second.every(
        (r) => r.run !== initial[0].run && r.commit === initial[0].commit,
      ),
    );
  }
  const fresh = initial.map((a) => second.find((b) => a.key === b.key) ?? a);
  const complete = fresh.every((r) => r.complete);
  return {
    initial,
    second,
    fresh,
    complete,
    success: complete && fresh.every((r) => r.status === "passed"),
    remaining: second.length ? [] : planned,
  };
}
const label = {
  environment: "环境异常",
  review: "断言失败，待复核",
  script: "脚本错误",
  insufficient: "证据不足或阻塞",
  done: "通过",
};
export function reportLine(r: Receipt) {
  assert.match(r.run, runId);
  details(r.key);
  const safe = (r.error ?? "")
    .slice(0, 260)
    .replace(/[^\p{Letter}\p{Number} \-_.，。]+/gu, " ");
  return (
    "|" +
    r.key +
    "|" +
    label[nextAction(r)] +
    "|[" +
    r.run +
    "](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/" +
    r.run +
    ")|" +
    safe +
    "|"
  );
}
