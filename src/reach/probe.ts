import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { ensureRun, repository } from "../author/evidence";
import { readJson, sha } from "../planner/input";
import { save } from "../planner/run";
import { subjects } from "./contract";
import { program } from "./plan";
import { selectedPackage } from "./judge";

const root = join("reports", "p3-reach", "sessions");
const sessionId = /^[a-f0-9]{16}$/;
const runId = /^[1-9]\d{7,15}$/;
const api = "repos/" + repository + "/actions";
const route = api + "/workflows/p3-replay.yml";
const triple = subjects.join(",");
const help = [
  "npm run p3:probe -- --case S035",
  "  --case S038 [--live] [--compare]    真实重复安装，可选 0.1.8 对照",
  "  --case S061 [--confirm]              仅在首次业务失败时独立再测一次",
  "  --case S035,S038,S061                只运行这三项",
  "  --issue 312 或 --issue 313           选择已核对的关联测试，不读取或发布 Issue",
  "  --execute                           按已推送的开发提交执行，默认只预览",
  "  --new                               同一提交明确新增采样，需同时指定 --execute",
  "  --resume <编号>                      默认只读恢复，继续尚未发送的步骤需 --execute",
].join("\n");

export function parseProbe(args: string[]) {
  const { values, tokens } = parseArgs({
    args,
    strict: true,
    tokens: true,
    allowPositionals: false,
    options: {
      case: { type: "string" },
      issue: { type: "string" },
      compare: { type: "boolean" },
      live: { type: "boolean" },
      confirm: { type: "boolean" },
      execute: { type: "boolean" },
      new: { type: "boolean" },
      resume: { type: "string" },
      help: { type: "boolean" },
    },
  });
  const keys = tokens.filter((t) => t.kind === "option").map((t) => t.name);
  assert.equal(keys.length, new Set(keys).size, "参数不可重复");
  if (values.help) {
    assert.equal(keys.length, 1);
    return values;
  }
  if (values.resume !== undefined) {
    assert.ok(
      sessionId.test(values.resume) &&
        keys.every((k) => k === "execute" || k === "resume"),
      "恢复时只接受会话编号和可选 --execute",
    );
    return values;
  }
  assert.ok(!values.new || values.execute, "--new 需要 --execute");
  assert.ok(
    (values.issue === undefined) !== (values.case === undefined),
    "请指定 --case 或 --issue 之一",
  );
  if (values.issue !== undefined) {
    assert.ok(
      values.issue === "312" || values.issue === "313",
      "仅支持已核对的 #312、#313。#115 与 S061 的触发条件不同",
    );
    assert.ok(
      !values.compare && !values.live && !values.confirm,
      "Issue 映射已指定执行方式",
    );
    values.case = values.issue === "312" ? "S035" : "S038";
    if (values.issue === "313") values.compare = values.live = true;
  }
  assert.ok(
    [...subjects, triple].includes(values.case!),
    "只接受 S035、S038、S061 或这三个编号的组合",
  );
  assert.ok(
    !(values.compare || values.live) || values.case === "S038",
    "只有 S038 支持 --compare 和 --live",
  );
  assert.ok(
    !values.confirm || values.case === "S061",
    "只有 S061 可指定 --confirm",
  );
  return values;
}

type Job = { refs: string; spec: string; ifFailed?: true };
export function planFor(v: ReturnType<typeof parseProbe>): Job[] {
  assert.ok(v.case);
  const refs = v.case;
  if (v.compare)
    return [
      { refs, spec: v.live ? "live" : "0.1.9-beta.1" },
      { refs, spec: v.live ? "live-0.1.8" : "0.1.8" },
    ];
  const base = { refs, spec: v.live ? "live" : "" };
  return v.confirm ? [base, { ...base, ifFailed: true }] : [base];
}
export type Request = Job & { branch: string; commit: string; ticket: string };
export function bind(
  branch: string,
  commit: string,
  jobs: Job[],
  salt?: string,
) {
  assert.match(
    branch,
    /^codex\/(?!p3-s042-)[A-Za-z0-9_-]{1,80}$/,
    "只能从测试仓库的受信开发分支调度",
  );
  assert.match(commit, /^[0-9a-f]{40}$/);
  if (salt !== undefined) assert.match(salt, sessionId);
  const id = sha(JSON.stringify([branch, commit, jobs, salt])).slice(0, 16);
  return {
    id,
    requests: jobs.map((j, n) => ({
      ...j,
      branch,
      commit,
      ticket: sha(id + "-" + n).slice(0, 16) + "-" + commit,
    })),
  };
}
export const nameOf = (q: Request) =>
  "P3 verify " + q.refs + " " + (q.spec || "focus") + " " + q.ticket;
