import assert from "node:assert/strict";
import { need } from "../reach/judge";

type Point = { at: number; bytes: number };
type Input = {
  start: number;
  at: number;
  total: number;
  samples: { at: number; sent: number }[];
  client: Point[];
  observations: { at: number; shown: boolean }[];
};
// Both clocks are the runner's wall clock. A long idle pause or a late
// notification cannot stand in for an actual transfer across 300 seconds.
export function boundary({
  start,
  at,
  total,
  samples,
  client,
  observations,
}: Input) {
  need(
    [start, at, total].every((v) => Number.isSafeInteger(v) && v > 0) &&
      at - start >= 309000,
    "未实测跨越五分钟后的下载",
  );
  function rises(series: Point[], maxGap: number) {
    return (
      series.length >= 15 &&
      series[0].at >= start - 300 &&
      series[0].at - start < maxGap &&
      at - series.at(-1)!.at < maxGap &&
      series.at(-1)!.at >= start + 300000 &&
      series.every(
        ({ at: t, bytes: b }, i) =>
          Number.isSafeInteger(t) &&
          t <= at + 500 &&
          Number.isSafeInteger(b) &&
          b >= 0 &&
          b < total &&
          (i === 0 ||
            (t > series[i - 1].at &&
              t - series[i - 1].at <= maxGap &&
              b > series[i - 1].bytes)),
      )
    );
  }
  need(
    rises(
      samples.map((p) => ({ at: p.at, bytes: p.sent })),
      5500,
    ) && rises(client, 18000),
    "五分钟前后服务端和 CLI 进度不是同一持续增长的传输",
  );
  for (const [from, to] of [
    [-5500, 0],
    [0, 5500],
    [8500, 21000],
  ]) {
    const segment = observations.filter(
      (p) => p.at >= start + 300000 + from && p.at < start + 300000 + to,
    );
    need(segment.length > 0, "缺少五分钟边界附近的用户界面样本");
    assert.ok(
      segment.every((p) => p.shown),
      "实际数据增长期间缺少对应包名的可见进度通知",
    );
  }
}
export type Outcome = {
  mode: "finish" | "cancel";
  terminal: "success" | "failed" | "cancelled" | "none";
  cancelReady: boolean;
  exit: number | null;
  complete: boolean;
  installed: boolean;
  executable: boolean;
  mirrorComplete: boolean;
  processGone: boolean;
  cliBytes: number;
  total: number;
  distMatch: boolean;
  refreshed: boolean;
  busy: boolean;
  successCount: number;
  nonzeroProof: boolean;
  clicked?: boolean;
  interrupted?: boolean;
  stopped?: boolean;
};
export function summary(v: Outcome) {
  const errors: string[] = [];
  if (!v.processGone || !v.refreshed || v.busy)
    errors.push("终态进程或刷新后的包树不一致");
  if (!v.cancelReady) errors.push("越过五分钟后取消按钮不可用");
  if (v.mode === "finish") {
    if (
      v.exit !== 0 ||
      !v.complete ||
      !v.mirrorComplete ||
      v.cliBytes !== v.total ||
      !v.distMatch
    )
      errors.push("传输完成、正常退出或归档一致性证据不足");
    if (
      !v.installed ||
      !v.executable ||
      v.terminal !== "success" ||
      v.successCount !== 1
    )
      errors.push("正常完成后的通知、安装清单或落盘不符");
  } else {
    if (
      !v.clicked ||
      !v.nonzeroProof ||
      !v.interrupted ||
      !v.stopped ||
      v.complete ||
      v.mirrorComplete ||
      v.cliBytes <= 0 ||
      v.cliBytes >= v.total ||
      v.distMatch ||
      v.exit === 0
    )
      errors.push("用户触发取消后未证实本次传输停止");
    if (
      v.installed ||
      v.executable ||
      v.successCount ||
      v.terminal !== "cancelled"
    )
      errors.push("取消后的界面终态或安装清单不符");
  }
  return errors;
}
