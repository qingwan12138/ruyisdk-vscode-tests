import { isDeepStrictEqual } from "node:util";
import { Blocked } from "../results";
import type { subject } from "./contract";

// Only executed children are counted. Delayed launches can die before Python starts.
export function executions(log: string, exe: string, version: string) {
  const out: number[] = [];
  for (const line of log.split("\n")) {
    const m = /^\s*(?:\d+\s+)?(\d+\.\d+)\s+execve\("([^"]+)", \[(.*?)\], /.exec(
      line,
    );
    if (
      !m ||
      m[2] !== exe ||
      !m[3].includes('"install"') ||
      !m[3].includes("wlink(==" + version + ')"')
    )
      continue;
    if (!/=\s*0\s*$/.test(line))
      throw new Blocked("install 系统调用未返回明确成功，需核查原始跟踪");
    out.push(Number(m[1]));
  }
  return out;
}
export function need(value: unknown, message: string): asserts value {
  if (!value) throw new Blocked(message);
}
export function judge(id: subject, a: Record<string, any>) {
  need(a.gate?.at < a.released?.at, "未取得有效的时序控制记录");
  const faults: string[] = [];
  if (id === "S035") {
    need(
      a.gate.at < a.cancelAt && a.cancelAt < a.released.at,
      "未在版本探测期间确认取消",
    );
    need(
      a.retryLaunch === 1 &&
        Number.isInteger(a.lateLaunch) &&
        a.lateLaunch >= 0,
      "缺少对照安装系统调用，不能证明未启动",
    );
    need(
      a.before?.installed === false &&
        a.before?.downloaded === false &&
        a.afterCancel,
      "初始安装或缓存状态不明",
    );
    if (a.lateLaunch !== 0) faults.push("取消后仍启动安装命令");
    if (!isDeepStrictEqual(a.before, a.afterCancel))
      faults.push("用户取消后出现缓存或安装状态变化");
    if (a.stopped !== true) faults.push("取消后进度未关闭");
    if (a.retry !== true) faults.push("同一版本没有成功重试");
  } else if (id === "S038") {
    need(
      Number.isInteger(a.starts) &&
        a.starts >= 1 &&
        Array.isArray(a.concurrentAt),
      "缺少安装生命周期",
    );
    if (a.unpaused)
      need(
        a.released.event === "exit" &&
          a.firstAlive === true &&
          a.gate.at < a.aliveAt &&
          a.aliveAt < a.released.at &&
          a.concurrentAt.length === a.starts - 1 &&
          a.concurrentAt.every((t: number) => a.gate.at < t && t < a.aliveAt),
        "自然运行缺少进程存活及退出证据",
      );
    if (a.busy !== true) faults.push("版本行没有安装中状态");
    if (a.starts > 1) faults.push("同版本重复进入真实安装进程");
    if (a.finish !== true) faults.push("CLI 与可见安装状态未同时确认");
    if (a.finalBusy !== false) faults.push("安装结束后状态未清除");
  } else {
    need(
      a.initial?.old === true &&
        a.initial.new === false &&
        a.initial.offer === true,
      "缺少正常旧版本更新建议基线",
    );
    need(
      a.gate.at < a.secondAt && a.secondAt < a.released.at,
      "无法证明后发检查先完成",
    );
    need(
      a.newer?.new === true &&
        a.newer.old === true &&
        a.late?.old === true &&
        a.late.new === false &&
        a.final?.new === true,
      "两次安装扫描来源或恢复检查不明",
    );
    for (const name of ["newer", "late", "final"])
      need(typeof a[name].offer === "boolean", "缺少可见版本建议");
    if (a.newer.offer) faults.push("新检查已检测到目标版本仍建议更新");
    if (a.late.offer) faults.push("迟到的普通检查再次显示已满足的更新建议");
    if (a.final.offer) faults.push("再次扫描后仍保留过期建议");
  }
  return faults;
}

import semver from "semver";
export const selectedPackage = (shared: boolean, live = false) =>
  live
    ? { name: "qemu-system-riscv-upstream", category: "emulator" }
    : shared
      ? { name: "qemu-user-riscv-upstream", category: "emulator" }
      : { name: "wlink", category: "board-util" };
export function selectVersion(
  rows: any[],
  before: string[],
  shared = false,
  live = false,
): string {
  const { name, category } = selectedPackage(shared, live);
  const candidates = rows
    .filter((p) => p.name === name && p.category === category)
    .flatMap((p) => p.vers)
    .filter((v) => v.remarks?.includes("latest"));
  need(candidates.length === 1, "真实索引没有唯一的 " + name + " 最新版本");
  const v = candidates[0];
  need(
    typeof v.semver === "string" &&
      semver.valid(v.semver) &&
      before.includes(v.semver) &&
      v.download_size_host_bytes > 0 &&
      !v.remarks.includes("no-binary-for-current-host") &&
      v.is_installed === false &&
      v.is_downloaded === false,
    "真实最新版本与预检、平台或安装前提不符",
  );
  return v.semver;
}

export function readChoices(text: string, labels: string[]) {
  const offers = labels.filter((s) => s.startsWith("Update Ruyi to "));
  if (
    !labels.length ||
    text.includes("Update Ruyi to ") !== !!offers.length ||
    offers.length > 1 ||
    !labels.every((l) => text.includes(l))
  ) {
    throw Error("安装选择器标题不完整或与可见文本冲突");
  }
  need(
    offers.every((s) => s === "Update Ruyi to 0.55.0"),
    "最新稳定版不再是该实验的目标",
  );
  const old = labels.includes("ruyi (0.54.0)"),
    current = labels.includes("ruyi (0.55.0)");
  if (!old || (text.includes("ruyi (0.55.0)") && !current))
    throw Error("缺少可见的安装项标题");
  return { text, labels, old, new: current, offer: offers.length === 1 };
}
