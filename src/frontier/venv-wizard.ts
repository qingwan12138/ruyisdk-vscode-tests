import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { By, Workbench } from "vscode-extension-tester";
import { input, pick } from "../venv";
import { browser, cfg, notice, visible } from "../pages";
import { Blocked } from "../results";
import { query } from "../news";
import { maxTransferMs, TransferWatch } from "../transferWatch";
import { need } from "../reach/judge";
import { selectedVersion, transferSummary } from "./venv-judge";

export type Shot = (stage: string) => Promise<void>;
const compiler = "gnu-plct-rv64ilp32-elf";
const now = () => Date.now() / 1000;
export function compilerState(stage: string) {
  const rows = query(
    "list",
    "--category-is",
    "toolchain",
    "--name-contains",
    compiler,
  );
  fs.writeFileSync(
    join(cfg.out, stage + ".jsonl"),
    rows.map((p) => JSON.stringify(p)).join("\n") + "\n",
    { flag: "wx" },
  );
  return selectedVersion(rows, compiler);
}

export async function prepare(a: any, args: string[]) {
  const started = now();
  try {
    const { stdout, stderr } = await promisify(execFile)(cfg.binary, args, {
      cwd: cfg.workspace,
      encoding: "utf8",
      timeout: 620000,
      maxBuffer: 16 * 1024 * 1024,
    });
    a.prepared.push({
      args,
      started,
      ended: now(),
      exit: 0,
      stdout: stdout.slice(-350),
      stderr: stderr.slice(-750),
    });
  } catch (e) {
    const error = e as Error & { code?: string | number; stderr?: string };
    a.prepared.push({
      args,
      started,
      ended: now(),
      exit: error.code,
      stderr: error.stderr?.slice(-850),
    });
    throw new Blocked("真实 CLI 前置安装或创建失败，详见 prepared");
  }
}
export function messages() {
  return browser.driver.executeScript<string[]>(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        ".notifications-toasts .notification-list-item-message",
      ),
    )
      .filter(
        (e) =>
          e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
          e.getBoundingClientRect().height > 0,
      )
      .map((e) => e.innerText.replace(/\s+/g, " ").trim()),
  );
}
function calls() {
  return fs
    .readFileSync(cfg.calls, "utf8")
    .split("\n")
    .slice(0, -1)
    .map((s) => JSON.parse(s))
    .filter(
      (r) =>
        r.binary === cfg.binary &&
        r.parent?.endsWith("/code") &&
        r.outage === false,
    );
}
function matching(started: number, args: string[]) {
  return calls().filter(
    (r) =>
      r.started >= started && JSON.stringify(r.args) === JSON.stringify(args),
  );
}
const automatic = "The newly created venv will not be detected automatically.";
const created = "Venv created successfully.";
const creating = "Creating venv";
const failure = "Failed to create venv";
function changed(a: any, notices: string[]) {
  const key = notices.filter((n) => /venv|install/i.test(n));
  if (
    a.timeline.length === 0 ||
    JSON.stringify(a.timeline.at(-1).notices) !== JSON.stringify(key)
  )
    a.timeline.push({ at: now(), notices: key });
}

