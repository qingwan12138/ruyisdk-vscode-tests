import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { basename, join, resolve } from "node:path";
import { backend, isolate } from "../ruyi";
import { hash, type Tools } from "../target";

const compiler = "gnu-plct-rv64ilp32-elf";
const profiles = ["构建 环境", "构建环境", "seed"];
const shells = ["/bin/bash", "/bin/sh"];
// Arguments are never interpolated. Only source the original CLI-generated file,
// then inspect activation and ask the selected compiler for its target.
// RUYI_ACTIVATE_SCRIPT is a VS Code input. The CLI itself exports RUYI_VENV.
const activate = '. "$1"';
const command =
  activate + ' && printenv RUYI_VENV && command -v "$2" && "$2" -dumpmachine';

export function activationResult(
  stdout: string,
  stderr: string,
  exit: number,
  script: string,
  cc: string,
  source: string,
  expected: "ruyi-activate" | "ruyi-activate.sh" = "ruyi-activate",
) {
  const line =
    Number(
      /(?:ruyi-activate|probe|sh|dash):\s+(?:line )?(\d+):/m.exec(stderr)?.[1],
    ) || null;
  const sourceLine = line ? source.split(/\r?\n/)[line - 1] : undefined;
  const data = stdout.trimEnd().split(/\r?\n/);
  const [active, resolved, target] = data.slice(-3);
  const ok =
    exit === 0 &&
    active + "/bin/" + expected === script &&
    cc === active + "/bin/" + cc.split("/").at(-1) &&
    resolved === cc &&
    /^riscv(?:32|64)-[\w.-]+$/.test(target);
  return {
    status: ok ? "passed" : "failed",
    exit,
    stdout,
    stderr,
    line,
    sourceLine,
    active,
    resolved,
    target,
    badFunction:
      exit !== 0 &&
      /Bad function name/.test(stderr) &&
      !!sourceLine &&
      /\bruyi-deactivate\b/.test(sourceLine),
  };
}

