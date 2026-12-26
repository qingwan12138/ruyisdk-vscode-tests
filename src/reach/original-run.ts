import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { issueTarget } from "../issueQueue";
import { planTasks, prepareSources, type Ticket } from "../explore/design";
import { readJson, sha } from "../planner/input";
import { codex } from "../planner/codex";
import { save } from "../planner/run";
import { author, fetchTicket } from "./original-author";
import {
  qualify,
  readIssueIds,
  restoreOriginal,
  reviewedTickets,
  upstream,
} from "./original-contract";
import { originalSession, programs, parseOriginal } from "./original-session";
import { checkDispatch, git, dispatch, waitForGroup } from "./probe";
import { collectOriginal, readOriginalArchive } from "./original-report";

const root = join("reports", "p3-reach", "issues");
type Session = ReturnType<typeof originalSession>;
const help = [
  "npm run p3:issue -- --sample              用仓库内归档生成离线看板，不执行测试",
  "  --recheck [--offline]                    按原始日志复核归档，退出码保留业务结果",
  "npm run p3:issue -- --issue 312,313         只读核对原文，显示计划",
  "  --issue <编号、#编号或上游链接>           可用逗号连接，最多 10 条",
  "  --offline                               查看审核过的本地样本",
  "  --provider codex-cli                     使用本地 CLI 设计，未知路径仅写候选任务",
  "  --execute                               只执行已审核且内容一致的原例",
  "  --new                                   显式新增一次采样，需 --execute",
  "  --resume <会话> [--offline]              复核已有任务，不会重新派发",
].join("\n");

async function intake(numbers: number[], offline: boolean) {
  if (offline) {
    const saved = reviewedTickets();
    return numbers.map((n) => {
      const t = saved.find((t) => t.number === n);
      assert.ok(t, "#" + n + " 未收入审核样本");
      return t;
    });
  }
  const tickets: Ticket[] = [];
  for (const n of numbers) tickets.push(await fetchTicket(n));
  return tickets;
}
async function start(v: ReturnType<typeof parseOriginal>) {
  assert.ok(v.issue);
  const tickets = await intake(readIssueIds(v.issue), !!v.offline);
  const selections = tickets.map((t) => ({
    ref: t.ref,
    url: "https://github.com/" + upstream + "/issues/" + t.number,
    digest: t.digest,
    state: t.state,
    updated: t.updated,
    existingCase: issueTarget(t.number)?.id,
    ...qualify(t),
  }));
  const inbox = join(
    root,
    "intake",
    sha(JSON.stringify(selections)).slice(0, 20),
  );
  fs.mkdirSync(inbox, { recursive: true });
  save(join(inbox, "selection.json"), selections);
  for (const row of selections)
    console.log(row.ref, row.reason, "目录关联", row.existingCase ?? "无");
  const gaps = tickets.filter((t) => !qualify(t).ready),
    approved = tickets.filter((t) => qualify(t).ready);
  if (gaps.length && v.provider) {
    const data = await planTasks(
      join(root, "proposals"),
      prepareSources(gaps),
      codex,
    );
    console.log("候选用例仅待审核", data.path, data.plan.tasks.length);
    save(join(inbox, "pending.json"), data.plan);
  }
  if (gaps.length && v.execute)
    throw Error(
      "有未审核、已关闭或内容有变化的来源，整组停止派发。请单独选择已审核的原例",
    );
  if (!approved.length) {
    console.log("无已审核的原例。未执行。", inbox);
    return;
  }
  const generated = v.provider ? await author(approved) : undefined;
  const reviewed = programs();
  const tasks = approved.map((t) => {
    const fresh = generated?.plan.tests.find((x) => x.id === t.ref);
    const task = fresh
      ? restoreOriginal(fresh.id, fresh.spec)
      : reviewed.find((x) => x.key === t.ref);
    assert.ok(
      task &&
        task.digest === t.digest &&
        (!generated || fresh?.hash === task.hash),
    );
    return task;
  });
  if (generated)
    console.log(
      generated.reused ? "已校验本机缓存" : "已生成受限测试",
      generated.path,
    );
  for (const t of tasks)
    console.log(
      t.key,
      "VSIX",
      t.job.version,
      "Ruyi",
      t.job.cli,
      "VS Code",
      t.job.host,
      t.ops.filter((x) => x === "capture").length,
      "张计划截图",
      t.hash.slice(0, 12),
    );
  save(join(inbox, "programs.json"), tasks);
  if (!v.execute) {
    console.log("仅预览，未执行。", inbox);
    return;
  }
  const plan = originalSession({
    branch: git("branch", "--show-current"),
    commit: git("rev-parse", "HEAD"),
    specs: tasks.map((t) => t.spec),
    ...(v.new ? { salt: randomBytes(8).toString("hex") } : {}),
  });
  await checkDispatch(plan.state);
  // A new comment, edit, close or reopen during model generation invalidates the plan.
  for (const ticket of approved)
    assert.deepEqual(
      qualify(await fetchTicket(ticket.number)).ready,
      true,
      "调度前 Issue 已变化",
    );
  return plan;
}

async function execute(plan: Session, allowPost: boolean, offline: boolean) {
  const dir = join(root, plan.id),
    receipts = join(root, "receipts");
  fs.mkdirSync(receipts, { recursive: true });
  fs.mkdirSync(dir, { recursive: true });
  const state = join(dir, "session.json");
  if (fs.existsSync(state))
    assert.deepEqual(originalSession(readJson(state)), plan);
  else {
    assert.ok(allowPost);
    fs.writeFileSync(state, JSON.stringify(plan.state, null, 2), {
      flag: "wx",
    });
  }
  console.log("恢复命令 npm run p3:issue -- --resume " + plan.id);
  const ids = await waitForGroup(
    plan.requests,
    async (q) => {
      if (!offline) return dispatch(receipts, q, allowPost);
      assert.deepEqual(readJson(join(receipts, q.ticket + ".intent.json")), q);
      const cached = readJson(join(receipts, q.ticket + ".receipt.json")) as {
        run: string;
      };
      assert.match(cached.run, /^[1-9]\d{7,15}$/);
      return cached.run;
    },
    async (q, id) => {
      console.warn("其余任务未完整收取，单独保留", q.refs, id);
      const i = plan.requests.indexOf(q);
      await collectOriginal(
        [plan.tasks[i]],
        [id],
        plan.state,
        offline,
        join(dir, "partial-" + id),
      );
    },
  );
  const cards = await collectOriginal(
    plan.tasks,
    ids,
    plan.state,
    offline,
    dir,
  );
  return cards.every((c) => c.status === "passed") ? 0 : 1;
}
export async function originalCLI(args: string[]) {
  const v = parseOriginal(args);
  if (v.help) {
    console.log(help);
    return 0;
  }
  assert.ok(!process.env.CI && !process.env.GITHUB_ACTIONS, "仅本机调度或读取");
  if (v.sample || v.recheck)
    return readOriginalArchive(!!v.recheck, !!v.offline);
  const plan = v.resume
    ? originalSession(readJson(join(root, v.resume, "session.json")))
    : await start(v);
  if (!plan) return 0;
  if (v.resume) assert.equal(plan.id, v.resume);
  return execute(plan, !!v.execute, !!v.offline);
}
if (require.main === module)
  originalCLI(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((e) => {
      // Never dump an assertion diff containing an upstream body or CLI output.
      console.error(
        "Issue 复验中断",
        String(e).split(/\r?\n/)[0].slice(0, 212),
      );
      process.exitCode = 2;
    });
