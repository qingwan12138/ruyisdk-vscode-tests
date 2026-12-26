import assert from "node:assert/strict";
import fs from "node:fs";
import { basename, join, resolve } from "node:path";
import { backend, isolate } from "../ruyi";
import { need } from "../reach/judge";
import { Blocked } from "../results";
import { hash, type Tools } from "../target";
import { bounded } from "./storage-judge";
import { exercise, layers, seed, type ID } from "./storage-cases";
import { runner } from "./storage-process";

async function main() {
  const out = resolve("reports/storage");
  fs.mkdirSync(out, { recursive: true });
  need(fs.realpathSync(out) === out, "拒绝链接的测试报告目录");
  const folder = fs.mkdtempSync(join(out, "proof-"));
  const rows = Object.entries(layers).map(([id, scope]) => ({
    id: id as ID,
    scope,
    status: "not-run",
    reason: "",
    actual: {} as Record<string, any>,
    log: basename(folder) + "/" + id + ".jsonl",
  }));
  const report = {
    id: "X002",
    mode: "cli",
    backend: "real",
    out: folder,
    platform: process.platform,
    arch: process.arch,
    scope:
      "独立故障与恢复实验，只使用真实 Ruyi CLI。受控前置详见各子项。没有 VS Code 或插件交互，不进入 82 项变更场景分母。",
    run: process.env.GITHUB_RUN_ID,
    commit: process.env.GITHUB_SHA,
    rows,
    status: "blocked",
    reason: "",
    cleaned: false,
    seedError: "",
    setup: basename(folder) + "/setup.jsonl",
    seed: basename(folder) + "/seed.jsonl",
  };
  const save = () => {
    const json = JSON.stringify(report, null, 2) + "\n";
    fs.writeFileSync(join(folder, "results.json"), json);
    const pointer = join(out, "results.json");
    const stat = fs.lstatSync(pointer, { throwIfNoEntry: false });
    need(
      !stat || (stat.isFile() && stat.nlink === 1),
      "拒绝复用非普通文件的报告路径",
    );
    fs.writeFileSync(pointer, json);
  };
  save();
  let root = "",
    inode = 0;
  try {
    need(
      process.platform === "linux" &&
        process.arch === "x64" &&
        process.getuid?.() !== 0,
      "只允许 Linux x86_64 普通账号",
    );
    root = fs.mkdtempSync("/tmp/p3-storage-");
    const owned = fs.lstatSync(root);
    need(
      owned.isDirectory() &&
        owned.uid === process.getuid?.() &&
        fs.realpathSync(root) === root,
      "未获独立临时目录",
    );
    inode = owned.ino;
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, {
      PATH: "/usr/bin:/bin",
      LANG: "C.UTF-8",
      LC_ALL: "C.UTF-8",
      RUYI_OVERRIDE_FETCHER: "requests",
    });
    isolate(root);
    const cache = bounded(root, join(root, "download"));
    fs.mkdirSync(cache);
    const setup = runner(join(folder, "setup.jsonl"));
    const run: Tools["run"] = (file, args, cwd = root, check = true) =>
      setup(file, args, cwd, check);
    const fetch: Tools["fetch"] = (url, file, digest) => {
      const name = "ruyi-0.55.0.amd64";
      need(
        file === join(cache, name) &&
          url ===
            "https://github.com/ruyisdk/ruyi/releases/download/0.55.0/" +
              name &&
          digest,
        "只允许校验过的官方 Linux 发行包",
      );
      const local = resolve(".cache", name);
      if (
        fs.existsSync(local) &&
        fs.lstatSync(local).isFile() &&
        hash(local) === digest
      )
        fs.copyFileSync(local, file, fs.constants.COPYFILE_EXCL);
      else
        run("/usr/bin/curl", [
          "--fail",
          "--silent",
          "--show-error",
          "--location",
          "--proto",
          "=https",
          "--retry",
          "2",
          "--max-time",
          "180",
          "--output",
          file,
          url,
        ]);
      assert.equal(hash(file), digest);
    };
    const { binary } = backend(
      { dir: root, cache, run, fetch },
      report,
      "0.55.0",
    );
    need(
      binary === join(root, "bin/ruyi") && fs.realpathSync(binary) === binary,
      "实际受测文件应是本次独立 Ruyi",
    );
    // Snapshot once before any install. No case modifies the download mirror,
    // the repository cache, or the HOME used by another case.
    for (const r of rows) {
      const dir = bounded(root, join(root, r.id));
      fs.mkdirSync(dir);
      fs.cpSync(join(root, "home"), join(dir, "home"), {
        recursive: true,
        verbatimSymlinks: true,
        force: false,
        errorOnExist: true,
        filter: (file) => !fs.lstatSync(file).isSymbolicLink(),
      });
    }
    let seedFile: string | undefined;
    try {
      seedFile = seed(root, binary, join(folder, "seed.jsonl")).file;
    } catch (e) {
      report.seedError = (e as Error).message;
    }
    save();
    for (const r of rows) {
      const dir = bounded(root, join(root, r.id));
      isolate(dir);
      need(
        fs.realpathSync(process.env.HOME!) === join(dir, "home"),
        "子测试没有独立 HOME",
      );
      r.actual.started = new Date().toISOString();
      try {
        await exercise(r.id, dir, binary, folder, r.actual, seedFile);
        r.status = "passed";
      } catch (e) {
        r.reason = (e as Error).message;
        r.status =
          e instanceof Blocked
            ? "blocked"
            : e instanceof assert.AssertionError
              ? "failed"
              : "script";
      }
      r.actual.ended = new Date().toISOString();
      save();
      console.log(r.id, r.status, r.reason);
    }
    report.status = rows.every((r) => r.status === "passed")
      ? "passed"
      : rows.some((r) => r.status === "failed")
        ? "failed"
        : rows.some((r) => r.status === "script")
          ? "script"
          : "blocked";
  } catch (e) {
    report.reason = (e as Error).message;
  } finally {
    if (root && inode) {
      const stat = fs.lstatSync(root);
      need(
        /^\/tmp\/p3-storage-[a-zA-Z0-9]{6}$/.test(root) &&
          stat.isDirectory() &&
          stat.ino === inode &&
          stat.uid === process.getuid?.() &&
          fs.realpathSync(root) === root,
        "临时目录归属发生变化，停止清理",
      );
      fs.rmSync(root, { recursive: true, force: false, maxRetries: 3 });
      report.cleaned = !fs.existsSync(root);
    }
    save();
    console.log(report.id, report.status, report.reason);
    process.exitCode =
      report.status === "passed" ? 0 : report.status === "failed" ? 1 : 2;
  }
}
if (require.main === module) void main();
