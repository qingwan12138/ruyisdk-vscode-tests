import { isDeepStrictEqual as same } from "node:util";
import { Blocked } from "../results";
import { control } from "./evidence";
import { need } from "./judge";
import {
  originalPackages,
  originalTarget,
  originalState,
  type OriginalID,
} from "./original-observations";

function positive(t: number) {
  return Number.isFinite(t) && t > 0;
}
function during(a: any, op: string, ...times: number[]) {
  const i = a.actions.findIndex((s: any) => s.op === op);
  const begin = a.actions[i]?.at,
    end = a.actions[i + 1]?.at;
  need(
    i >= 0 &&
      positive(begin) &&
      positive(end) &&
      times.every(
        (t, j) => positive(t) && (j ? times[j - 1] : begin) <= t && t <= end,
      ),
    "证据不在动作窗口内 " + op,
  );
}
function ready(samples: any[]) {
  return (
    Array.isArray(samples) &&
    samples.some(
      (s) =>
        s.ready === true &&
        Array.isArray(s.rect) &&
        s.rect.length === 4 &&
        s.rect.every(Number.isFinite) &&
        s.rect[2] > 0 &&
        s.rect[3] > 0,
    )
  );
}
function sample(t: any, bytes: number) {
  need(
    positive(t?.at) &&
      typeof t.req_id === "string" &&
      t.req_id.length > 0 &&
      t.total === bytes &&
      Array.isArray(t.records) &&
      t.records.length === 2,
    "缺少真实传输的两条增长记录",
  );
  const [x, y] = t.records;
  need(
    [x, y].every(
      (p) =>
        p.ty === "downloadprogress-v1" &&
        p.req_id === t.req_id &&
        p.total_bytes === bytes &&
        p.done === false &&
        p.error === null &&
        Number.isSafeInteger(p.progress_bytes) &&
        Number.isSafeInteger(p.t) &&
        p.t > 0,
    ) &&
      x.progress_bytes > 0 &&
      x.progress_bytes < y.progress_bytes &&
      y.progress_bytes === t.bytes &&
      t.bytes < bytes &&
      x.t <= y.t &&
      Math.floor(y.t / 1000) <= Math.round(t.at * 1000),
    "传输进度与请求、采样或总量不符",
  );
}