export function accepts(q: Request, row: any, id: string) {
  assert.match(id, runId);
  ensureRun(row, q.commit, q.branch, id);
  assert.equal(row.display_title, nameOf(q), "请求编号不匹配");
}
export function pickRun(q: Request, rows: any[]) {
  const matches = rows.filter((r) => r.display_title === nameOf(q));
  assert.ok(matches.length <= 1, "同一请求出现多个批次，请检查，禁止重复派发");
  if (matches.length === 0) return;
  const id = String(matches[0].id);
  accepts(q, matches[0], id);
  return id;
}
export function wantsSecond(jobs: Job[], status?: string) {
  return jobs.length === 2 && (!jobs[1].ifFailed || status === "failed");
}

// A missing counterpart is an execution error. Retain the available evidence
// under its own name and never publish it as a complete comparison.
export async function waitForGroup(
  requests: Request[],
  run: (q: Request) => Promise<string>,
  retain: (q: Request, id: string) => Promise<void>,
) {
  const results = await Promise.allSettled(requests.map(run));
  const missing = results.find((r) => r.status === "rejected");
  const ids: string[] = [];
  for (const [i, r] of results.entries()) {
    if (r.status !== "fulfilled") continue;
    assert.match(r.value, runId);
    if (missing) await retain(requests[i], r.value);
    ids.push(r.value);
  }
  if (missing) throw missing.reason;
  return ids;
}

// A write-once intent precedes the non-idempotent POST. A network timeout can
// lose the reply after GitHub accepted the request. Only read APIs may retry.
export async function once(
  dir: string,
  q: Request,
  execute: boolean,
  post: (q: Request) => string | undefined,
  lookup: (
    q: Request,
    phase: "check" | "recover",
  ) => Promise<string | undefined>,
) {
  const key = join(dir, q.ticket);
  const marker = key + ".intent.json",
    receipt = key + ".receipt.json";
  if (fs.existsSync(receipt)) {
    assert.deepEqual(readJson(marker), q);
    const cached = readJson(receipt) as { run: string };
    assert.match(cached.run, runId);
    return cached.run;
  }
  let id: string | undefined;
  if (!fs.existsSync(marker)) {
    // A new clone may have no local receipt for a dispatch from another
    // checkout. A failed lookup must never turn into a second paid operation.
    id = await lookup(q, "check");
    assert.ok(
      id || execute,
      "还有未发送的请求。继续执行需在原提交上追加 --execute",
    );
    fs.writeFileSync(marker, JSON.stringify(q), { flag: "wx" });
    if (!id) {
      try {
        id = post(q);
      } catch {
        console.warn("未得到调度回执，按请求编号查询已发送的任务。");
      }
    }
  } else assert.deepEqual(readJson(marker), q);
  id ??= await lookup(q, "recover");
  assert.ok(
    id && runId.test(id),
    "无法确认是否已提交，已停止发送。稍后用 --resume 只读查询",
  );
  save(receipt, { run: id });
  return id;
}
export function inspectPairs(
  requests: Request[],
  ids: string[],
  rows: Record<string, any>[],
) {
  assert.equal(ids.length, requests.length);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(
    rows.length,
    requests.reduce((n, q) => n + q.refs.split(",").length, 0),
  );
  requests.forEach((q, i) => {
    const subset = rows.filter((r) => r.run === ids[i]);
    assert.deepEqual(
      subset.map((r) => r.id),
      q.refs.split(","),
    );
    for (const row of subset) {
      assert.equal(row.commit, q.commit);
      assert.equal(
        row.version,
        q.spec.endsWith("0.1.8") ? "0.1.8" : "0.1.9-beta.1",
      );
      if (row.id !== "S038" || !row.pkg) continue;
      const live = q.spec.startsWith("live"),
        { name, category } = selectedPackage(!!q.spec, live);
      assert.equal(row.unpaused, live);
      assert.ok(row.pkg.startsWith(category + "/" + name + "@"));
    }
  });
  if (
    requests.length === 2 &&
    requests[0].refs === "S038" &&
    rows.every((r) => r.status === "passed" || r.status === "failed")
  ) {
    for (const key of [
      "pkg",
      "program",
      "observer",
      "ruyiDigest",
      "indexRowsSha256",
      "vscode",
      "extester",
      "unpaused",
    ])
      assert.ok(
        rows[0][key] != null && rows[0][key] === rows[1][key],
        "两组 " + key + " 不一致或缺失，保留单次记录，不能作为同条件对照",
      );
  }
}

export const git = (...args: string[]) =>
  execFileSync("git", args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 10000,
    stdio: "pipe",
  }).trim();