function main() {
  const out = resolve("reports/shell-cli"),
    cache = resolve(".cache");
  fs.mkdirSync(out, { recursive: true });
  const log = join(out, "raw.log");
  fs.writeFileSync(log, "");
  const rows: (ReturnType<typeof activationResult> & {
    shell: string;
    profile: string;
    actualShell: string;
    script: string;
    sha256: string;
    cc: string;
    activation: { exit: number; stdout: string; stderr: string };
    compilerProbe: boolean;
    scriptHeader: string;
    venvExportLine: number | null;
  })[] = [];
  const report = {
    id: "S023",
    mode: "cli",
    backend: "real",
    compiler,
    out,
    rows,
    run: process.env.GITHUB_RUN_ID,
    commit: process.env.GITHUB_SHA,
    arch: process.arch,
    platform: process.platform,
    scope:
      "直接执行 Ruyi 0.55.0 生成的原始激活脚本，无 VS Code、插件或插件构建步骤。独立诊断不替代 S023 判定。",
    status: "blocked",
    reason: "",
    reproducedOutsidePlugin: false,
  };
  const save = () =>
    fs.writeFileSync(
      join(out, "results.json"),
      JSON.stringify(report, null, 2),
    );
  save();
  let dir = "";
  try {
    assert.ok(
      process.platform === "linux" && process.arch === "x64",
      "需要 Linux x86_64",
    );
    dir = fs.mkdtempSync("/tmp/p3-shell-cli-");
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, {
      PATH: "/usr/bin:/bin",
      LANG: "C.UTF-8",
      LC_ALL: "C.UTF-8",
    });
    isolate(dir);
    assert.equal(
      basename(fs.realpathSync("/bin/sh")),
      "dash",
      "实际 /bin/sh 不是 dash",
    );
    const run: Tools["run"] = (file, args, cwd = dir, check = true) => {
      const probe = shells.includes(file);
      const result = spawnSync(file, args, {
        cwd,
        encoding: "utf8",
        timeout: probe ? 30000 : 680000,
        maxBuffer: 16 * 1024 * 1024,
      });
      fs.appendFileSync(
        log,
        JSON.stringify({
          file,
          args,
          cwd,
          exit: result.status,
          signal: result.signal,
          stdout: result.stdout,
          stderr: result.stderr,
          error: result.error?.message,
        }) + "\n",
      );
      if (result.error) throw result.error;
      if (result.status === null || (check && result.status !== 0))
        throw Error(file + " exit " + result.status + "，详见 raw.log");
      return result;
    };
    fs.mkdirSync(cache, { recursive: true });
    const fetch: Tools["fetch"] = (url, file, digest) => {
      if (!fs.existsSync(file)) {
        const download = join(dir, "asset");
        run("curl", [
          "--fail",
          "--location",
          "--silent",
          "--show-error",
          "--proto",
          "=https",
          "--retry",
          "2",
          "--max-time",
          "180",
          "--output",
          download,
          url,
        ]);
        assert.equal(hash(download), digest);
        fs.copyFileSync(download, file, fs.constants.COPYFILE_EXCL);
      }
      assert.equal(hash(file), digest);
    };
    const { binary } = backend({ dir, cache, run, fetch }, report, "0.55.0");
    save();
    run(binary, ["install", compiler]);
    for (const profile of profiles) {
      run(binary, [
        "venv",
        "--without-sysroot",
        "-t",
        compiler,
        "generic",
        profile,
      ]);
      const bin = join(dir, profile, "bin"),
        script = join(bin, "ruyi-activate");
      const stat = fs.lstatSync(script);
      assert.ok(
        stat.isFile() &&
          stat.nlink === 1 &&
          stat.size < 1048576 &&
          fs.realpathSync(script) === script,
      );
      const sha256 = hash(script),
        source = fs.readFileSync(script, "utf8");
      const tool = fs
        .readdirSync(bin)
        .find((n) => /^riscv[\w.-]+-gcc$/.test(n));
      assert.ok(tool, "未发现目标编译器");
      const cc = join(bin, tool);
      for (const shell of shells) {
        assert.equal(hash(script), sha256);
        // Separate the actual sourcing exit from any later observer failure.
        const first = run(shell, ["-c", activate, "probe", script], dir, false);
        assert.equal(hash(script), sha256);
        const result =
          first.status === 0
            ? run(shell, ["-c", command, "probe", script, tool], dir, false)
            : first;
        assert.equal(hash(script), sha256);
        const verdict = activationResult(
          result.stdout,
          result.stderr,
          result.status!,
          script,
          cc,
          source,
        );
        const row = {
          profile,
          shell,
          actualShell: fs.realpathSync(shell),
          script,
          sha256,
          cc,
          scriptHeader: source.split(/\r?\n/, 1)[0],
          venvExportLine:
            source
              .split(/\r?\n/)
              .findIndex((s) => /^export RUYI_VENV$/.test(s)) + 1 || null,
          activation: {
            exit: first.status!,
            stdout: first.stdout,
            stderr: first.stderr,
          },
          compilerProbe: first.status === 0,
          ...verdict,
        };
        rows.push(row);
        save();
        console.log(
          profile,
          shell,
          row.status,
          row.exit,
          row.line,
          row.sourceLine,
          row.stderr.trim(),
        );
      }
    }
    report.reproducedOutsidePlugin = profiles.every(
      (profile) =>
        rows.some(
          (r) =>
            r.profile === profile &&
            r.shell === "/bin/bash" &&
            r.status === "passed",
        ) &&
        rows.some(
          (r) =>
            r.profile === profile &&
            r.shell === "/bin/sh" &&
            r.activation.exit !== 0 &&
            r.badFunction,
        ),
    );
    report.status = rows.every((r) => r.status === "passed")
      ? "passed"
      : "failed";
    if (report.reproducedOutsidePlugin)
      report.reason =
        "三个原始激活脚本分别在 Bash 成功、dash 报 ruyi-deactivate 的 Bad function name。此现象不依赖插件或路径空格，未排除插件的 Shell 兼容性问题。";
  } catch (err) {
    report.reason = (err as Error).message;
  } finally {
    save();
    console.log("S023 CLI", report.status, report.reason);
    process.exitCode =
      report.status === "passed" ? 0 : report.status === "failed" ? 1 : 2;
    if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
if (require.main === module) main();
