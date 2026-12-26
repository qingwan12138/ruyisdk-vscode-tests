import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { need } from "../reach/judge";
import { hash } from "../target";
import { Blocked } from "../results";
import {
  bounded,
  pinned,
  quotaTrace,
  recovered,
  type Target,
} from "./storage-judge";
import { interrupt, owned, runner } from "./storage-process";

export const layers = {
  "X002-1":
    "真实安装进程调用的系统 tar 受 RLIMIT_FSIZE 限制，检查内核 EFBIG 及解除限额后的安装。不等同物理磁盘 ENOSPC。",
  "X002-2":
    "在隔离索引副本截断单个真实 TOML 清单。记录读取失败，恢复原始字节后重查同版本。",
  "X002-3":
    "截断已核对 SHA-256 的下载缓存副本。检查列表识别、CLI 重新获取、校验及实际安装。",
  "X002-4":
    "仅对本次新会话在真实下载期间强制退出。检查独立新进程重试、安装清单及落盘文件。",
};
export type ID = keyof typeof layers;
const rows = (s: string) =>
  s
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const args = (name: Target["name"]) => [
  "--porcelain",
  "list",
  "--name-contains",
  name,
];
const dist = (root: string, t: Target) =>
  bounded(root, join(root, "home/.cache/ruyi/distfiles", t.file));
const snapshot = (root: string, file: string) => ({
  size: owned(root, file).size,
  sha: hash(file),
});
const warm = (t: Target) => ["--porcelain", "install", "--fetch-only", t.spec];
const install = (t: Target) => ["--porcelain", "install", t.spec];

export function seed(
  root: string,
  binary: string,
  log: string,
  overrides?: Record<"XDG_DATA_HOME" | "XDG_STATE_HOME", string>,
) {
  const run = runner(log, overrides);
  const t = pinned(rows(run(binary, args("wlink"), root).stdout), "wlink");
  run(binary, warm(t), root);
  const file = dist(root, t);
  const archive = snapshot(root, file);
  need(archive.sha === t.sha && archive.size === t.bytes, "初始缓存校验失败");
  return { file, archive };
}

