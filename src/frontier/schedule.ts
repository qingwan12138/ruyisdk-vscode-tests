import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { collect } from "./collect";
import {
  parseFocus,
  routeEvents,
  dispatchPlan,
  progress,
  reportLine,
  verifyResult,
  type State,
  type Sample,
} from "./focus";
import { checkDispatch, dispatch, git, type Request } from "../reach/probe";
import { save } from "../planner/run";
import { readJson, sha } from "../planner/input";
import { cliVersion, details } from "./catalog";

const root = join("reports", "p3-frontier", "focus");
const id = z.string().regex(/^[0-9a-f]{16}$/);
const runId = z.string().regex(/^[1-9]\d{7,15}$/);
const sessionSchema = z.strictObject({
  branch: z.string(),
  commit: z.string(),
  keys: z.array(z.string()),
  budget: z.int().min(1).max(6),
  event: z
    .strictObject({
      until: z.iso.datetime(),
      feed: z.custom<Sample["feed"]>((x) => !!x),
    })
    .optional(),
});
const help = [
  "npm run p3:focus -- --case S007-zh,X001 [--budget 4] [--execute]",
  "npm run p3:focus -- --events [--offline | --execute]",
  "npm run p3:focus -- --resume <本机会话编号> [--offline | --execute]",
  "只处理已审核的定向项。默认仅预览。--events 仅取已审核的发行与问题交集。--offline 只读已有现场。",
  "默认上限 4 条，最多 6 条，含有明确传输证据的单轮重试。有效的失败判定同样去重，并保留非零退出码。",
].join("\n");
function eventFile(fingerprint: string) {
  assert.match(fingerprint, /^[a-f0-9]{64}$/);
  return join(root, "consumed", fingerprint + ".json");
}
function sessionDir(session: string) {
  return join(root, id.parse(session));
}
function recovered(session: string) {
  const state = sessionSchema.parse(
    readJson(join(sessionDir(session), "session.json")),
  );
  assert.equal(dispatchPlan(state).id, session);
  return state;
}
function sample(offline: boolean) {
  if (!offline) {
    const env = { ...process.env };
    for (const k of Object.keys(env))
      if (
        k.startsWith("P3_") ||
        (k.startsWith("GITHUB_") && !["GITHUB_TOKEN"].includes(k))
      )
        delete env[k];
    execFileSync(
      process.execPath,
      [join(__dirname, "../explore/cycle.js"), "discover", "--previous", "new"],
      {
        encoding: "utf8",
        timeout: 600000,
        env,
        stdio: ["ignore", "inherit", "inherit"],
      },
    );
  }
  const r = readJson("reports/p3-explore/feed/selection.json") as any;
  assert.ok(
    r.ctx.branch === "local" && r.ctx.attempt === "1" && !r.status.drill,
  );
  if (!offline) assert.equal(r.ctx.revision, git("rev-parse", "HEAD"));
  const age = Date.now() - Date.parse(r.until);
  assert.ok(
    age >= 0 && (offline || age < 15 * 60 * 1000),
    "本轮事件采集缺失或过期",
  );
  const data = { until: r.until, feed: r.feed } as Sample;
  assert.deepEqual(routeEvents(data).queue, r.plan.queue);
  return data;
}
function onceFile(path: string, data: unknown) {
  const value = JSON.parse(JSON.stringify(data));
  if (!fs.existsSync(path))
    fs.writeFileSync(path, JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
    });
  assert.deepEqual(readJson(path), value, "已有记录与当前证据不一致，停止");
}
function textFile(path: string, value: string) {
  const tmp = path + "." + randomUUID() + ".tmp";
  fs.writeFileSync(tmp, value, { flag: "wx" });
  fs.renameSync(tmp, path);
}
export async function executeFocus(
  state: State,
  execute: boolean,
  offline: boolean,
) {
  assert.ok(!execute || !offline);
  const initial = dispatchPlan(state),
    dir = sessionDir(initial.id);
  const route = state.event && routeEvents(state.event);
  const sessionFile = join(dir, "session.json");
  if (execute) await checkDispatch(state);
  if (!offline) fs.mkdirSync(dir, { recursive: true });
  assert.ok(execute || fs.existsSync(sessionFile), "找不到此前会话");
  if (fs.existsSync(sessionFile))
    assert.deepEqual(recovered(initial.id), state);
  else onceFile(sessionFile, state);
  const stage = async (q: Request) => {
    const file = join(dir, q.ticket + ".receipt.json");
    const run = offline
      ? runId.parse((readJson(file) as any).run)
      : await dispatch(dir, q, execute);
    if (offline)
      assert.deepEqual(readJson(join(dir, q.ticket + ".intent.json")), q);
    const result = await collect(run, offline);
    const out = join(dir, run + ".json");
    if (!offline) save(out, result);
    verifyResult(q, run, result);
    if (offline)
      assert.deepEqual(readJson(out), JSON.parse(JSON.stringify(result)));
    return result;
  };
  const first = await stage(initial.requests[0]);
  let status = progress(first.rows, [], state.budget);
  const groups = [first];
  if (status.remaining.length) {
    const q = dispatchPlan(state, status.remaining, first.ctx.run).requests[0];
    if (execute || fs.existsSync(join(dir, q.ticket + ".intent.json"))) {
      if (execute) await checkDispatch(state);
      const retry = await stage(q);
      groups.push(retry);
      status = progress(first.rows, retry.rows, state.budget);
    }
  }
  const result = {
    session: initial.id,
    branch: state.branch,
    commit: state.commit,
    budget: state.budget,
    route: route
      ? {
          policy: route.policy,
          matched: route.matched,
          fingerprint: route.fingerprint,
        }
      : null,
    runs: groups.map((g) => g.ctx.run),
    ...status,
  };
  const json = join(dir, "result.json"),
    md = join(dir, "summary.md");
  const saved = JSON.parse(JSON.stringify(result));
  const lines = [
    "# P3 定向执行报告",
    "",
    "会话 " + initial.id + " · " + state.branch + " · " + state.commit,
    "",
    "预算 " +
      state.budget +
      " 项，已执行 " +
      (status.initial.length + status.second.length) +
      " 项。首轮与重试分别存档，失败不会转成通过。",
    "",
    ...(route
      ? [
          "核验 " +
            route.queue.length +
            " 个事件，" +
            route.matched.length +
            " 个符合本次组合规则，其余未在本会话消费。",
          "",
        ]
      : []),
    "|用例|原始判定|Actions|附注|",
    "|---|---|---|---|",
    ...status.initial.map(reportLine),
    ...(status.second.length
      ? [
          "",
          "## 仅重试传输异常",
          "",
          "|用例|重试判定|Actions|附注|",
          "|---|---|---|---|",
          ...status.second.map(reportLine),
        ]
      : []),
    "",
    status.complete
      ? status.success
        ? "全部目标通过。"
        : "所有目标已有判定，保留失败并转人工复核。"
      : "仍有待核项。不得标记验收通过。",
    "",
  ];
  if (offline) {
    assert.deepEqual(readJson(json), saved);
    assert.equal(fs.readFileSync(md, "utf8"), lines.join("\n"));
  } else {
    if (fs.existsSync(json) && (readJson(json) as any).complete)
      assert.deepEqual(readJson(json), saved);
    save(json, saved);
    textFile(md, lines.join("\n"));
    if (route && status.complete) {
      fs.mkdirSync(join(root, "consumed"), { recursive: true });
      onceFile(eventFile(route.fingerprint), {
        session: initial.id,
        hash: sha(JSON.stringify(saved)),
      });
    }
  }
  console.log(
    md,
    "\n",
    status.fresh.map((r) => r.key + " " + r.status).join(" · "),
  );
  return saved as typeof result;
}
export async function focus(args: string[]) {
  const o = parseFocus(args);
  if (o.help) {
    console.log(help);
    return 0;
  }
  assert.ok(
    !process.env.GITHUB_ACTIONS && !process.env.CI,
    "仅在本地调用受信调度器",
  );
  let s: State;
  if (o.resume) s = recovered(o.resume);
  else {
    const branch = git("branch", "--show-current"),
      commit = git("rev-parse", "HEAD");
    if (o.events) {
      const event = sample(!!o.offline),
        route = routeEvents(event);
      console.log(
        "事件",
        route.queue.length,
        "符合本轮规则",
        route.matched.length,
        "待审核",
        route.queue
          .filter((r) => !["approved", "archived"].includes(r.reason))
          .map((r) => r.label),
      );
      if (!route.keys.length) {
        console.log("无可派发的组合，未执行。");
        return 0;
      }
      const cursor = eventFile(route.fingerprint);
      if (fs.existsSync(cursor)) {
        const link = z
          .strictObject({
            session: id,
            hash: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .parse(readJson(cursor));
        const prior = await executeFocus(recovered(link.session), false, true);
        assert.ok(
          prior.complete &&
            prior.route?.fingerprint === route.fingerprint &&
            link.hash === sha(JSON.stringify(prior)),
        );
        console.log(
          "已核验同一事件组合，新增执行 0，保留此前判定",
          prior.session,
        );
        return prior.success ? 0 : 1;
      }
      s = { branch, commit, keys: route.keys, budget: o.budget, event };
    } else s = { branch, commit, keys: o.case!.split(","), budget: o.budget };
  }
  const proposed = dispatchPlan(s);
  console.log("会话", proposed.id, "提交", s.commit, "预算", s.budget);
  for (const k of s.keys)
    console.log(k, details(k).version, cliVersion(k), details(k).layer);
  if (!o.resume && !o.execute) {
    console.log("仅预览，未派发。");
    return 0;
  }
  const result = await executeFocus(s, !!o.execute, !!o.offline);
  return result.success ? 0 : result.complete ? 1 : 2;
}
if (require.main === module)
  focus(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((e) => {
      console.error(String(e).slice(0, 420));
      process.exitCode = 2;
    });