function call(args: string[], timeout = 27000) {
  const raw = execFileSync("gh", ["api", ...args], {
    encoding: "utf8",
    windowsHide: true,
    timeout,
    maxBuffer: 16777216,
    stdio: "pipe",
    env: {
      ...process.env,
      GH_HOST: "github.com",
      GH_PROMPT_DISABLED: "1",
      GODEBUG: "http2client=0",
    },
  });
  return raw.trim() ? JSON.parse(raw) : null;
}
export async function get(path: string) {
  for (let i = 0; ; i++) {
    try {
      return call([path]);
    } catch (e) {
      if (
        i >= 2 ||
        !/TLS|timed out|ETIMEDOUT|EOF|HTTP 50[234]|ECONN/i.test(String(e))
      )
        throw Error(
          "读取 GitHub 失败，请检查网络、仓库权限或用 --resume 重试读取",
        );
      await delay(1200 * (i + 1));
    }
  }
}
function post(q: Request): string | undefined {
  const data = call([
    "--method",
    "POST",
    route + "/dispatches",
    "-f",
    "ref=" + q.branch,
    "-f",
    "inputs[scope]=verify",
    "-f",
    "inputs[refs]=" + q.refs,
    "-f",
    "inputs[ticket]=" + q.ticket,
    ...(q.spec ? ["-f", "inputs[spec]=" + q.spec] : []),
    "-F",
    "return_run_details=true",
  ]);
  return data?.workflow_run_id ? String(data.workflow_run_id) : undefined;
}
export async function findTicket(
  q: Request,
  read: (path: string) => Promise<any>,
) {
  const rows: any[] = [];
  for (let page = 1; page <= 10; page++) {
    const query = new URLSearchParams({
      event: "workflow_dispatch",
      head_sha: q.commit,
      branch: q.branch,
      per_page: "100",
      page: String(page),
    });
    const data = await read(route + "/runs?" + query);
    assert.ok(
      Number.isSafeInteger(data.total_count) &&
        data.total_count >= 0 &&
        data.total_count <= 1000 &&
        Array.isArray(data.workflow_runs),
      "无法完整查询已有任务",
    );
    rows.push(...data.workflow_runs);
    assert.ok(
      rows.length <= data.total_count &&
        new Set(rows.map((r) => r.id)).size === rows.length,
      "批次列表发生变化，请稍后再查",
    );
    if (rows.length === data.total_count) return pickRun(q, rows);
    assert.equal(data.workflow_runs.length, 100, "任务列表不完整，停止派发");
  }
  throw Error("无法完整查询已有任务");
}
async function recover(q: Request, phase: "check" | "recover") {
  for (let attempt = 0; attempt < (phase === "check" ? 1 : 4); attempt++) {
    if (attempt) await delay(attempt * 1800);
    const match = await findTicket(q, get);
    if (match) return match;
  }
}
// The dispatch response may precede evaluation of GitHub's run-name.
// Re-read only this exact run. Never adopt a provisional or mismatched title.
export async function readMatchingRun(
  q: Request,
  id: string,
  read = get,
  pause: (ms: number) => Promise<void> = delay,
) {
  assert.match(id, runId);
  for (let i = 0; ; i++) {
    const row = await read(api + "/runs/" + id);
    ensureRun(row, q.commit, q.branch, id);
    if (row.display_title === nameOf(q)) return row;
    if (
      i === 3 ||
      !["requested", "pending", "waiting", "queued", "in_progress"].includes(
        row.status,
      ) ||
      String(row.display_title).startsWith("P3 verify ")
    )
      throw Error("请求编号不匹配，未采信运行 " + id);
    await pause(1000 * (i + 1));
  }
}
async function watch(q: Request, id: string) {
  const deadline = Date.now() + (q.refs === "frontier" ? 42 : q.refs === "lab" ? 30 : 18) * 60 * 1000;
  let status = "";
  do {
    const row = await readMatchingRun(q, id);
    if (row.status !== status) {
      status = row.status;
      console.log(
        q.refs,
        q.spec || "focus",
        "https://github.com/" + repository + "/actions/runs/" + id,
        status,
        row.conclusion ?? "",
      );
    }
    if (status === "completed") {
      assert.ok(
        ["success", "failure"].includes(row.conclusion),
        "运行被取消或中断，不能计通过",
      );
      return;
    }
    await delay(12000);
  } while (Date.now() < deadline);
  throw Error("等待超时，请从已有批次续看");
}

type Session = {
  args: string[];
  branch: string;
  commit: string;
  salt?: string;
};
function resumeState(state: Session) {
  assert.ok(
    Array.isArray(state.args) && state.args.every((a) => typeof a === "string"),
  );
  const options = parseProbe(state.args);
  assert.ok(
    !options.execute && !options.resume && !options.new && !options.help,
  );
  return bind(state.branch, state.commit, planFor(options), state.salt);
}

