import { execFileSync } from "node:child_process";
import fs from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import { readJson } from "../planner/input";
import { runStage, save } from "../planner/run";
import { fromDisk, verifyBundle } from "./bundle";
import {
  events,
  select,
  closeCycle,
  validateCursor,
  type Feed,
  type Origin,
} from "./events";
import { preview, stable } from "./protocol";
import { enroll, type Verified } from "./queue";
import { reconcile, type Checkpoint } from "./control";
import { observe } from "./ledger";
import { repository } from "../author/evidence";
import { ticketsFromUpstream } from "../issueQueue";
const env = process.env;
const workflow = ".github/workflows/p3-replay.yml";
const current = new Date().toISOString();
const since = "2026-12-13T00:00:00Z";
const inside = env.GITHUB_ACTIONS === "true";
function source(b: Verified): Origin {
  if (inside) {
    assert.equal(env.GITHUB_REPOSITORY, repository);
    assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
    assert.equal(
      env.GITHUB_RUN_ATTEMPT,
      "1",
      "请通过新的调度恢复，以免覆盖当前批次证据",
    );
    assert.ok(
      env.GITHUB_REF?.startsWith("refs/heads/") &&
        !env.GITHUB_REF_NAME?.startsWith("codex/p3-s042-"),
    );
  }
  return {
    branch: env.GITHUB_REF_NAME ?? "local",
    revision:
      env.GITHUB_SHA ??
      execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    attempt: env.GITHUB_RUN_ATTEMPT ?? "1",
    run: env.GITHUB_RUN_ID ?? "1",
    digest: b.digest,
  };
}
const gh = (...args: string[]) =>
  execFileSync("gh", args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 67108864,
    stdio: ["ignore", "pipe", "pipe"],
  });
async function read<T>(fn: () => T) {
  for (let i = 0; ; i++)
    try {
      return fn();
    } catch (e) {
      if (
        i >= 3 ||
        !/EOF|HTTP 50[234]|TLS|timed out|timeout|ECONNRESET|ENOTFOUND|temporarily unavailable/i.test(
          String(e),
        )
      )
        throw e;
      await pause(2000 * 2 ** i);
    }
}
const api = (path: string) => read(() => JSON.parse(gh("api", path)));
const pages = (path: string) =>
  read(() => JSON.parse(gh("api", "--paginate", "--slurp", path)).flat());
