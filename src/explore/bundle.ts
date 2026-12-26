import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import {
  cleanTickets,
  designTasks,
  parseTasks,
  planTasks,
  prepareSources,
  type Ticket,
} from "./design";
import { parseRoutes, routeRequest, routeRelease } from "./routes";
import { policy } from "./protocol";
import { codex } from "../planner/codex";
import { readJson, releaseInput, checkText, sha } from "../planner/input";
import { verifyEvidence } from "../planner/verify";
import { save } from "../planner/run";
import {
  type PlannerProvider,
  type Request,
  type Design,
} from "../planner/plan";

export const root = "reports/p3-explore";
export const sample = "docs/p3-6/planning.json";
const releasePlan = "docs/p3-2/0.1.9-beta.1/evidence.json";
export type Bundle = {
  release: {
    repo: string;
    baseline: string;
    version: string;
    cli: string;
    base: string;
    target: string;
    vsix: string;
  };
  tickets: Ticket[];
  scenarios: Design["scenarios"];
  issues: Awaited<ReturnType<typeof planTasks>>["plan"];
  routing: Awaited<ReturnType<typeof routeRelease>>["plan"];
};
export function fromDisk(path = sample): Bundle {
  const record = readJson(path) as any;
  if (!record.scenarios) {
    const evidence = readJson(releasePlan) as any;
    assert.deepEqual(record.release, evidence.plan.release);
    record.scenarios = evidence.plan.scenarios;
  }
  return record;
}
function verifyMeta(
  r: Bundle["issues"] | Bundle["routing"],
  input: unknown,
  req: Request,
) {
  assert.equal(r.policy, policy);
  assert.equal(r.sourceHash, sha(JSON.stringify(input)));
  assert.equal(r.promptHash, sha(req.prompt));
  assert.equal(r.schemaHash, sha(JSON.stringify(req.schema)));
  assert.equal(r.inputBytes, Buffer.byteLength(req.prompt));
  assert.equal(r.executable, false);
  assert.equal(r.testsExecuted, 0);
}
export function verifyBundle(b: Bundle) {
  checkText(JSON.stringify(b));
  const { scenarios, tickets, release, issues, routing } = b;
  assert.match(release.vsix, /^sha256:[a-f0-9]{64}$/);
  assert.equal(release.repo, "ruyisdk/ruyisdk-vscode-extension");
  assert.match(release.target, /^[a-f0-9]{40}$/);
  assert.ok(
    tickets.every(
      (t) =>
        t.ref === "I" + t.number &&
        Number.isSafeInteger(t.number) &&
        /^[a-f0-9]{64}$/.test(t.digest),
    ),
  );
  const sources = prepareSources(tickets);
  verifyMeta(issues, sources, designTasks(sources));
  verifyMeta(routing, scenarios, routeRequest(scenarios));
  const { tasks } = parseTasks(
    { tasks: issues.tasks.map(({ key, recipe, ...row }) => row) },
    sources,
  );
  assert.deepEqual(tasks, issues.tasks);
  const { routes } = parseRoutes({ routes: routing.routes }, scenarios);
  assert.deepEqual(routes, routing.routes);
  return {
    scenarios,
    tickets,
    release,
    routes,
    tasks,
    usage: [issues.usage, routing.usage],
    digest: sha(
      JSON.stringify({ release, tickets, scenarios, issues, routing }),
    ),
  };
}
export function selectIssues(raw: unknown, numbers?: number[]) {
  assert.ok(Array.isArray(raw));
  const rows = raw.filter((t) =>
    numbers
      ? numbers.includes(t.number)
      : t.state === "open" ||
        t.changes?.some((x: string) => /重新打开|内容更新|已关闭/.test(x)),
  );
  if (numbers) assert.equal(rows.length, numbers.length, "未取得指定 Issue");
  return cleanTickets(rows);
}
export async function compileBundle(
  evidence: any,
  tickets: Ticket[],
  provider: PlannerProvider,
) {
  const { release, scenarios } = evidence.plan;
  const out = join(root, "plans");
  const issues = await planTasks(out, prepareSources(tickets), provider);
  const routing = await routeRelease(out, scenarios, provider);
  const b: Bundle = {
    release,
    tickets,
    scenarios,
    issues: issues.plan,
    routing: routing.plan,
  };
  verifyBundle(b);
  return { bundle: b, reused: [issues.reused, routing.reused] };
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      provider: { type: "string", default: "disabled" },
      queue: { type: "string", default: "reports/issue-queue/issues.json" },
      issues: { type: "string" },
      changes: { type: "string" },
      evidence: { type: "string", default: releasePlan },
      verify: { type: "string" },
    },
  });
  if (v.verify) {
    const x = verifyBundle(fromDisk(v.verify));
    console.log(
      x.digest,
      x.routes.length,
      "个版本场景",
      x.tasks.length,
      "个 Issue 任务",
    );
    return;
  }
  if (!v.changes) throw Error("缺少 --changes，使用已采集的真实差异");
  const evidence = readJson(v.evidence);
  verifyEvidence(evidence, releaseInput(readJson(v.changes)));
  const numbers = v.issues?.split(",").map(Number);
  if (numbers)
    assert.ok(
      numbers.length <= 20 &&
        numbers.every((n) => Number.isSafeInteger(n) && n > 0),
    );
  const tickets = selectIssues(readJson(v.queue), numbers);
  if (!tickets.length) throw Error("本轮没有选中可规划的 Issue");
  if (v.provider === "disabled") {
    console.log("已核对来源，模型关闭", tickets.length);
    return;
  }
  if (v.provider !== "codex-cli") throw Error("未启用该供应商");
  if (process.env.CI || process.env.GITHUB_ACTIONS)
    throw Error("个人登录禁止用于 CI");
  const { bundle, reused } = await compileBundle(evidence, tickets, codex);
  const out = join(root, verifyBundle(bundle).digest + ".json");
  if (!fs.existsSync(out)) save(out, bundle);
  else assert.deepEqual(fromDisk(out), bundle);
  console.log(out, {
    reused,
    issues: bundle.issues.tasks.length,
    scenarios: bundle.routing.routes.length,
  });
}
if (require.main === module)
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : "规划失败");
    process.exitCode = 2;
  });
