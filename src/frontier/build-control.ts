import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { load } from "../source/fixtures";
import { source, revisions } from "../source/reference";
import { sha } from "../planner/input";
import { Blocked } from "../results";
import { expectShell, type ProbeResult, type ShellCase } from "./build-judge";

// Fixed upstream service, controlled VS Code callbacks. Real child processes
// see only this case's private PATH, without credentials or a login shell.
async function probe(root: string, kind: ShellCase): Promise<ProbeResult> {
  const cwd = path.join(root, kind),
    bin = path.join(cwd, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const bash = path.join(bin, "bash");
  if (kind === "restored") fs.symlinkSync("/bin/bash", bash);
  else
    fs.writeFileSync(bash, "#!/bin/sh\nexit 42\n", {
      flag: "wx",
      mode: kind === "nonzero" ? 0o700 : 0o600,
    });
  if (kind !== "missing") fs.symlinkSync("/bin/sh", path.join(bin, "sh"));
  const env = { PATH: bin, HOME: cwd, LANG: "C" };
  const a: ProbeResult = {
    probe: { status: null },
    started: [],
    progress: [],
    logs: [],
    result: [],
    produced: false,
  };
  const rule = {
    id: "probe",
    name: "S024",
    priority: 20,
    indicators: ["marker"],
    steps: [
      {
        name: "S024",
        command: "printf",
        args: ["%s", "S024", ">", "artifact.txt"],
        useShell: true,
      },
    ],
  };
  fs.writeFileSync(
    path.join(cwd, ".ruyi-build-rules.json"),
    JSON.stringify({ version: "1", rules: [rule] }),
    { flag: "wx" },
  );
  fs.writeFileSync(path.join(cwd, "marker"), "", { flag: "wx" });
  const append = (s: string) => a.logs.push(s);
  const notify = (s: string) => a.result.push(s);
  let probes = 0;
  const { BuildService } = load(
    "build/build.service",
    {
      child_process: {
        spawnSync: (file: string, args: string[]) => {
          if (file !== "bash" || args.join(" ") !== "--version")
            throw Error("未审核的 Shell 探测");
          probes++;
          const result = spawnSync("bash", ["--version"], {
            cwd,
            env,
            timeout: 4000,
          });
          const error = (result.error as NodeJS.ErrnoException | undefined)
            ?.code;
          a.probe = { status: result.status, ...(error ? { error } : {}) };
          return result;
        },
        spawn: (file: string, args: string[], opts: any) => {
          if (
            !["bash", "sh"].includes(file) ||
            opts.cwd !== cwd ||
            JSON.stringify(args) !==
              JSON.stringify(["-c", "printf %s S024 > artifact.txt"])
          )
            throw Error("未审核的构建命令");
          a.started.push(file);
          return spawn(file, args, {
            cwd,
            env,
            timeout: 4000,
            stdio: ["ignore", "pipe", "pipe"],
          });
        },
      },
      fs: {
        readFileSync: (p: string) => {
          if (p !== path.join(cwd, ".ruyi-build-rules.json"))
            throw Error("无效的构建路径");
          return fs.readFileSync(p, "utf8");
        },
        existsSync: (p: string) =>
          p === path.join(cwd, "marker") && fs.existsSync(p),
      },
      path,
      "../common/helpers": { getWorkspaceFolderPath: () => cwd },
      "../common/logger": { logger: { info: () => {} } },
      "../venv/venv.service": {
        VenvService: { instance: { getCurrentVenv: () => null } },
      },
      vscode: {
        l10n: {
          t: (s: string, ...args: string[]) =>
            s.replace(/\{(\d+)\}/g, (_, n) => args[Number(n)]),
        },
        ProgressLocation: { Notification: 15 },
        window: {
          createOutputChannel: () => ({
            clear() {},
            show() {},
            append,
            appendLine: append,
            dispose() {},
          }),
          showErrorMessage: notify,
          showInformationMessage: notify,
          withProgress: async (
            _: unknown,
            fn: (p: { report: () => void }) => Promise<void>,
          ) => {
            a.progress.push(1);
            try {
              await fn({ report() {} });
            } finally {
              a.progress.push(0);
            }
          },
        },
      },
    },
    { process: { env } },
  );
  const service = BuildService.instance;
  try {
    await service.build({});
  } finally {
    service.dispose();
  }
  if (probes !== 1 || !a.started.length)
    throw Error("未进入已审核的实际探测与构建路径");
  const file = path.join(cwd, "artifact.txt");
  a.produced = fs.existsSync(file);
  if (a.produced) assert.equal(fs.readFileSync(file, "utf8"), "S024");
  return a;
}
export async function buildControl(id: string, a: any) {
  if (id !== "S024" || process.platform !== "linux" || !process.getuid?.())
    throw new Blocked("受控 Shell 检查仅支持 Linux 普通用户");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "p3-shell-"));
  a.revision = revisions.target;
  a.sourceHash = sha(source("src/build/build.service.ts"));
  a.backend = "controlled-vscode-real-shell";
  a.observations = {};
  const failures: string[] = [];
  try {
    for (const kind of ["nonzero", "denied", "missing", "restored"] as const) {
      const r = await probe(root, kind);
      a.observations[kind] = r;
      if (
        (kind === "restored" && r.probe.status !== 0) ||
        (kind === "nonzero" && r.probe.status !== 42) ||
        (["denied", "missing"].includes(kind) && r.probe.error !== "EACCES")
      )
        throw new Blocked("未能建立指定的探测前置条件 " + kind);
      try {
        expectShell(r, kind);
      } catch (e) {
        if (!(e instanceof assert.AssertionError)) throw e;
        failures.push(kind + ": " + e.message);
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  a.faults = failures;
  assert.deepEqual(
    failures,
    [],
    "受控 Shell 可用性与恢复不符，非零退出回退策略待确认",
  );
}