async function load(b: Verified, until: string) {
  const tags: Feed["tags"] = [];
  for (const kind of ["cli", "extension"] as const) {
    const repo = kind === "cli" ? "ruyisdk/ruyi" : b.release.repo;
    const list = await pages("repos/" + repo + "/releases?per_page=100");
    for (const row of list) {
      const v = row.tag_name;
      if (
        row.draft ||
        !row.published_at ||
        Date.parse(row.published_at) > Date.parse(until)
      )
        continue;
      if (
        ![stable, preview, b.release.version, b.release.baseline].includes(v) &&
        Date.parse(row.published_at) <= Date.parse(since)
      )
        continue;
      assert.match(v, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
      const file =
        kind === "cli"
          ? "ruyi-" + v + ".amd64"
          : "ruyisdk-vscode-extension-" + v + ".vsix";
      const assets = row.assets.filter((x: any) => x.name === file);
      assert.ok(assets.length <= 1);
      const tag = await api("repos/" + repo + "/commits/" + v);
      tags.push({
        kind,
        version: v,
        time: row.published_at,
        asset: assets[0]?.digest ?? null,
        sha: tag.sha,
      });
    }
  }
  // No old Issue text or attachment URLs in the public artifact. Retain hashes and state only.
  const tickets = (await read(() => ticketsFromUpstream([], undefined, since)))
    .map(({ number, state, digest, updated }) => ({
      number,
      state: state as "open" | "closed",
      digest,
      updated,
    }))
    .filter((t) => Date.parse(t.updated) <= Date.parse(until));
  return { tags, tickets };
}
async function previous(b: Verified, mode: string, root: string) {
  const ctx = source(b);
  if (mode === "new") return { done: [], parent: null };
  assert.ok(inside, "本机预览使用 --previous new");
  const apiBase = "repos/" + repository + "/actions/";
  const artifacts = await pages(
    apiBase + "artifacts?name=p3-cursor&per_page=100",
  );
  const list = artifacts
    .flatMap((p: any) => p.artifacts)
    .filter(
      (x: any) =>
        x.name === "p3-cursor" &&
        x.workflow_run?.head_branch === ctx.branch &&
        x.workflow_run?.head_sha === ctx.revision &&
        String(x.workflow_run.id) !== ctx.run,
    )
    .sort((a: any, b: any) => b.id - a.id);
  const last =
    mode === "auto"
      ? list[0]
      : list.find((x: any) => String(x.workflow_run.id) === mode);
  if (!last && mode === "auto") return { done: [], parent: null };
  assert.ok(
    last && !last.expired,
    "检查点不存在或已过期，请保留旧报告后重新采样",
  );
  const parent = String(last.workflow_run.id);
  assert.match(parent, /^[1-9]\d+$/);
  const meta = await api(apiBase + "runs/" + parent);
  assert.ok(
    meta.path === workflow &&
      meta.event === "workflow_dispatch" &&
      meta.status === "completed" &&
      meta.run_attempt === 1 &&
      meta.head_sha === ctx.revision &&
      meta.head_branch === ctx.branch &&
      meta.head_repository.full_name === repository,
  );
  const dir = join(root, "parent");
  await read(() =>
    gh(
      "run",
      "download",
      parent,
      "-R",
      repository,
      "-n",
      "p3-cursor",
      "-D",
      dir,
    ),
  );
  const prior = validateCursor(readJson(join(dir, "cursor.json")), {
    ...ctx,
    run: parent,
  });
  return { done: prior.done, parent };
}
export async function outage(root: string) {
  let calls = 0;
  await assert.rejects(
    runStage(
      join(root, "drill"),
      "plan",
      {
        name: "isolated-provider-outage-drill",
        async generate() {
          calls++;
          throw Error("P3_MODEL_UNAVAILABLE_DRILL");
        },
      },
      { prompt: "offline provider resilience check", schema: {} },
      () => {
        throw Error("unexpected model response");
      },
    ),
    /P3_MODEL_UNAVAILABLE_DRILL/,
  );
  assert.equal(calls, 1);
  return {
    drill: true,
    calls,
    modelRequests: 0,
    result: "unavailable",
    fixed: "PKG-271,PKG-272",
    generated: false,
  };
}
type Plan = ReturnType<typeof select>;
function note(text: string) {
  console.log(text);
  if (env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, text + "\n");
}
export function explain(
  plan: Plan,
  ctx: Origin,
  until: string,
  parent: string | null,
) {
  return [
    "## P3 事件采集",
    "",
    "公开发行和 Issue 按最后更新时间补发现至 " +
      until +
      "，本次不调用在线模型。",
    "",
    "已验证规划对应 " +
      plan.refs.length +
      " 个来源，去重 " +
      plan.duplicates +
      "，前次检查点 " +
      (parent ?? "无") +
      "。测试提交 " +
      ctx.revision.slice(0, 12) +
      "。",
    "",
    "|类别|版本或编号|更新时间|处理|关联来源|",
    "|---|---|---|---|---|",
    ...plan.queue.map(
      (e) =>
        "|" +
        [e.kind, e.label, e.time, e.reason, e.refs.join(", ") || "—"].join(
          "|",
        ) +
        "|",
    ),
    "",
    "只派发已校验的动作。缺规划、内容变化、资产不一致及不能执行的需求保留在收件箱。",
  ].join("\n");
}
async function discover() {
  const { values: v } = parseArgs({
    args: process.argv.slice(3),
    options: {
      until: { type: "string", default: env.P3_UNTIL || current },
      previous: {
        type: "string",
        default: env.P3_PREVIOUS || (inside ? "auto" : "new"),
      },
      drill: { type: "boolean", default: env.P3_OUTAGE === "true" },
    },
  });
  const until = z.iso.datetime().parse(v.until);
  assert.ok(
    Date.parse(until) <= Date.parse(current) &&
      Date.parse(until) > Date.parse(since),
  );
  const b = verifyBundle(fromDisk()),
    ctx = source(b);
  const root = inside ? "feed" : "reports/p3-explore/feed";
  fs.mkdirSync(root, { recursive: true });
  const previousId = z
    .string()
    .regex(/^(?:new|auto|[1-9]\d{3,18})$/)
    .parse(v.previous);
  const prior = await previous(
    b,
    previousId,
    inside ? "reports/cycle" : "reports/p3-explore",
  );
  const feed = await load(b, until);
  const plan = select(events(feed, b, since, until), prior.done, b);
  const status = v.drill
    ? await outage(root)
    : { drill: false, modelRequests: 0, result: "disabled" };
  save(join(root, "selection.json"), { ctx, until, prior, feed, plan, status });
  const summary = explain(plan, ctx, until, prior.parent);
  fs.writeFileSync(join(root, "selection.md"), summary + "\n");
  note(summary);
  if (env.GITHUB_OUTPUT)
    fs.appendFileSync(
      env.GITHUB_OUTPUT,
      "refs=" + plan.refs.join(",") + "\ncount=" + plan.refs.length + "\n",
    );
}

export function finished(plan: Plan, cp: Checkpoint) {
  // A red product result is still a decision. An unsuccessful driver or incomplete replica never consumes an event.
  return plan.refs.filter((ref) => {
    const rows = cp.records.filter((r) => r.slot.refs.includes(ref));
    return (
      rows.some((r) => r.slot.reason === "first") &&
      rows.every(
        (r) =>
          ["passed", "failed"].includes(r.status) &&
          r.binary &&
          Object.keys(r.hashes).length > 0,
      ) &&
      !cp.next.concat(cp.deferred).some((s) => s.refs.includes(ref))
    );
  });
}
async function complete() {
  assert.ok(inside);
  const b = verifyBundle(fromDisk()),
    ctx = source(b);
  const bundle = readJson("feed/selection.json") as any;
  assert.deepEqual(bundle.ctx, ctx);
  const plan = select(
    events(bundle.feed, b, since, bundle.until),
    bundle.prior.done,
    b,
  );
  assert.deepEqual(bundle.plan, plan);
  let resolved: string[] = [];
  if (plan.refs.length) {
    const old = readJson("round/checkpoint.json") as Checkpoint;
    assert.deepEqual(old.context, {
      ...ctx,
      scope: "all",
      only: plan.refs,
      limit: Number(env.P3_LIMIT),
    });
    const cp = reconcile(b, old.context, 3, (s, o) =>
      observe("evidence", s, o, b),
    );
    assert.deepEqual(
      JSON.parse(JSON.stringify(cp)),
      old,
      "原始证据与汇总不一致",
    );
    resolved = finished(plan, cp);
  }
  const cursor = closeCycle(plan, ctx, resolved);
  fs.mkdirSync("cursor", { recursive: true });
  save("cursor/cursor.json", cursor);
  const missing = plan.queue.filter((x) => !cursor.done.includes(x.id));
  save("cursor/inbox.json", {
    origin: ctx,
    missing,
    scope: plan.refs,
    decisions: resolved,
    until: bundle.until,
    drill: bundle.status.drill,
    prior: bundle.prior.parent,
  });
  const result =
    "## P3 事件核验\n\n本轮已判定来源 " +
    resolved.length +
    " / " +
    plan.refs.length +
    "。累计收讫 " +
    cursor.done.length +
    " 个事件，另有 " +
    missing.length +
    " 个事件需补证或规划。收讫包含业务失败，不计为通过。";
  fs.writeFileSync(
    "cursor/report.md",
    explain(plan, ctx, bundle.until, bundle.prior.parent) +
      "\n\n" +
      result +
      "\n",
  );
  note(result);
  if (resolved.length < plan.refs.length) process.exitCode = 1;
}
if (require.main === module) {
  const command = process.argv[2];
  assert.ok(command === "discover" || command === "complete");
  (command === "discover" ? discover() : complete()).catch((e) => {
    console.error(
      String(e)
        .replace(/\?\S*sig=\S+/g, "?[redacted]")
        .slice(0, 640),
    );
    process.exitCode = 2;
  });
}