// Use the original UI assertions. Missing evidence is never counted as a
// product failure, even when the recorded error text names an issue.
export function originalFaults(id: OriginalID, a: any): string[] {
  try {
    const pkg = originalPackages[id],
      { category, name } = pkg;
    const row = category + "/" + name + "@" + a.version;
    need(
      same(a.package, pkg) &&
        typeof a.version === "string" &&
        a.version.length > 0 &&
        Number.isSafeInteger(a.indexBytes) &&
        a.indexBytes >= 32 * 1024 * 1024 &&
        same(a.errors, []) &&
        same(a.before, { installed: false, downloaded: false }),
      "初始包或取证前提不完整",
    );
    for (const tree of [a.rowBefore, a.afterRefresh.tree])
      need(
        [category, name, a.version].every((x) => tree.rows.includes(x)),
        "缺少所选版本树行",
      );
    control(a.original, row);
    control(a.afterRefresh.meta, row);
    need(
      a.original.enabled &&
        !a.original.busy &&
        a.finalBusy === a.afterRefresh.meta.busy,
      "初始按钮或终态忙碌记录不符",
    );
    const running = (s: string) =>
      s.startsWith("Installing " + name + "...") ||
      s.startsWith("Installing " + name + ":");
    need(
      a.notices.length === 3 &&
        a.notices[0] === "Install " + name + " " + a.version + "?" &&
        running(a.notices[1]) &&
        Array.isArray(a.terminal) &&
        a.stopped === !a.terminal.some(running),
      "确认框、下载通知或终态通知不明",
    );
    for (const state of [a.afterInstall, a.afterRefreshCli])
      need(
        typeof state.installed === "boolean" &&
          typeof state.downloaded === "boolean",
        "缺少 CLI 终态",
      );
    const label = a.afterRefresh.label;
    const installed = /\b1\/\d+ installed/.test(label);
    need(
      typeof label === "string" &&
        label.startsWith(name) &&
        /^(?:$|\s|\()/.test(label.slice(name.length)) &&
        a.afterRefresh.installed ===
          (installed || /codicon-check\b/.test(a.afterRefresh.meta.html)),
      "缺少对应软件包的可见终态",
    );
    sample(a.transfer, a.indexBytes);
    sample(a.activeTransfer, a.indexBytes);
    during(a, "observeTransfer", a.transfer.at);
    need(
      same(a.activeBytes, [a.transfer.bytes, a.indexBytes]) &&
        a.activeTransfer.req_id === a.transfer.req_id &&
        a.activeTransfer.bytes >= a.transfer.bytes &&
        a.activeTransfer.at >= a.transfer.at,
      "动作与下载请求不匹配",
    );
    const faults: string[] = [];
    if (id === "I312") {
      during(a, "cancel", a.activeTransfer.at, a.cancelClickAt, a.cancelAt);
      during(a, "readNotice", a.noticeAt);
      need(
        ready(a.cancelTarget) &&
          a.cancelClicked === true &&
          a.cancelAt <= a.noticeAt &&
          a.cancelNotice === a.notices[2],
        "缺少取消动作或其结果",
      );
      if (a.cancelNotice === 'Failed to install package "' + name + '".') {
        during(a, "readDetails", a.detailsAt);
        need(
          a.detailsClicked === true &&
            ready(a.detailsTarget) &&
            typeof a.details === "string" &&
            /(?:^|\n)Command cancelled(?:$|\n)/.test(a.details.trim()) &&
            a.text === a.details,
          "失败通知缺少可见的 Command cancelled 详情",
        );
        faults.push("#312 主动取消显示安装失败");
      } else {
        need(
          typeof a.cancelNotice === "string" &&
            a.cancelNotice.length > 0 &&
            !/^Failed to install package/.test(a.cancelNotice),
          "取消结果不是目标包的通知",
        );
        if (!/\bcancell?ed\b/i.test(a.cancelNotice))
          faults.push("取消后未明确提示取消");
      }
      if (
        a.afterInstall.installed ||
        a.afterRefreshCli.installed ||
        a.afterRefresh.installed ||
        /\bInstalled\b/.test(a.afterRefresh.meta.html)
      )
        faults.push("取消后仍显示已安装");
      if (!a.stopped || a.finalBusy) faults.push("取消后进度未关闭");
    } else {
      during(a, "inspectRow", a.rowAt, a.activeTransfer.at);
      during(a, "waitForFinish", a.noticeAt);
      control(a.during, row);
      need(
        a.stillRunning === true &&
          a.duringNotices.some(running) &&
          a.busy === (!a.during.enabled || a.during.busy),
        "未在原包下载通知可见时核实安装入口",
      );
      need(
        a.finishNotice === a.notices[2] &&
          ["", "✓ "].some(
            (prefix) =>
              a.finishNotice ===
              prefix + "Successfully installed " + name + " " + a.version,
          ),
        "下载未成功或安装完成通知与版本不符",
      );
      if (!a.afterInstall.installed || !a.afterRefreshCli.installed)
        faults.push("CLI 未确认目标版本安装成功");
      if (!installed) faults.push("包标签未显示 1/n installed");
      if (
        a.afterRefresh.meta.enabled ||
        !/codicon-check\b|\bInstalled\b/.test(a.afterRefresh.meta.html)
      )
        faults.push("目标版本行未确认安装成功");
      if (a.finalBusy || !a.stopped) faults.push("安装结束后忙碌状态未清除");
      if (!a.busy) faults.push("#313 安装中仍显示可用安装按钮");
    }
    return faults;
  } catch (e) {
    if (e instanceof Blocked) throw e;
    throw new Blocked("界面、版本行或状态证据缺失或不一致");
  }
}

export function verifyOriginalObservations(
  id: OriginalID,
  a: any,
  text: (name: string) => string,
): void {
  originalFaults(id, a);
  const rows = (name: string) =>
    text(name)
      .split(/\r?\n/)
      .filter(Boolean)
      .map((s) => JSON.parse(s));
  const before = rows("before.jsonl"),
    target = originalTarget(id, before);
  const { name, category, version, bytes } = target;
  need(
    version === a.version && bytes === a.indexBytes,
    "真实索引与所选版本不符",
  );
  for (const step of ["before", "afterInstall", "afterRefreshCli"]) {
    const input = step === "before" ? before : rows(step + ".jsonl");
    need(
      same(a[step], originalState(input, target)),
      "CLI 原始状态不符 " + step,
    );
  }
  const calls = rows("calls.jsonl"),
    installs = calls.filter((row) => row.args.includes("install"));
  need(installs.length === 1, "需要唯一安装调用");
  const [call] = installs;
  need(
    same(call.args, [
      "--porcelain",
      "install",
      category + "/" + name + "(==" + version + ")",
    ]) &&
      /\/vscode-linux-x64-1\.134\.0\/code$/.test(call.parent) &&
      /^\/tmp\/p0-[\w-]+\/bin\/ruyi$/.test(call.binary) &&
      calls.some(
        (r) =>
          r.parent === call.parent &&
          r.binary === call.binary &&
          r.args[0] === "--porcelain" &&
          r.args[1] === "list" &&
          r.exit === 0,
      ) &&
      !calls.some((r) => r.outage),
    "真实插件调用来源、命令或包不符",
  );
  const started = a.actions.find((s: any) => s.op === "install").at;
  need(
    positive(call.started) &&
      started <= call.started &&
      call.started < a.transfer.at,
    "安装调用与取证窗口不符",
  );
  if (id === "I312") {
    need(
      call.event === "exec" &&
        Number.isSafeInteger(call.pid) &&
        call.pid > 0 &&
        Number.isSafeInteger(call.observer) &&
        call.observer > 0 &&
        call.observer !== call.pid &&
        /^\d+-\d+$/.test(call.marker) &&
        call.marker.startsWith(call.pid + "-") &&
        Number(call.marker.split("-")[1]) / 1e9 >= call.started - 1e-6 &&
        Number(call.marker.split("-")[1]) / 1e9 < a.transfer.at,
      "取消路径没有直接执行 CLI",
    );
  } else
    need(
      call.exit === 0 &&
        call.outage === false &&
        positive(call.elapsed) &&
        call.started + call.elapsed > a.activeTransfer.at &&
        call.started + call.elapsed < a.noticeAt + 0.001,
      "安装进程退出状态或时序不符",
    );
  const log = text("install.stderr")
    .split(/\r?\n/)
    .filter((s) => s.startsWith("{"))
    .map((s) => JSON.parse(s));
  const matching = log.filter(
    (e) => e.ty === "downloadrequest-v1" && e.req_id === a.transfer.req_id,
  );
  need(matching.length === 1, "缺少唯一下载请求");
  const [request] = matching;
  const meta = before
    .find((p) => p.category === category && p.name === name)
    .vers.find((v: any) => v.semver === version);
  const root = call.binary.slice(0, -"/bin/ruyi".length);
  need(
    meta.pm.distfiles.some(
      (f: any) =>
        f.size === bytes &&
        /^[\w.+-]+$/.test(f.name) &&
        request.dest_path === root + "/home/.cache/ruyi/distfiles/" + f.name &&
        new URL(request.url).pathname.endsWith("/" + f.name),
    ),
    "下载目标与索引文件不符",
  );
  const index = log.indexOf(request);
  const tail = log.slice(index + 1);
  const progress = tail.filter((e) => e.ty === "downloadprogress-v1");
  need(
    !log.slice(0, index).some((e) => e.req_id === request.req_id) &&
      !tail.some((e) => e.ty === "downloadrequest-v1") &&
      progress.every(
        (p, i) =>
          p.req_id === request.req_id &&
          p.error === null &&
          p.total_bytes === bytes &&
          Number.isSafeInteger(p.progress_bytes) &&
          p.progress_bytes >= 0 &&
          p.progress_bytes <= bytes &&
          Number.isSafeInteger(p.t) &&
          p.t >= call.started * 1e6 &&
          (!i ||
            (p.t >= progress[i - 1].t &&
              p.progress_bytes >= progress[i - 1].progress_bytes)),
      ),
    "传输进度中断、替换或倒退",
  );
  for (const s of [a.transfer, a.activeTransfer]) {
    const i = progress.findIndex((p) => same(p, s.records[1]));
    need(
      i > 0 &&
        same(
          progress
            .slice(0, i)
            .reverse()
            .find((p: any) => p.progress_bytes < s.bytes),
          s.records[0],
        ),
      "两条增长样本未出现在同一原始请求中",
    );
  }
  if (id === "I312")
    need(
      progress.every(
        (p) =>
          p.done === false &&
          p.progress_bytes < bytes &&
          p.t / 1e6 < a.noticeAt + 0.001,
      ),
      "无法确认取消时传输仍未完成",
    );
  else {
    const end = progress.at(-1);
    need(
      progress.slice(0, -1).every((p) => p.done === false) &&
        end.done === true &&
        end.progress_bytes === bytes &&
        end.t / 1e6 > a.activeTransfer.at &&
        end.t / 1e6 <= call.started + call.elapsed,
      "缺少同一下载请求的完整结束证据",
    );
  }
}
