import { isDeepStrictEqual } from "node:util";
import { Blocked } from "../results";
import { need, selectedPackage } from "./judge";

type Mark = {
  event: string;
  pid: number;
  at: number;
  parent: string;
  binary: string;
  args: string[];
  n?: number;
  child?: number;
  code?: number;
};

// Never start a refresh while a requested installation may still be writing.
export function installsExited(trace: Mark[]) {
  const requests = trace.filter((e) => e.event === "requested");
  const exits = trace.filter((e) => e.event === "exit");
  const pids = new Set(requests.map((e) => e.pid));
  return (
    requests.length > 0 &&
    requests.every((e) => Number.isInteger(e.pid) && e.pid > 0) &&
    pids.size === requests.length &&
    trace.every((e) => pids.has(e.pid)) &&
    exits.length === requests.length &&
    requests.every((r) =>
      exits.some(
        (e) => e.pid === r.pid && e.at > r.at && Number.isInteger(e.code),
      ),
    )
  );
}

// These are observations, not root causes. In particular "all source URLs
// have failed" can follow a local checksum error with a completed transfer.
function signals(log: string) {
  if (!log.trim()) return ["missing-stderr"];
  const result: string[] = [];
  if (
    /Could not resolve host|Temporary failure in name resolution|Network is unreachable|Connection (?:timed out|refused|reset)|curl: \((?:6|7|28)\)/i.test(
      log,
    )
  )
    result.push("network");
  if (/No space left on device|Disk quota exceeded/i.test(log))
    result.push("disk-full");
  if (/Permission denied|Read-only file system/i.test(log))
    result.push("permission");
  if (/wrong sha256 checksum/i.test(log)) result.push("checksum");
  if (/FileNotFoundError: .*\/\.cache\/ruyi\/distfiles\//.test(log))
    result.push("missing-cache");
  if (/OSError: \[Errno 39\] Directory not empty:/.test(log))
    result.push("directory-not-empty");
  return result;
}

export function installRecords(
  a: Record<string, any>,
  trace: Mark[],
  old: boolean,
  stderr: (n: number) => string,
) {
  const { gate, released, unpaused, version } = a;
  const { name, category } = selectedPackage(!!a.package?.shared, !!unpaused);
  const args = [
    ...(old ? [] : ["--porcelain"]),
    "install",
    category + "/" + name + "(==" + version + ")",
  ];
  const requests = trace.filter((e) => e.event === "requested");
  const starts = trace.filter((e) =>
    ["active", "held", "concurrent-exec"].includes(e.event),
  );
  const exits = trace.filter((e) => e.event === "exit");
  const complete = installsExited(trace);
  // Preserve legacy fields in trace order. Associate each stderr and exit
  // with the correct request by PID even when the second child exits first.
  const attempts = requests.map((r, i) => ({
    n: r.n,
    pid: r.pid,
    child: starts.find((s) => s.pid === r.pid)?.child,
    code: exits.find((e) => e.pid === r.pid)?.code,
    signals: signals(stderr(i + 1)),
  }));
  const confirmations = (a.notices ?? []).filter(
    (s: string) => s === "Install " + name + " " + version + "?",
  );
  const until = unpaused ? a.aliveAt : (a.firstProcess?.at ?? released?.at);
  const p = a.firstProcess;
  const valid =
    complete &&
    requests.length <= 2 &&
    requests.length === starts.length &&
    typeof a.repeatAvailable === "boolean" &&
    a.during?.enabled === a.repeatAvailable &&
    confirmations.length === (a.repeatAvailable ? 2 : 1) &&
    gate?.parent?.endsWith("/code") &&
    gate.program === gate.binary &&
    isDeepStrictEqual(starts[0], gate) &&
    gate.event === (unpaused ? "active" : "held") &&
    gate.state === (unpaused ? "running" : "stopped") &&
    released?.pid === gate.pid &&
    trace.some((e) => isDeepStrictEqual(e, released)) &&
    released.event === (unpaused ? "exit" : "released") &&
    gate.at < until &&
    (!p ||
      (p.at === until &&
        p.parent === gate.pid &&
        p.child === gate.child &&
        p.program === gate.binary &&
        (unpaused ? /^[RSD]$/.test(p.state) : p.state === "T"))) &&
    (unpaused
      ? a.firstAlive === true && until < released.at
      : a.firstStillHeld === true && until <= released.at) &&
    !trace.some((e) => e.event === "expired") &&
    new Set(starts.flatMap((s) => [s.pid, s.child])).size ===
      starts.length * 2 &&
    requests.every((r, i) => {
      const start = starts[i];
      const exit = exits.find((e) => e.pid === r.pid)!;
      return (
        r.n === i + 1 &&
        start.n === r.n &&
        Number.isInteger(start.child) &&
        start.child! > 0 &&
        r.at < start.at &&
        start.at < exit.at &&
        start.at < until &&
        (i === 0
          ? released.at <= exit.at
          : start.event === "concurrent-exec" &&
            a.repeatAvailable === true &&
            gate.at < a.secondConfirmAt &&
            a.secondConfirmAt < r.at) &&
        [r, start, exit].every(
          (e) =>
            e.pid === r.pid &&
            e.parent === gate.parent &&
            e.binary === gate.binary &&
            isDeepStrictEqual(e.args, args),
        )
      );
    });
  return {
    starts: requests.length,
    concurrentAt: trace
      .filter((e) => e.event === "concurrent-exec")
      .map((e) => e.at),
    exitCodes: exits.map((e) => e.code),
    attempts: requests.map((e) => e.args),
    installEvidence: {
      attempts,
      overlap: !valid
        ? "unknown"
        : requests.length === 2
          ? "confirmed"
          : "single",
      outcome: !complete
        ? "unknown"
        : exits.every((e) => e.code === 0)
          ? "success"
          : exits.every((e) => e.code !== 0)
            ? "all-failed"
            : "mixed",
      errors: [] as { stage: string; message: string }[],
    },
  };
}

// Only gate evidence completeness. The frozen judge evaluates every business
// assertion, including duplicate starts and unsuccessful installation.
export function requireInstallEvidence(a: Record<string, any>) {
  const { overlap, outcome, attempts, errors } =
    a.installEvidence as ReturnType<typeof installRecords>["installEvidence"];
  need(
    a.firstProcess &&
      ["single", "confirmed"].includes(overlap) &&
      ["success", "mixed", "all-failed"].includes(outcome),
    "安装进程、确认操作、重叠窗口或退出证据不足",
  );
  need(!errors.length, "终态取证异常，需复核原始错误");
  need(
    !attempts.some((t) => t.signals.includes("missing-stderr")),
    "缺少安装进程原始 stderr",
  );
  need(
    typeof a.afterInstall?.installed === "boolean" &&
      typeof a.afterInstall.downloaded === "boolean" &&
      typeof a.afterRefreshCli?.downloaded === "boolean" &&
      typeof a.afterRefresh?.installed === "boolean" &&
      a.afterInstall.installed === a.afterRefreshCli?.installed,
    "刷新前后 CLI 安装状态缺失或不一致",
  );
  if (overlap === "single" && outcome === "all-failed") {
    const environment = attempts[0].signals.some((s) =>
      ["network", "disk-full", "permission"].includes(s),
    );
    throw new Blocked(
      environment
        ? "单进程安装失败，存在网络或环境异常线索，需复核 stderr"
        : "单进程安装失败，原因未明，需复核 stderr",
    );
  }
}