// Run the dependency path through the unmodified wizard. No direct CLI install
// is permitted here. A request that was already cached is not download proof.
async function dependency(a: any, shot: Shot) {
  const confirmed = "Install " + compiler + " latest?";
  await notice(
    /^Install gnu-plct-rv64ilp32-elf latest\?$/,
    a,
    "Install",
    25000,
  );
  need(a.notices.at(-1) === confirmed, "未找到对应工具链的确认提示");
  const file = join(cfg.out, "install.stderr");
  const watch = new TransferWatch(),
    start = performance.now();
  const prefix = "Installing " + compiler;
  await browser.driver.wait(
    async () => {
      const notes = await messages();
      watch.poll(file, performance.now() - start);
      changed(a, notes);
      if (
        notes.some((n) => n.startsWith(prefix)) &&
        watch.total &&
        watch.bytes > 0 &&
        watch.bytes < watch.total &&
        !a.download
      ) {
        a.download = {
          at: now(),
          bytes: watch.bytes,
          total: watch.total,
          notices: notes,
        };
        await shot("downloading");
      }
      if (
        notes.some(
          (n) =>
            n.includes("Failed to install package") && n.includes(compiler),
        )
      )
        throw new Blocked("工具链下载失败，核对 install.stderr");
      return notes.some((n) =>
        n.includes("Successfully installed " + compiler + " latest"),
      );
    },
    maxTransferMs + 3000,
    "工具链进度未结束或安装结果不可见",
    160,
  );
  const install = matching(a.entered, [
    "--porcelain",
    "install",
    "toolchain/" + compiler,
  ]);
  need(
    install.length === 1 && install[0].exit === 0,
    "缺少唯一成功的插件安装调用",
  );
  a.install = install[0];
  a.transfer = transferSummary(
    fs.readFileSync(file, "utf8"),
    a.compiler.bytes,
    a.install.started,
    a.install.started + a.install.elapsed,
  );
  need(
    a.download?.total === a.compiler.bytes &&
      a.transfer.times[0] <= a.download.at * 1e6 &&
      a.transfer.times[2] > a.download.at * 1e6,
    "没有同一安装过程的实时通知与有效增长窗口",
  );
  await visible(
    ".quick-input-widget input[placeholder*='Include an emulator']",
    30000,
  );
  a.ready = now();
  a.installed = compilerState("toolchain-after-install");
  assert.equal(a.installed.version, a.compiler.version);
  assert.ok(a.installed.installed, "安装成功后目标工具链未落盘");
}
async function choose(a: any, cold: boolean, shot: Shot) {
  const box = await input("one or more toolchains");
  await box.setText(compiler);
  const row = await browser.driver.wait(
    async () => {
      for (const item of await browser.driver.findElements(
        By.css(".quick-input-widget .monaco-list-row"),
      )) {
        try {
          if (!(await item.isDisplayed())) continue;
          const label = await item.getText();
          if (
            label.includes(compiler) &&
            label.includes("v" + a.compiler.version) &&
            label.includes("Latest")
          ) {
            a.choice = label;
            return item;
          }
        } catch (e) {
          if (!(e instanceof Error && e.name === "StaleElementReferenceError"))
            throw e;
        }
      }
      return false;
    },
    12000,
    "可见列表缺少真实索引的工具链版本",
  );
  need(
    row && /\bInstalled\b/.test(a.choice) === !cold,
    "候选安装状态与 CLI 不匹配",
  );
  await (await row.findElement(By.css(".monaco-checkbox"))).click();
  if (cold) await shot("chosen");
  await box.confirm();
  if (cold) await dependency(a, shot);
}

export async function create(
  a: any,
  dest: string,
  cold: boolean,
  shot: Shot,
  stage: string,
) {
  const driver = browser.driver;
  a.dest = dest;
  a.timeline = [];
  await driver.actions().move({ x: 12, y: 12 }).perform();
  await driver.wait(
    async () =>
      !(await messages()).some((n) =>
        [created, automatic, failure, creating].some((s) => n.startsWith(s)),
      ),
    25000,
    "上一轮环境创建通知未清除",
  );
  a.entered = now();
  await new Workbench().executeCommand("RuyiSDK: Create a New Venv");
  await pick("Select a profile", "generic");
  await choose(a, cold, shot);
  await pick("Include an emulator", "No");
  await pick("Path to create", dest);
  await pick("Include a sysroot", "Disabled");
  const last = await input("Specifier of extra");
  a.submitted = now();
  await last.cancel();
  await driver.wait(
    async () => {
      const notes = await messages();
      changed(a, notes);
      if (!a.creating && notes.some((n) => n.startsWith(creating))) {
        a.creating = now();
        if (cold) await shot("creating");
      }
      if (notes.some((n) => n.startsWith(failure))) {
        a.calls = calls().filter((r) => r.started >= a.entered);
        throw new Blocked("创建虚拟环境失败，需查明 CLI 与插件的失败来源");
      }
      return notes.includes(created);
    },
    60000,
    "未观察到创建终态",
    80,
  );
  a.finished = now();
  const invoked = matching(a.submitted, [
    "venv",
    "--toolchain",
    compiler,
    "--without-sysroot",
    "generic",
    dest,
  ]);
  need(
    invoked.length === 1 && invoked[0].exit === 0,
    "未核实对应目标的唯一成功 venv 命令",
  );
  a.call = invoked[0];
  a.probes = matching(a.submitted, ["--version"]);
  if (cold) {
    need(
      a.creating && a.creating < a.finished,
      "创建进度不可见，无法判定进度交接",
    );
    need(
      a.probes.some(
        (r: any) => r.exit === 0 && r.started + r.elapsed <= a.call.started,
      ),
      "未核对创建前的异步版本探测",
    );
    need(
      a.install.started + a.install.elapsed <= a.ready &&
        a.ready <= a.submitted &&
        a.call.started + a.call.elapsed <= a.finished + 0.001,
      "安装/选择/创建时间线重叠",
    );
  }
  // Keep the immediate visible warning before explicitly refreshing the tree.
  const settle = Date.now() + 1400;
  for (;;) {
    const notes = await messages();
    changed(a, notes);
    if (Date.now() >= settle) break;
    await driver.sleep(125);
  }
  a.warning = a.timeline.some((e: any) =>
    e.notices.some((s: string) => s.startsWith(automatic)),
  );
  a.terminal = await messages();
  a.progressClosed = !a.terminal.some(
    (s: string) =>
      s.startsWith(creating) || s.startsWith("Installing " + compiler),
  );
  await shot(stage);
  assert.ok(a.progressClosed, "已创建完成但下载或创建进度仍在运行");
}
