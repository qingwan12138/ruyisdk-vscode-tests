import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { dirname, join } from "node:path";
import {
  ActivityBar,
  CustomTreeSection,
  Workbench,
} from "vscode-extension-tester";
import {
  browser,
  cfg,
  notice,
  openPackages,
  pane,
  stable,
  visible,
} from "../pages";
import { Blocked } from "../results";
import { bashUnavailable } from "../sdk-evidence";
import { cliVersion } from "./catalog";
import { activationResult } from "./shell-cli";
import { expectBuild, type BuildResult } from "./build-judge";

const project = "构建 环境";
const activateName = "ruyi-activate";

// This executable is part of the isolated test project. It observes arguments
// before delegating the compilation, including any unexpected system fallback.
const probe = String.raw`
import json, os, shutil, subprocess, sys
label, tool, *args = sys.argv[1:]
selected = shutil.which(tool) or shutil.which("gcc")
target = subprocess.run([selected, "-dumpmachine"], check=True, text=True, capture_output=True).stdout.strip()
with open(label + ".argv.json", "x", encoding="utf8") as f:
    json.dump({"compiler": selected, "target": target, "args": args, "activate": os.getenv("RUYI_ACTIVATE_SCRIPT")}, f)
os.execv(selected, [selected, *args])
`;

function readObject(file: string) {
  if (!fs.existsSync(file)) return;
  const data = fs.readFileSync(file);
  return {
    bytes: data.length,
    machine:
      data.length >= 20 &&
      data
        .subarray(0, 6)
        .toString("hex")
        .match(/^7f454c460[12]01$/)
        ? data.readUInt16LE(18)
        : -1,
    digest: createHash("sha256").update(data).digest("hex"),
  };
}

function shells(a: any) {
  a.shell = cfg.frontierShell;
  a.bashProbes = ["bash", "/bin/bash", "/usr/bin/bash"].map((file) => {
    const r = spawnSync(file, ["--version"], { timeout: 3000 });
    return {
      file,
      status: r.status,
      error: (r.error as NodeJS.ErrnoException | undefined)?.code,
    };
  });
  a.sh = spawnSync("sh", ["-c", "exit 0"], { timeout: 3000 }).status;
  if (a.shell === "sh") {
    if (
      !bashUnavailable(
        a.bashProbes.map((p: any) => p.error),
        a.sh,
      )
    )
      throw new Blocked("本轮要求系统中 Bash 不可用、sh 可用");
  } else if (a.bashProbes[0].status !== 0 || a.sh !== 0)
    throw new Blocked("需要可用的 Bash 与 sh");
}

async function activate(a: any) {
  await openPackages();
  await stable((s) => s.rows.length > 0);
  await pane.collapse();
  const view = await (await new ActivityBar().getViewControl(
    "RuyiSDK",
  ))!.openView();
  const tree = await view
    .getContent()
    .getSection("RuyiSDK Virtual Environment", CustomTreeSection);
  await tree.expand();
  const node = await tree.findItem(project);
  a.environments = await tree.getText();
  const activate = await node?.getActionButton("Activate Venv");
  if (!activate || !(await activate.isDisplayed()))
    throw new Blocked("未找到指定真实环境的激活入口");
  await activate.click();
  a.activated = await browser.driver.wait(
    async () => {
      const status = await (await visible(".part.statusbar")).getText();
      return status.includes(project) ? status : false;
    },
    12000,
    "无法确认测试环境已激活",
  );
}

export async function output() {
  return browser.driver.executeScript<string>(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        ".part.panel .monaco-editor .view-lines",
      ),
    )
      .filter(
        (e) =>
          e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
          e.getBoundingClientRect().height > 0,
      )
      .map((e) => e.innerText)
      .join("\n")
      .replaceAll("\u00a0", " ")
      .trim(),
  );
}

async function runStep(
  a: any,
  step: string,
  tool: string,
  useShell: boolean,
  unreadable: boolean,
) {
  const root = cfg.workspace;
  const file = step.startsWith("S023") ? "源码 空格_$HOME_[a]*.c" : "input.c";
  const target = step + (step.startsWith("S023") ? " 目标 文件.o" : ".o");
  const expected = ["-c", file, "-o", target];
  const args = ["observe.py", step, tool, ...expected];
  const activation = join(root, project, "bin", activateName);
  const rule = {
    id: "observed",
    name: step,
    priority: 30,
    indicators: [file],
    steps: [{ name: step, command: "/usr/bin/python3", args, useShell }],
  };
  const invocation = join(root, step + ".argv.json");
  const resultFile = join(root, target);
  if (fs.existsSync(invocation) || fs.existsSync(resultFile))
    throw new Blocked("构建前存在同名产物");
  const path = join(root, ".ruyi-build-rules.json");
  fs.writeFileSync(path, JSON.stringify({ version: "1", rules: [rule] }), {
    flag: a.steps.length ? "w" : "wx",
  });
  const row: BuildResult & {
    useShell: boolean;
    permissions: number;
    screenshot: string;
    notices?: string[];
  } = {
    name: step,
    protected: unreadable,
    useShell,
    permissions: fs.statSync(activation).mode & 0o777,
    activate: activation,
    compiler: join(root, project, "bin", tool),
    expected,
    notice: "",
    log: "",
    screenshot: step + ".png",
  };
  a.steps.push(row);
  await new Workbench().executeCommand("RuyiSDK: Build Project");
  await notice(
    new RegExp("^.*Build (?:succeeded|failed).*" + step),
    row,
    undefined,
    30000,
  );
  row.notice = row.notices!.at(-1)!;
  // Wait for the final log flush; a toast alone cannot establish the cause.
  const deadline = Date.now() + 6000;
  do {
    row.log = await output();
    if (
      row.log.includes(step) &&
      (!unreadable || /ruyi-activate/.test(row.log))
    )
      break;
    await browser.driver.sleep(200);
  } while (Date.now() < deadline);
  fs.writeFileSync(
    join(cfg.out, row.screenshot),
    await browser.driver.takeScreenshot(),
    { encoding: "base64", flag: "wx" },
  );
  if (fs.existsSync(invocation))
    row.invocation = JSON.parse(fs.readFileSync(invocation, "utf8"));
  row.object = readObject(resultFile);
  if (unreadable && !row.log.includes(step))
    throw new Blocked("未采集到本轮构建输出，不能判断激活错误提示");
  try {
    expectBuild(row);
  } catch (e) {
    if (!(e instanceof assert.AssertionError)) throw e;
    a.faults.push(step + " " + e.message);
  }
}

