import fs from "node:fs";
import { join } from "node:path";
import { browser, cfg } from "../pages";
import { live } from "../explore/recover";
import { notificationButton } from "../reach/original-ui";
import { observedTransfer } from "../reach/original-observations";
import { need } from "../reach/judge";
import { Blocked } from "../results";
import { maxTransferMs } from "../transferWatch";
import { messages, type Shot } from "./venv-wizard";
import {
  matchExec,
  matchesRunning,
  transfer,
  type Target,
  type Mark,
} from "./parallel-judge";

export const now = () => Date.now() / 1000;
const failure = (t: Target) => 'Failed to install package "' + t.name + '".';
const success = (t: Target) =>
  "Successfully installed " + t.name + " " + t.version;
export const calls = () =>
  fs
    .readFileSync(cfg.calls, "utf8")
    .split("\n")
    .slice(0, -1)
    .filter(Boolean)
    .map((s) => JSON.parse(s));
const stderr = (m: Mark) => {
  const file = join(cfg.out, "install-" + m.pid + ".stderr");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};
const finish = (a: any, t: Target) => {
  const s = a.terminal[t.name]?.text as string | undefined;
  return {
    ok: s?.replace(/^✓\s*/, "") === success(t),
    failed: s === failure(t),
    cancelled: !!s && s.includes(t.name) && /cancell?ed/i.test(s),
  };
};

export async function sample(a: any, targets: Target[]) {
  const notes = (await messages()).filter((n) =>
    targets.some((t) => n.includes(t.name)),
  );
  const at = now();
  if (JSON.stringify(a.timeline.at(-1)?.notes) !== JSON.stringify(notes))
    a.timeline.push({ at, notes });
  for (const t of targets) {
    const text = notes.find(
      (s) =>
        s.includes(t.name) &&
        (s === failure(t) || s.includes(success(t)) || /cancell?ed/i.test(s)),
    );
    if (text && !a.terminal[t.name]) a.terminal[t.name] = { at, text };
  }
  return notes;
}

// Pick by exact progress title, then recheck both visible notifications, the
// first archive and both process identities immediately before the native click.
export async function cancel(a: any, targets: [Target, Target]) {
  const [x, y] = targets;
  const marks = () => matchExec(calls(), targets, cfg.binary);
  const ready = async () => {
    const notes = await sample(a, targets);
    if (Object.keys(a.terminal).length)
      throw new Blocked("已有任务先行结束，无法证明取消隔离");
    if (
      !targets.every(
        (t) => notes.filter((n) => matchesRunning(t).test(n)).length === 1,
      )
    )
      return false;
    if (calls().filter((e) => e.event === "exec").length < 2) return false;
    const [first, second] = marks();
    const raw = stderr(first),
      one = transfer(raw, x),
      two = transfer(stderr(second), y);
    if (one.done || two.done)
      throw new Blocked("两个任务重叠时段过短，未向已完成的下载发送取消");
    const point = observedTransfer(raw, x.bytes, now());
    if (!point || !one.match || point.req_id !== one.request) return false;
    return { point, notes, one, two };
  };
  a.overlap = await browser.driver.wait(
    ready,
    165000,
    "没有观察到两项带包名的并发通知与第一项增长中的下载",
    90,
  );
  a.process = marks();
  const button = await notificationButton(
    matchesRunning(x),
    "Cancel",
    (a.cancelTarget = []),
  );
  a.buttonNotice = await browser.driver.executeScript<string>(
    (el: HTMLElement) =>
      el
        .closest(".notification-list-item, .monaco-list-row")
        ?.querySelector<HTMLElement>(".notification-list-item-message")
        ?.innerText.trim() ?? "",
    button,
  );
  need(matchesRunning(x).test(a.buttonNotice), "取消按钮未绑定到首项通知");
  const before = await ready();
  need(before, "定向点击前任务已结束或进度不再可核实");
  const [first, second] = a.process as Mark[];
  a.liveBefore = [live(first), live(second)];
  need(
    a.liveBefore.every((procs: { id: string }[], i: number) =>
      procs.some((p) => p.id === String(a.process[i].pid)),
    ),
    "取消前没有同时运行或等待的两个真实 Ruyi 主进程",
  );
  a.beforeClick = before;
  a.cancelTargetName = x.name;
  a.clickStart = now();
  await button.click();
  a.clickEnd = now();
}

async function details(a: any, t: Target, targets: Target[], shot: Shot) {
  const escaped = failure(t).replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  const button = await notificationButton(
    new RegExp("^" + escaped + "$"),
    "View Details",
    (a.detailsTarget = []),
  );
  await button.click();
  let prev = "";
  await browser.driver.wait(
    async () => {
      await sample(a, targets);
      const text = await browser.driver.executeScript<string>(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            ".editor-instance .monaco-editor .view-lines",
          ),
        )
          .filter(
            (e) => e.checkVisibility() && e.getBoundingClientRect().height > 0,
          )
          .map((e) => e.innerText)
          .join("\n")
          .replaceAll("\u00a0", " ")
          .trim(),
      );
      a.details = text;
      if (prev === text && text) return true;
      prev = text;
      return false;
    },
    9000,
    "没有可见的首项详情正文",
    220,
  );
  await shot("first-details");
}

export async function settle(a: any, targets: [Target, Target], shot: Shot) {
  const [x, y] = targets;
  const process = a.process as Mark[];
  let ended = 0,
    firstGone = 0;
  await browser.driver.wait(
    async () => {
      await sample(a, targets);
      if (finish(a, x).failed && a.details === undefined) {
        await shot("first-terminal");
        await details(a, x, targets, shot);
      }
      const t = now();
      // The exec wrapper keeps Ruyi as the plugin's real signal target. It
      // cannot report waitpid exit codes, so require the marked processes to
      // disappear and check terminal notifications plus an independent CLI list.
      a.remainingProcesses = process.map(live);
      if (!firstGone && !a.remainingProcesses[0].length) firstGone = t;
      if (a.remainingProcesses.some((p: unknown[]) => p.length)) return false;
      if (!ended) ended = t;
      return !!(a.terminal[x.name] && a.terminal[y.name]) || t - ended > 10;
    },
    maxTransferMs + 25000,
    "两项真实进程没有在时限内退出，未提前刷新",
    275,
  );
  a.firstGone = firstGone;
  a.ended = ended;
  a.finalMarks = matchExec(calls(), targets, cfg.binary);
  need(
    JSON.stringify(a.process) === JSON.stringify(a.finalMarks),
    "取消前后安装进程发生变化",
  );
  a.transfers = process.map((m, i) => transfer(stderr(m), targets[i]));
  a.confirmedCancel =
    finish(a, x).cancelled ||
    (finish(a, x).failed && a.details === "Command cancelled");
  a.confirmedSuccess = finish(a, y).ok;
  if (a.confirmedCancel && finish(a, x).failed)
    a.presentation =
      "首项取消显示失败，仅详情明确取消，独立记录 #312，不替代通知措辞验收";
  a.execution =
    a.transfers[1].started === undefined
      ? "第二项无有效传输字节"
      : a.transfers[1].started < a.clickStart * 1e6
        ? "取消前已同时传输"
        : "第二项在取消后传输，不推定 CLI 的排队策略";
}