export async function exercise(
  id: ID,
  root: string,
  binary: string,
  folder: string,
  a: any,
  seedFile?: string,
) {
  const log = join(folder, id + ".jsonl"),
    run = runner(log);
  const name = id === "X002-4" ? "qemu-user-riscv-upstream" : "wlink";
  const list = args(name);
  const before = rows(run(binary, list, root).stdout);
  const t = pinned(before, name);
  a.target = t;
  const archive = dist(root, t);
  const installHome = join(root, "home/.local/share/ruyi/binaries/x86_64");
  const pkg = join(installHome, t.name + "-" + t.version);
  const exe = join(pkg, "bin", t.tool);
  const state = (output = rows(run(binary, list, root).stdout)) => {
    const target = pinned(output, name);
    need(
      t.spec === target.spec && t.sha === target.sha,
      "受测版本或元数据发生变化",
    );
    const versions = output.find(
      (r) => r.category === t.category && r.name === t.name,
    ).vers;
    const v = versions.find((x: any) => x.semver === t.version);
    need(
      typeof v?.is_downloaded === "boolean" &&
        typeof v.is_installed === "boolean",
      "缺少真实下载或安装标志",
    );
    // Ruyi 0.55 _is_pkg_fully_downloaded checks all architectures, whereas
    // install --fetch-only fetches this host's payload. Verify both levels.
    const files = v.pm.distfiles.map((f: { name: string; size: number }) => {
      need(
        /^[\w.+-]+$/.test(f.name) && ![".", ".."].includes(f.name),
        "非规范归档名",
      );
      const file = bounded(
        root,
        join(root, "home/.cache/ruyi/distfiles", f.name),
      );
      return {
        name: f.name,
        expected: f.size,
        actual: fs.existsSync(file) ? owned(root, file).size : null,
      };
    });
    return {
      downloaded: v.is_downloaded,
      files,
      allPresent: files.every(
        (f: { expected: number; actual: number | null }) =>
          f.actual === f.expected,
      ),
      hostPresent: files.some(
        (f: { name: string; actual: number | null }) =>
          f.name === t.file && f.actual === t.bytes,
      ),
      installed: versions
        .filter((x: any) => x.is_installed)
        .map((x: any) => x.semver),
      executable: fs.existsSync(exe),
      partial: fs.existsSync(installHome)
        ? fs.readdirSync(installHome).filter((x) => x.startsWith(".ruyi-tmp"))
        : [],
    };
  };
  a.before = state(before);
  need(
    !a.before.executable &&
      !a.before.downloaded &&
      !a.before.installed.length &&
      !fs.lstatSync(archive, { throwIfNoEntry: false }),
    "必须独立冷启动",
  );
  if (id === "X002-2") {
    const file = bounded(
      root,
      join(
        root,
        "home/.cache/ruyi/repos/ruyisdk/packages/board-util/wlink",
        t.version + ".toml",
      ),
    );
    a.pristine = snapshot(root, file);
    const original = fs.readFileSync(file);
    const start = original.indexOf(34);
    need(start > 0 && start < 100, "无法确认待截断的 TOML 清单首个字符串");
    const restore = bounded(root, file + ".restore");
    fs.writeFileSync(restore, original, { flag: "wx" });
    try {
      fs.truncateSync(file, start + 1);
      a.truncated = snapshot(root, file);
      const fault = run(binary, list, root, false);
      a.attempt = {
        exit: fault.status,
        pid: fault.pid,
        diagnostic:
          /TomlDecodeError|unterminated string|invalid (?:toml|value)|unexpected end of (?:file|document)/i.test(
            fault.stderr + fault.stdout,
          ),
      };
    } finally {
      owned(root, file);
      owned(root, restore);
      fs.renameSync(restore, file);
    }
    a.restored = snapshot(root, file);
    const reply = run(binary, list, root, false);
    a.retry = { exit: reply.status, pid: reply.pid };
    a.after = reply.status === 0 ? state(rows(reply.stdout)) : null;
    assert.ok(
      a.truncated.size < a.pristine.size && a.truncated.sha !== a.pristine.sha,
    );
    assert.ok(
      a.attempt.exit !== 0 && a.attempt.diagnostic,
      "读取截断索引没有明确报告 TOML 错误",
    );
    assert.deepEqual(a.restored, a.pristine);
    assert.deepEqual(a.after, a.before, "恢复索引后 CLI 结果与初始清单不一致");
    return;
  }

  if (id === "X002-4") {
    a.attempt = await interrupt(root, binary, t, archive, log);
    need(
      a.attempt.sample &&
        a.attempt.signal === "SIGKILL" &&
        a.attempt.exit === null,
      "未在可核实的下载窗口中断真实进程",
    );
    a.truncated = snapshot(root, archive);
    need(
      a.truncated.size > 0 && a.truncated.size < t.bytes,
      "未保留真实中断产生的部分缓存",
    );
  } else {
    need(seedFile, "无法准备校验过的原始归档副本，见 seed.jsonl");
    const cache = join(root, "home/.cache/ruyi/distfiles");
    fs.mkdirSync(cache, { recursive: true });
    need(fs.realpathSync(cache) === cache, "缓存目录必须是独立真实路径");
    fs.copyFileSync(seedFile, archive, fs.constants.COPYFILE_EXCL);
    a.pristine = snapshot(root, archive);
    need(
      a.pristine.sha === t.sha && a.pristine.size === t.bytes,
      "副本与真实索引不符",
    );
    if (id === "X002-3") {
      fs.truncateSync(archive, Math.floor(t.bytes / 2));
      a.truncated = snapshot(root, archive);
      a.attempt = {
        cause: "外部截断已下载的归档文件",
        original: t.bytes,
        remaining: a.truncated.size,
      };
    } else {
      for (const file of ["tar", "strace", "prlimit"])
        need(fs.existsSync("/usr/bin/" + file), "缺少 " + file);
      const tools = join(root, "limited");
      fs.mkdirSync(tools);
      const trace = join(folder, id + "-limit.log");
      // PATH applies only to this child. The original system tar receives all
      // Ruyi arguments and data unchanged; the kernel enforces a per-file limit.
      const script = [
        "#!/bin/sh",
        "set -eu",
        'if [ "$1" = "-x" ]; then',
        '  exec /usr/bin/strace -f -qq -ttt -s 0 -yy -e trace=execve,prlimit64,write,writev,pwrite64,ftruncate -o "$STORAGE_TRACE" -- /usr/bin/prlimit --fsize=65536:65536 -- /usr/bin/tar "$@"',
        "fi",
        'exec /usr/bin/tar "$@"',
        "",
      ].join("\n");
      fs.writeFileSync(join(tools, "tar"), script, { mode: 0o700, flag: "wx" });
      const limited = runner(log, {
        PATH: tools + ":/usr/bin:/bin",
        STORAGE_TRACE: trace,
      });
      const response = limited(binary, install(t), root, false);
      a.attempt = {
        exit: response.status,
        pid: response.pid,
        trace: id + "-limit.log",
        script,
      };
    }
  }
  a.interrupted = state();
  if (id !== "X002-1") {
    const recovery = run(binary, warm(t), root, false);
    a.fetch = {
      pid: recovery.pid,
      exit: recovery.status,
      download: recovery.stderr.includes("downloadrequest-v1"),
    };
    if (recovery.status !== 0) {
      if (
        /Network is unreachable|Could not resolve host|read timed out|connection (?:timed out|reset|refused)|Temporary failure in name resolution/i.test(
          recovery.stderr,
        )
      )
        throw new Blocked("恢复时网络不可用，保留故障及重试日志");
      assert.fail("恢复下载未成功，详见 " + id + ".jsonl");
    }
    a.afterFetch = state();
  }
  a.verified = snapshot(root, archive);
  need(
    a.verified.size === t.bytes && a.verified.sha === t.sha,
    "恢复前的真实归档与索引校验不一致",
  );
  const result = run(binary, install(t), root, false);
  a.retry = { pid: result.pid, exit: result.status };
  a.after = state();
  if (a.after.executable) {
    a.executable = snapshot(root, exe);
    fs.accessSync(exe, fs.constants.X_OK);
    const head = fs.readFileSync(exe).subarray(0, 20);
    a.x64 =
      head.length === 20 &&
      head.subarray(0, 6).equals(Buffer.from([127, 69, 76, 70, 2, 1])) &&
      head.readUInt16LE(18) === 62;
  }
  if (id === "X002-1") {
    const trace = join(folder, id + "-limit.log");
    need(fs.existsSync(trace), "没有实际解包进程跟踪，不能确认限额生效");
    a.limit = quotaTrace(fs.readFileSync(trace, "utf8"), installHome);
    assert.notEqual(a.attempt.exit, 0, "真实解包写入失败后 CLI 返回成功");
  } else {
    assert.ok(
      !a.interrupted.downloaded &&
        a.truncated.size < t.bytes &&
        a.truncated.sha !== t.sha,
      "CLI 误认为截断的缓存已完整下载",
    );
    assert.ok(
      a.fetch.download &&
        a.afterFetch.hostPresent &&
        a.afterFetch.downloaded === a.afterFetch.allPresent &&
        !a.afterFetch.installed.length &&
        !a.afterFetch.executable,
      "重新获取没有恢复正确的仅缓存状态",
    );
  }
  assert.ok(
    !a.interrupted.installed.length &&
      !a.interrupted.executable &&
      a.interrupted.downloaded === a.interrupted.allPresent &&
      a.after.downloaded === a.after.allPresent,
    "故障后仍显示已安装或有可用程序",
  );
  assert.ok(
    a.retry.exit === 0 &&
      recovered(t, a.verified, a.after.installed, a.after.executable && a.x64),
    "重试后未能同时核实真实归档、已安装版本和目标主机可执行文件",
  );
}
