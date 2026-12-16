import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import fs from "node:fs";
import { join } from "node:path";

export function progress(line: string, curl: boolean) {
  if (curl) {
    const m = line.trim().match(/^(\d{1,3})\s+\S+\s+\d+\s+\S+\s+/);
    if (m && Number(m[1]) <= 100) return m[1] + "% (curl)";
  }
  if (!line.startsWith("{")) return;
  try {
    const p = JSON.parse(line);
    if (
      p.ty !== "downloadprogress-v1" ||
      !Number.isSafeInteger(p.progress_bytes) ||
      p.progress_bytes < 0
    )
      return;
    const n = p.progress_bytes,
      total = p.total_bytes;
    return Number.isSafeInteger(total) && total > 0 && total >= n
      ? Math.floor((n * 100) / total) + "% " + n + "/" + total + " B"
      : n + " B";
  } catch {
    return;
  }
}
export function notify(message: string) {
  process.send?.(message);
  console.log(message);
}
export async function install(
  binary: string,
  workspace: string,
  pkg: string,
  curl = false,
) {
  const fetcher = curl ? "curl" : "requests";
  notify("install " + pkg + " (" + fetcher + ")");
  const child = spawn(binary, ["--porcelain", "install", pkg], {
    cwd: workspace,
    env: { ...process.env, RUYI_OVERRIDE_FETCHER: fetcher },
    timeout: curl ? 300000 : 900000,
    killSignal: "SIGKILL",
    stdio: ["ignore", "pipe", "pipe"],
  });
  let previous: { n: number; t: number } | undefined;
  let stderr = "",
    last = 0;
  child.stdout.pipe(process.stdout, { end: false });
  child.stderr.pipe(process.stderr, { end: false });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    if (curl) stderr += chunk;
    else stderr = (stderr + chunk).slice(-4096);
  });
  for (const input of [child.stdout, child.stderr]) {
    const lines = createInterface({ input });
    lines.on("line", (line) => {
      const value = progress(line, curl);
      if (value && (Date.now() - last >= 10000 || value.startsWith("100%"))) {
        last = Date.now();
        let speed = "";
        if (!curl) {
          const { progress_bytes: n, t } = JSON.parse(line);
          if (Number.isSafeInteger(t)) {
            if (previous && t > previous.t && n >= previous.n)
              speed =
                " " +
                (((n - previous.n) * 1e6) / (t - previous.t) / 1048576).toFixed(
                  2,
                ) +
                " MiB/s (区间均速)";
            previous = { n, t };
          }
        }
        process.send?.("install " + pkg + " " + value + speed);
      }
    });
  }
  const status = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code, signal) =>
      code === null
        ? reject(new Error("install interrupted " + signal))
        : resolve(code),
    );
  });
  return { status, stderr };
}

export async function runSuite(out: string) {
  const log = fs.openSync(join(out, "raw.log"), "a");
  const start = Date.now();
  let current = "Mocha",
    step = "启动",
    since = start;
  const show = () => {
    const msg =
      Math.floor((Date.now() - start) / 1000) +
      "s " +
      current +
      " " +
      step +
      " (用例耗时 " +
      Math.floor((Date.now() - since) / 1000) +
      "s)";
    console.log(msg);
    fs.appendFileSync(join(out, "progress.log"), msg + "\n");
  };
  const timer = setInterval(show, 30000);
  try {
    const child = spawn(
      process.execPath,
      ["node_modules/mocha/bin/mocha.js", "--fail-zero", "dist/cli.test.js"],
      { stdio: ["ignore", log, log, "ipc"], detached: true },
    );
    const kill = setTimeout(() => {
      if (child.pid) process.kill(-child.pid, "SIGKILL");
    }, 1350000);
    try {
      child.on("message", (message: string) => {
        if (message.startsWith("[")) {
          current = message;
          step = "开始";
          since = Date.now();
        } else step = message;
        show();
      });
      return await new Promise<number>((resolve, reject) => {
        child.on("error", reject);
        child.on("close", (code, signal) =>
          code === null
            ? reject(new Error("CLI suite interrupted " + signal))
            : resolve(code),
        );
      });
    } finally {
      clearTimeout(kill);
    }
  } finally {
    clearInterval(timer);
    fs.closeSync(log);
  }
}
