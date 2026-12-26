import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { save } from "../planner/run";
import { fromDisk, verifyBundle } from "./bundle";
import { scopes, type Verified } from "./queue";
import { observe } from "./ledger";
import {
  checkResume,
  reconcile,
  type Context,
  type Checkpoint,
} from "./control";
import { writeMatrix } from "./worker";
import { reviewData, markdown } from "./report";
import { archive } from "./view";

const env = process.env;
function gh(...args: string[]) {
  return execFileSync("gh", args, {
    encoding: "utf8",
    timeout: 180000,
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 16 * 1024 ** 2,
  });
}
function readCheckpoint(run: string, ctx: Context, b: Verified) {
  assert.match(run, /^[1-9]\d{4,15}$/);
  const owner = env.GITHUB_REPOSITORY;
  const metadata = JSON.parse(
    gh("api", "repos/" + owner + "/actions/runs/" + run),
  );
  assert.ok(
    metadata.status === "completed" &&
      metadata.head_branch === ctx.branch &&
      metadata.head_sha === ctx.revision &&
      metadata.head_repository.full_name === owner &&
      metadata.path === ".github/workflows/p3-replay.yml" &&
      metadata.event === "workflow_dispatch",
    "只允许同分支相同提交的探索检查点",
  );
  const dir = join("reports", "restore", run);
  gh("run", "download", run, "-p", "p3-round-*", "-D", dir);
  const latest = fs
    .readdirSync(dir)
    .filter((n) => /^p3-round-[0-3]$/.test(n))
    .sort()
    .at(-1);
  assert.ok(latest);
  const previous: Checkpoint = JSON.parse(
    fs.readFileSync(join(dir, latest, "checkpoint.json"), "utf8"),
  );
  assert.equal(previous.context.run, run);
  assert.equal(previous.context.attempt, String(metadata.run_attempt));
  for (const source of new Set(
    previous.records.map((r) => r.run).concat(run),
  )) {
    assert.match(source, /^[1-9]\d{4,15}$/);
    gh("run", "download", source, "-p", "p3-raw-*", "-D", join(dir, source));
  }
  const saved = checkResume(previous, ctx, (s, id) =>
    observe(join(dir, id.run), s, id, b),
  );
  for (const s of previous.next) {
    const record = observe(join(dir, run), s, previous.context, b);
    if (record.status !== "not-run" && record.missing[0] !== "integrity")
      saved.push(record);
  }
  return saved;
}
export function context(b: Verified): Context {
  const scope = scopes.parse(env.P3_SCOPE);
  const limit = Number(env.P3_LIMIT ?? 40);
  assert.ok(Number.isSafeInteger(limit) && limit >= 0 && limit <= 64);
  const run = env.GITHUB_RUN_ID!,
    attempt = env.GITHUB_RUN_ATTEMPT!,
    revision = env.GITHUB_SHA!,
    branch = env.GITHUB_REF_NAME!;
  assert.match(run, /^[1-9]\d+$/);
  assert.match(attempt, /^\d+$/);
  assert.match(revision, /^[0-9a-f]{40}$/);
  assert.ok(branch);
  const only = env.P3_REFS?.split(",").filter(Boolean);
  if (only?.length)
    assert.ok(
      only.length <= 100 &&
        only.every(
          (x) =>
            b.tickets.some((t) => t.ref === x) ||
            b.scenarios.some((t) => t.id === x),
        ),
      "非法或未规划来源",
    );
  return {
    scope,
    limit,
    run,
    attempt,
    revision,
    branch,
    digest: b.digest,
    ...(only?.length ? { only } : {}),
  };
}
export function phase() {
  const b = verifyBundle(fromDisk());
  const ctx = context(b);
  const step = Number(env.P3_PHASE);
  const history = env.P3_RESUME ? readCheckpoint(env.P3_RESUME, ctx, b) : [];
  const plan = reconcile(
    b,
    ctx,
    step,
    (s, id) => observe("evidence", s, id, b),
    history,
  );
  fs.mkdirSync("round", { recursive: true });
  save("round/checkpoint.json", plan);
  writeMatrix(plan.next);
  if (step === 3) {
    const data = reviewData(plan, b);
    archive("round", data, (run) =>
      run === ctx.run
        ? "evidence"
        : join("reports", "restore", env.P3_RESUME!, run),
    );
    fs.writeFileSync("round/report.md", markdown(data));
  }
  const note = [
    "## P3 · 第 " + step + " 轮核验",
    "",
    "固定提交 \x60" +
      ctx.revision.slice(0, 9) +
      "\x60 · 已收集 " +
      plan.records.length +
      " / 预算 " +
      ctx.limit +
      " · 本轮派发 " +
      plan.next.length +
      " · 暂缓 " +
      plan.deferred.length,
    "",
    "|检查|阶段|VS Code|Ruyi|结果|特征|",
    "|---|---|---|---|---|---|",
    ...plan.records.map((r) =>
      [
        "",
        r.slot.job.recipe,
        r.slot.reason,
        r.slot.job.host,
        r.slot.job.cli,
        r.status,
        r.signature,
        "",
      ].join("|"),
    ),
  ].join("\n");
  if (env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, note + "\n");
  console.log(plan.summary, plan.stop);
  if (
    step === 3 &&
    (plan.records.some((r) => r.status !== "passed") ||
      plan.deferred.length ||
      plan.next.length ||
      !plan.records.length)
  )
    process.exitCode = 1;
}
if (require.main === module) phase();
