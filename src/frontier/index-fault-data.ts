import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { networkInterfaces } from "node:os";
import { join, relative } from "node:path";
import { cfg } from "../pages";
import { need } from "../reach/judge";
import { stableDigest } from "../reach/environment";
import { hash } from "../target";
import { localDirectory } from "./venv-files";
import { catalogProof } from "./repository-judge";
import { pinned, type Target } from "./storage-judge";
import { cut, faultExit, manifest, miss } from "./index-fault-judge";

export function isolated() {
  const root = process.env.TEST_RESOURCES;
  need(
    root &&
      /^\/tmp\/p0-[A-Za-z0-9]{6}$/.test(root) &&
      cfg.frontier?.key === "S043-index" &&
      cfg.backend === "real" &&
      process.platform === "linux" &&
      process.arch === "x64" &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.locale === "en" &&
      process.getuid?.() &&
      Object.keys(networkInterfaces()).join() === "lo",
    "S043-index 要求仅回环的独立 Linux x64 环境、0.1.9-beta.1 VSIX 和 0.55.0 真实 CLI",
  );
  localDirectory(root);
  for (const [k, p] of Object.entries({
    HOME: "",
    XDG_CACHE_HOME: ".cache",
    XDG_DATA_HOME: ".local/share",
    XDG_STATE_HOME: ".local/state",
    XDG_CONFIG_HOME: ".config",
  }))
    need(
      process.env[k] === localDirectory(join(root, "home", p)),
      k + " 未隔离",
    );
  need(
    cfg.binary === join(root, "bin/ruyi") &&
      hash(cfg.binary) === stableDigest &&
      cfg.workspace === localDirectory(join(root, "workspace")) &&
      cfg.ruyi === join(root, "trace/ruyi"),
    "缺少固定二进制、临时工作区或真实跟踪入口",
  );
  return root;
}

// Run independently of the extension, preserving stdout and stderr even on
// failure. The package query is byte-for-byte the one used by this VSIX.
export function readCatalog(a: any, stage: "normal" | "fault" | "restored") {
  function run(label: string, args: string[], failure = false) {
    const started = Date.now();
    const result = spawnSync(cfg.binary, args, {
      cwd: cfg.workspace,
      encoding: "utf8",
      timeout: 45000,
      maxBuffer: 32 * 1024 * 1024,
    });
    const data = {
      stage,
      label,
      started,
      ended: Date.now(),
      args,
      binary: cfg.binary,
      pid: result.pid,
      exit: result.status,
      signal: result.signal,
      error: result.error?.message,
    };
    const file = "S043-index-cli.jsonl";
    fs.appendFileSync(
      join(cfg.out, file),
      JSON.stringify({
        ...data,
        stdout: result.stdout,
        stderr: result.stderr,
      }) + "\n",
    );
    a.cli.push({ ...data, file });
    need(!result.error && !result.signal, "独立 CLI 未正常结束，详见 " + file);
    if (failure) {
      faultExit(result.status, result.stderr);
      a.diagnostic = result.stderr.trim().split(/\r?\n/).at(-1);
      return [];
    }
    need(result.status === 0, "独立 CLI 读取失败，详见 " + file);
    return result.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }
  const list = (key: string) => ["--porcelain", "list", "--name-contains", key];
  const all = run("full", list(""), stage === "fault");
  if (stage === "fault") return;
  const repos = run("repo", ["--porcelain", "repo", "list"]).filter(
    (r) => r.ty === "repoentry-v1",
  );
  need(
    repos.length === 1 &&
      repos[0].active === true &&
      repos[0].id === "ruyisdk" &&
      !repos[0].local_path &&
      !repos[0].is_system &&
      repos[0].remote === "https://github.com/ruyisdk/packages-index.git",
    "需要仅启用官方源的预热索引",
  );
  const none = run("miss", list(miss));
  need(
    !none.some((r) => r.ty === "pkglistoutput-v1") &&
      !all.some(
        (r) =>
          r.ty === "pkglistoutput-v1" &&
          (r.category + "/" + r.name).toLowerCase().includes(miss),
      ),
    "无匹配对照词已存在于真实索引中",
  );
  return { repos, catalog: catalogProof(all), target: pinned(all, "wlink") };
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export async function withFault(a: any, t: Target, body: () => Promise<void>) {
  const root = isolated(),
    index = localDirectory(join(root, "home/.cache/ruyi/repos/ruyisdk"));
  const file = manifest(root, t.version);
  need(
    t.name === "wlink" &&
      t.category === "board-util" &&
      fs.existsSync(file) &&
      fs.realpathSync(file) === file,
    "当前 wlink 最新版本未对应独立的真实清单文件",
  );
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", index, ...args], {
      timeout: 10000,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
      stdio: "pipe",
    });
  a.revision = git("rev-parse", "HEAD").toString().trim();
  need(/^[a-f0-9]{40}$/.test(a.revision), "无法验证缓存中官方索引的提交");
  const path = relative(index, file);
  const committed = git("cat-file", "blob", a.revision + ":" + path);
  const checked = fs.lstatSync(file);
  need(
    checked.isFile() &&
      checked.uid === process.getuid?.() &&
      checked.nlink === 1 &&
      checked.size === committed.length,
    "不是单链接、属于当前测试的原始文件",
  );
  // Keep one descriptor open so that restoration can never follow a replaced path.
  const fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_NOFOLLOW);
  const same = () => {
    const current = fs.fstatSync(fd);
    return (
      current.dev === checked.dev &&
      current.ino === checked.ino &&
      current.nlink === 1 &&
      fs.lstatSync(file).ino === checked.ino &&
      fs.realpathSync(file) === file
    );
  };
  try {
    const original = fs.readFileSync(fd);
    need(same() && original.equals(committed), "本地文件与官方提交字节不一致");
    const length = cut(original, t.sha);
    const backup = "S043-index-manifest.toml";
    fs.writeFileSync(join(cfg.out, backup), original, { flag: "wx" });
    a.pristine = { path, backup, size: original.length, sha256: sha(original) };
    try {
      fs.ftruncateSync(fd, length);
      fs.fsyncSync(fd);
      a.damaged = {
        size: fs.fstatSync(fd).size,
        sha256: hash(file),
        from: Date.now(),
      };
      need(
        same() &&
          a.damaged.size === length &&
          a.damaged.sha256 === sha(original.subarray(0, length)),
        "无法确认本次真实清单的截断结果",
      );
      await body();
    } finally {
      let done = 0;
      while (done < original.length) {
        const n = fs.writeSync(
          fd,
          original,
          done,
          original.length - done,
          done,
        );
        if (!n) throw Error("恢复临时索引时写入中断");
        done += n;
      }
      fs.ftruncateSync(fd, original.length);
      fs.fsyncSync(fd);
      a.restored = {
        size: fs.fstatSync(fd).size,
        sha256: hash(file),
        at: Date.now(),
      };
      assert.ok(
        same() &&
          a.restored.size === original.length &&
          a.restored.sha256 === a.pristine.sha256 &&
          git("rev-parse", "HEAD").toString().trim() === a.revision,
        "原文件、字节内容或索引提交未恢复",
      );
    }
  } finally {
    fs.closeSync(fd);
  }
}
