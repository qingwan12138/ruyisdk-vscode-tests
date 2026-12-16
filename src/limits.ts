import fs from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

export const releaseChecks = [
  "SDK-11",
  "SDK-06",
  "SDK-16",
  "SDK-BOUNDARY",
  "SDK-CHANNELS",
];
export function limited(
  id: string,
  status: string,
  reason: string,
  log: string,
) {
  if (id === "SDK-11")
    return (
      status === "blocked" &&
      /Failed to fetch GitHub releases: .*rate limit exceeded/i.test(reason)
    );
  return (
    releaseChecks.includes(id) &&
    status === "blocked" &&
    /未定位到通知 .*?(new version of Ruyi|below the minimum supported version)|插件无法获取 GitHub Releases/i.test(
      reason,
    ) &&
    /Failed to fetch GitHub releases: .*rate limit exceeded/i.test(log)
  );
}

export function canRetry(reports: any[]) {
  let hit = false;
  for (const r of reports) {
    if (
      r.cleanupError ||
      !r.cases?.length ||
      r.runnerExit !== r.cases.filter((c: any) => c.status === "blocked").length
    )
      return false;
    if (r.exitCode !== 0 && r.failureKind !== "blocked") return false;
    for (const c of r.cases) {
      if (c.status === "passed") continue;
      if (!limited(c.id, c.status, c.error ?? "", c.actual?.upstream ?? ""))
        return false;
      hit = true;
    }
  }
  return hit;
}

// Invoked once per isolated setup case or UI group, outside its temporary HOME.
export async function runWithRetry(
  entry: string,
  args: string[],
  root = "reports",
  delayMs = 60000,
) {
  fs.mkdirSync(root, { recursive: true });
  const existing = new Set(fs.readdirSync(root));
  const run = (attempt: number) =>
    spawnSync(process.execPath, [entry, ...args], {
      stdio: "inherit",
      env: {
        ...process.env,
        P1_RELEASE_RETRY: "0",
        P1_ATTEMPT: String(attempt),
      },
    }).status ?? 2;
  const status = run(1);
  if (status !== 2) return status;
  const dirs = fs
    .readdirSync(root)
    .filter((d) => !existing.has(d) && d.startsWith("p1-"));
  const paths = dirs.map((d) => join(root, d, "report.json"));
  if (
    !paths.every((f) => fs.existsSync(f)) ||
    !canRetry(paths.map((f) => JSON.parse(fs.readFileSync(f, "utf8"))))
  )
    return status;
  if (process.env.P1_RELEASE_RETRY === "1")
    console.warn(
      "::warning::GitHub Releases 限流，保留首轮报告，" +
        delayMs / 1000 +
        " 秒后仅重跑一次 " +
        args[0],
    );
  await sleep(delayMs);
  for (const d of dirs)
    fs.renameSync(
      join(root, d, "report.json"),
      join(root, d, "attempt-1.json"),
    );
  return run(2);
}
