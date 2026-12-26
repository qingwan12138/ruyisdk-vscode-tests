import fs from "node:fs";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { need } from "../reach/judge";
import { bounded, cacheSample, checkGroup, type Target } from "./storage-judge";
import { Blocked } from "../results";
import type { Tools } from "../target";

export function runner(
  log: string,
  overrides: NodeJS.ProcessEnv = {},
): Tools["run"] {
  return (file, args, cwd, check = true) => {
    need(
      cwd &&
        /^(?:\/tmp\/p3-storage-[A-Za-z0-9]{6})(?:\/X002-[1-4])?$/.test(cwd),
      "需指定独立工作目录",
    );
    const start = Date.now();
    const r = spawnSync(file, args, {
      cwd,
      env: { ...process.env, ...overrides },
      encoding: "utf8",
      timeout: 375000,
      maxBuffer: 16 * 1024 * 1024,
    });
    fs.appendFileSync(
      log,
      JSON.stringify({
        file,
        args,
        cwd,
        pid: r.pid,
        start,
        end: Date.now(),
        exit: r.status,
        signal: r.signal,
        stdout: r.stdout,
        stderr: r.stderr,
        error: r.error?.message,
      }) + "\n",
    );
    if (r.error) throw r.error;
    if (r.status === null || (check && r.status !== 0))
      throw new Blocked(
        "真实进程未正常完成 " + file + " " + args[0] + "，详见原始日志",
      );
    return r;
  };
}

export function owned(root: string, file: string) {
  bounded(root, file);
  const stat = fs.lstatSync(file);
  need(
    stat.isFile() &&
      stat.uid === process.getuid?.() &&
      stat.nlink === 1 &&
      fs.realpathSync(file) === file,
    "只操作本任务的非链接独立文件 " + file,
  );
  return stat;
}

// The only forced signal in this test is to the isolated child session
// created here. Wait for stream closure and the real exit before any retry.
export async function interrupt(
  root: string,
  binary: string,
  t: Target,
  archive: string,
  log: string,
) {
  const args = ["--porcelain", "install", t.spec];
  const start = Date.now();
  const child = spawn(binary, args, {
    cwd: root,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const pid = child.pid;
  let stdout = "",
    stderr = "",
    pending = "",
    request = "",
    reason = "";
  let sample:
    | { at: number; bytes: number; disk: number; request: string; proc: string }
    | undefined;
  let signalled = false;
  const stop = (why: string) => {
    if (signalled || child.exitCode !== null || child.signalCode !== null)
      return;
    need(pid, "没有本次 Ruyi 进程");
    const proc = fs.readFileSync("/proc/" + pid + "/stat", "utf8");
    checkGroup(
      pid,
      process.pid,
      proc,
      fs.readlinkSync("/proc/" + pid + "/exe"),
      binary,
    );
    process.kill(-pid, "SIGKILL");
    signalled = true;
    reason = why;
    return proc.split(" ").slice(0, 6).join(" ");
  };
  const failSafe = (error: unknown) => {
    reason = String(error);
    // ChildProcess.kill targets only our unreaped child by its own handle.
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGTERM");
  };
  const timer = setTimeout(() => {
    try {
      stop("等待下载窗口超时");
    } catch (e) {
      failSafe(e);
    }
  }, 205000);
  const closed = new Promise<{
    exit: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (exit, signal) => resolve({ exit, signal }));
  });
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
    if (signalled || reason) return;
    try {
      const lines = (pending + chunk).split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("{")) continue;
        const r = JSON.parse(line);
        if (r.ty === "downloadrequest-v1")
          request = r.dest_path === archive ? r.req_id : "";
        if (
          !request ||
          r.ty !== "downloadprogress-v1" ||
          !fs.existsSync(archive)
        )
          continue;
        const disk = owned(root, archive).size;
        if (!cacheSample(r, request, t, disk)) continue;
        const at = Date.now(),
          proc = stop("下载中对本次独立子进程组发送 SIGKILL");
        if (proc) sample = { at, bytes: r.progress_bytes, disk, request, proc };
        break;
      }
    } catch (e) {
      failSafe(e);
    }
  });
  try {
    const result = await closed;
    const observed = {
      binary,
      pid,
      args,
      start,
      end: Date.now(),
      sample,
      reason,
      ...result,
    };
    fs.appendFileSync(
      log,
      JSON.stringify({ ...observed, stdout, stderr }) + "\n",
    );
    return observed;
  } finally {
    clearTimeout(timer);
  }
}
