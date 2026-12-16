import fs from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { canRetry, releaseChecks } from "./limits";
import { catalog } from "./catalog";

export function shouldMove(
  attempt: number,
  remaining: unknown,
  needed: number,
) {
  return (
    attempt === 1 &&
    typeof remaining === "number" &&
    Number.isSafeInteger(remaining) &&
    remaining >= 0 &&
    remaining < needed
  );
}

async function main() {
  const {
    CASE_ID: id,
    VERSION: version,
    RUYI,
    GITHUB_OUTPUT,
    GITHUB_STEP_SUMMARY,
  } = process.env;
  const attempt = Number(process.env.P1_ATTEMPT);
  assert.ok(
    id &&
      releaseChecks.includes(id) &&
      version &&
      RUYI &&
      GITHUB_OUTPUT &&
      GITHUB_STEP_SUMMARY &&
      [1, 2].includes(attempt),
  );
  const entry = catalog.find((c) => c.id === id)!;
  const mode = entry.kind,
    backend = mode === "channels" ? "real" : "fixture";
  const root = "reports";
  fs.mkdirSync(root, { recursive: true });
  assert.equal(fs.readdirSync(root).length, 0, "联网测试需独立目录");
  const needed = mode === "ui" ? 1 : 2;
  const quota = await fetch("https://api.github.com/rate_limit", {
    headers: { "User-Agent": "ruyisdk-vscode-tests" },
    signal: AbortSignal.timeout(10000),
  })
    .then(async (r) => {
      if (!r.ok) throw Error("HTTP " + r.status);
      const { remaining, reset, limit } = ((await r.json()) as any).resources
        .core;
      return { remaining, reset, limit };
    })
    .catch(() => ({ remaining: null, reset: null, limit: null }));
  const summary = (message: string) => {
    console.log(message);
    fs.appendFileSync(GITHUB_STEP_SUMMARY, message + "\n\n");
  };
  const record = { id, attempt, needed, ...quota };
  fs.writeFileSync(join(root, "quota.json"), JSON.stringify(record, null, 2));
  summary(
    id +
      " · 第 " +
      attempt +
      " 台 runner · GitHub 匿名 core 剩余 " +
      (quota.remaining ?? "未知") +
      "，预计至少需要 " +
      needed +
      " 次。",
  );
  const move = (message: string) => {
    summary(message + " 请查看独立 runner 的最终结果。");
    fs.appendFileSync(GITHUB_OUTPUT, "retry=true\n");
  };
  if (shouldMove(attempt, quota.remaining, needed))
    return move("额度不足，本机未执行。");
  // Quota data may be stale. On the final runner always exercise the plugin.
  const ref = /^[0-9a-f]{40}$/.test(version) ? "--commit" : "--version";
  const args = [
    join(__dirname, "cli.js"),
    mode,
    ref,
    version,
    "--backend",
    backend,
    "--case",
    id,
  ];
  if (backend === "real") args.push("--ruyi-version", RUYI);
  const status = spawnSync(process.execPath, args, { stdio: "inherit" }).status;
  const files = fs
    .readdirSync(root)
    .map((d) => join(root, d, "report.json"))
    .filter((f) => fs.existsSync(f));
  assert.equal(files.length, 1);
  const report = JSON.parse(fs.readFileSync(files[0], "utf8"));
  assert.ok(
    report.cases.length === 1 &&
      report.cases[0].id === id &&
      report.backend === backend &&
      report.mode === mode,
  );
  summary(id + " · " + report.cases[0].status);
  if (attempt === 1 && status === 2 && canRetry([report])) {
    fs.renameSync(files[0], join(files[0], "..", "attempt-1.json"));
    return move("插件日志证实 GitHub 限流，已保存首轮阻塞证据。");
  }
  assert.ok(
    status === 0 &&
      report.cases[0].status === "passed" &&
      !report.failureKind &&
      !report.cleanupError,
    "联网检查未通过，见 report.json",
  );
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