export async function checkDispatch(state: { branch: string; commit: string }) {
  assert.ok(!process.env.GITHUB_ACTIONS && !process.env.CI, "只能在本机派发");
  assert.equal(
    git("remote", "get-url", "origin"),
    "https://github.com/" + repository + ".git",
  );
  assert.equal(git("branch", "--show-current"), state.branch);
  assert.equal(git("rev-parse", "HEAD"), state.commit);
  assert.equal(
    git("status", "--porcelain", "--untracked-files=no"),
    "",
    "请先提交受信源码的修改",
  );
  assert.equal(
    (await get("repos/" + repository + "/git/ref/heads/" + state.branch)).object
      .sha,
    state.commit,
    "远端分支与本地不一致",
  );
}
export async function dispatch(dir: string, q: Request, execute: boolean) {
  const id = await once(dir, q, execute, post, recover);
  console.log("已关联", q.refs, id);
  await watch(q, id);
  return id;
}
async function cli(args: string[]) {
  const options = parseProbe(args);
  if (options.help) {
    console.log(help);
    return 0;
  }
  program();
  const state: Session = options.resume
    ? (readJson(join(root, options.resume, "session.json")) as Session)
    : {
        branch: git("branch", "--show-current"),
        commit: git("rev-parse", "HEAD"),
        args: args.filter((a) => a !== "--execute" && a !== "--new"),
        ...(options.new ? { salt: randomBytes(8).toString("hex") } : {}),
      };
  const { id, requests } = resumeState(state);
  if (options.resume) assert.equal(id, options.resume, "会话与计划不对应");
  const dir = join(root, id);
  console.log("测试仓库", repository, state.branch, state.commit, "会话", id);
  for (const q of requests)
    console.log(
      "·",
      q.refs,
      "VSIX",
      q.spec.endsWith("0.1.8") ? "0.1.8" : "0.1.9-beta.1",
      q.refs === "S038"
        ? q.spec.startsWith("live")
          ? "真实自然下载"
          : q.spec
            ? "同包暂停对照"
            : "wlink 受控窗口"
        : q.refs === "S061"
          ? "真实双安装扫描"
          : q.refs === "S035"
            ? "取消后检查进程"
            : "仅指定三项",
      q.ifFailed ? "仅首次断言失败时执行" : "",
    );
  if (!options.resume && !options.execute) {
    console.log("仅预览，未联网。确认执行可追加 --execute");
    return 0;
  }
  assert.ok(
    !process.env.GITHUB_ACTIONS && !process.env.CI,
    "调度器仅供本机使用",
  );
  if (options.execute) await checkDispatch(state);
  fs.mkdirSync(dir, { recursive: true });
  const file = join(dir, "session.json");
  if (fs.existsSync(file))
    assert.deepEqual(resumeState(readJson(file) as Session), { id, requests });
  else fs.writeFileSync(file, JSON.stringify(state, null, 2), { flag: "wx" });
  console.log("恢复命令 npm run p3:probe -- --resume " + id);
  const run = (q: Request) => dispatch(dir, q, !!options.execute);
  const { verifyBatches } = await import("./report.js");
  const { buildBoard } = await import("./board.js");
  const collect = async (
    ids: string[],
    selected = requests.slice(0, ids.length),
    out = dir,
  ) => {
    const descriptors = ids
      .map(
        (run, i) =>
          run +
          ":" +
          (selected[i].refs === triple ? "three" : selected[i].refs),
      )
      .join(",");
    const checked = await verifyBatches(descriptors, false, out, (rows) =>
      inspectPairs(selected, ids, rows),
    );
    const output = join(out, "board.html");
    buildBoard(join(out, "verified.json"), output);
    console.log("已复核", checked.counts, "本地看板", output);
    return checked;
  };
  // Independent version controls can run together. Always retain an available
  // first report before deciding whether the S061 repeat is warranted.
  const conditional = requests[1]?.ifFailed;
  const ids = await waitForGroup(
    conditional ? requests.slice(0, 1) : requests,
    run,
    async (request, runId) => {
      console.warn(
        "对照组不完整，单独保存已完成批次 " + runId + "，不作版本对照。",
      );
      await collect([runId], [request], join(dir, "partial-" + runId));
    },
  );
  let result = await collect(ids);
  if (conditional && wantsSecond(requests, result.rows[0].status)) {
    ids.push(await run(requests[1]));
    result = await collect(ids);
  }
  for (const f of result.conclusions) console.log(f.id, f.summary);
  return result.rows.every((r) => r.status === "passed") ? 0 : 1;
}
if (require.main === module)
  cli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((e) => {
      console.error(String(e).slice(0, 380));
      process.exitCode = 2;
    });