export async function buildUI(id: string, a: any) {
  if (
    !["S023", "S025"].includes(id) ||
    !process.getuid?.() ||
    process.platform !== "linux" ||
    cfg.version !== "0.1.9-beta.1" ||
    cfg.ruyiVersion !== cliVersion(cfg.frontier.key) ||
    cfg.backend !== "real"
  )
    throw new Blocked(
      "构建用例要求 Linux 普通账户与真实目标插件和清单指定的 Ruyi",
    );
  if (cfg.setupError) throw new Blocked(cfg.setupError);
  const root = cfg.workspace;
  if (
    fs.realpathSync(root) !== root ||
    !/^\/tmp\/p0-[\w-]+$/.test(dirname(root)) ||
    process.env.HOME !== join(dirname(root), "home")
  )
    throw new Blocked("构建工作区不在隔离临时环境");
  const bin = join(root, project, "bin"),
    script = join(bin, activateName);
  const original = fs.lstatSync(script);
  if (
    !original.isFile() ||
    original.nlink !== 1 ||
    fs.realpathSync(script) !== script
  )
    throw new Blocked("激活脚本不属于独立测试环境");
  const tool = fs.readdirSync(bin).find((n) => /^riscv[\w.-]+-gcc$/.test(n));
  if (!tool) throw new Blocked("真实虚拟环境中未发现目标编译器");
  a.compiler = cfg.compiler;
  a.tool = {
    path: join(bin, tool),
    resolved: fs.realpathSync(join(bin, tool)),
  };
  a.originalMode = original.mode & 0o777;
  a.steps = [];
  a.faults = [];
  shells(a);
  if (id === "S023" && !["bash", "sh"].includes(a.shell))
    throw new Blocked("必须明确指定所测 Shell 条件");
  if (id === "S023" && cfg.frontier.key.endsWith("-preview")) {
    // Probe both vendor scripts independently. Never change what the extension sources.
    a.cliProbe = (["ruyi-activate", "ruyi-activate.sh"] as const).map(
      (name) => {
        const path = join(bin, name);
        if (!fs.existsSync(path)) return { name, available: false };
        const stat = fs.lstatSync(path);
        if (
          !stat.isFile() ||
          stat.nlink !== 1 ||
          fs.realpathSync(path) !== path
        )
          throw new Blocked("非独立激活脚本 " + name);
        const src = fs.readFileSync(path, "utf8");
        const shell = "/bin/" + a.shell;
        const r = spawnSync(
          shell,
          [
            "-c",
            '. "$1" && printenv RUYI_VENV && command -v "$2" && "$2" -dumpmachine',
            "probe",
            path,
            tool,
          ],
          { timeout: 17000, cwd: root, encoding: "utf8" },
        );
        if (r.error || r.status === null) throw new Blocked("CLI 激活诊断中断");
        assert.equal(fs.readFileSync(path, "utf8"), src);
        return {
          name,
          available: true,
          sha256: createHash("sha256").update(src).digest("hex"),
          shell: fs.realpathSync(shell),
          ...activationResult(
            r.stdout,
            r.stderr,
            r.status,
            path,
            join(bin, tool),
            src,
            name,
          ),
        };
      },
    );
  }
  await activate(a);
  fs.writeFileSync(join(root, "observe.py"), probe, { flag: "wx" });
  const c = "int probe(void) { return 123; }\n";
  if (id === "S023") {
    fs.writeFileSync(join(root, "源码 空格_$HOME_[a]*.c"), c, { flag: "wx" });
    await runStep(a, id + "-" + a.shell, tool, false, false);
  } else {
    fs.writeFileSync(join(root, "input.c"), c, { flag: "wx" });
    const native = spawnSync("gcc", ["-c", "input.c", "-o", "system.o"], {
      cwd: root,
      timeout: 10000,
      encoding: "utf8",
    });
    a.system = {
      status: native.status,
      object: readObject(join(root, "system.o")),
    };
    if (native.status !== 0 || a.system.object?.machine !== 62)
      throw new Blocked("系统编译器无法在 Linux x64 生成原生目标");
    try {
      fs.chmodSync(script, 0);
      try {
        fs.accessSync(script, fs.constants.R_OK);
        throw new Blocked("当前账户仍可读取激活脚本");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EACCES") throw e;
      }
      for (const mode of ["shell", "direct"])
        await runStep(
          a,
          id + "-" + mode + "-denied",
          tool,
          mode === "shell",
          true,
        );
    } finally {
      fs.chmodSync(script, a.originalMode);
    }
    a.restoredMode = fs.statSync(script).mode & 0o777;
    if (a.restoredMode !== a.originalMode)
      throw new Blocked("激活脚本权限恢复失败");
    for (const mode of ["shell", "direct"])
      await runStep(
        a,
        id + "-" + mode + "-restored",
        tool,
        mode === "shell",
        false,
      );
  }
  assert.deepEqual(a.faults, [], a.faults.join("；"));
}
