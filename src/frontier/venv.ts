import { patch } from "./repair";
import { compilerScript, verifyCompiler } from "./exec-provenance";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join, resolve } from "node:path";
import {
  ActivityBar,
  By,
  Workbench,
  CustomTreeSection,
} from "vscode-extension-tester";
import {
  browser,
  cfg,
  openPackages,
  pane,
  stable,
  visible,
  notice,
  restartProfile,
} from "../pages";
import { need } from "../reach/judge";
import { Blocked } from "../results";
import {
  compilerState,
  create,
  messages,
  prepare,
  type Shot,
} from "./venv-wizard";
import {
  cleanupTarget,
  envManifest,
  localDirectory,
  quarantine,
  readOnlyTarget,
} from "./venv-files";
import {
  checkRoots,
  discoveryFaults,
  matches,
  removalFaults,
  type TreeView,
} from "./venv-judge";

export async function openTree() {
  await openPackages();
  await stable((s) => s.rows.length > 0);
  await pane.collapse();
  const v = await (await new ActivityBar().getViewControl(
    "RuyiSDK",
  ))!.openView();
  const tree = await v
    .getContent()
    .getSection("RuyiSDK Virtual Environment", CustomTreeSection);
  await tree.expand();
  return tree;
}
export async function view(tree: CustomTreeSection): Promise<TreeView> {
  const d = browser.driver;
  let key = "",
    since = 0;
  return d.wait(
    async () => {
      const state = await d.executeScript<{
        ready: boolean;
        rows: TreeView["rows"];
      }>((root: HTMLElement) => {
        const visible = (el: HTMLElement) =>
          el.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          }) && el.getBoundingClientRect().height > 0;
        const rows = Array.from(
          root.querySelectorAll<HTMLElement>("[role=treeitem]"),
        )
          .filter(visible)
          .map((r) => ({
            name:
              r.querySelector<HTMLElement>(".label-name")?.innerText.trim() ??
              "",
            path:
              r
                .querySelector<HTMLElement>(".label-description")
                ?.innerText.trim() ?? "",
          }));
        const ready =
          visible(root) &&
          !Array.from(
            root.querySelectorAll<HTMLElement>(
              ".monaco-progress-container.active,[aria-busy=true]",
            ),
          ).some(visible) &&
          (rows.length > 0 ||
            root.innerText.includes("No virtual environments found.") ||
            root.innerText.includes("Create Virtual Environment"));
        return { ready, rows };
      }, tree);
      const status = (await (await visible(".part.statusbar")).getText())
        .split("\n")
        .map((s) => s.trim());
      const active = status.find((s) =>
        ["No Active Venv", "target", "sibling", "cold-venv"].includes(s),
      );
      const id = JSON.stringify([state, active]);
      if (key !== id || !state.ready || !active) {
        key = id;
        since = Date.now();
        return false;
      }
      return Date.now() - since >= 1300
        ? { at: Date.now() / 1000, active, rows: state.rows }
        : false;
    },
    18000,
    "真实虚拟环境侧栏尚未稳定",
    180,
  ) as Promise<TreeView>;
}
export async function refresh(tree: CustomTreeSection) {
  const controls = await tree.getActions();
  for (const c of controls)
    if ((await c.getLabel()) === "Detect Venvs") {
      await c.click();
      return view(tree);
    }
  throw Error("未找到 Detect Venvs 工具栏按钮");
}
async function action(tree: CustomTreeSection, name: string, title: string) {
  const item = await tree.findItem(name);
  need(item && (await item.isDisplayed()), "缺少可见的环境节点 " + name);
  const button = await item.getActionButton(title);
  need(
    button && (await button.isDisplayed()) && (await button.isEnabled()),
    "没有可用的 " + title + " 入口",
  );
  return button;
}
async function activate(tree: CustomTreeSection, name: string) {
  await (await action(tree, name, "Activate Venv")).click();
  const activated = await view(tree);
  assert.equal(activated.active, name, "环境激活后状态栏仍不一致");
  return activated;
}

export async function multiRoot(file: string, proof: any, shot: Shot, stage: string) {
  await browser.quit();
  await Reflect.get(browser, "launch").call(browser, cfg.code, [file]);
  await browser.waitForWorkbench(45000);
  await browser.driver.manage().setTimeouts({ implicit: 0 });
  const explorer = await browser.driver.wait(
    () => new ActivityBar().getViewControl("Explorer"),
    20000,
  );
  need(explorer, "缺少资源管理器");
  await explorer.openView();
  proof[stage] = await browser.driver.wait(
    async () => {
      const s = (
        await (await visible(".part.sidebar")).getText()
      ).toLowerCase();
      return s.includes("p3-first") && s.includes("p3-second") ? s : false;
    },
    15000,
    "工作区中未核实两个独立根目录",
  );
  await shot(stage);
}

async function discover(
  id: "S075" | "S077" | "S078",
  a: any,
  root: string,
  shot: Shot,
) {
  const ws = cfg.workspace;
  const file = join(root, "roots.code-workspace");
  const second = join(root, "second");
  let dests = ["./one", "./sub/two", "./sub/deeper/three"];
  if (id === "S075")
    fs.mkdirSync(join(ws, "sub", "deeper"), { recursive: true });
  if (id === "S077") {
    a.limit = "跨目录链接的支持策略待核实，独立判断外部实目录和可见警告";
    const outside = fs.mkdtempSync(join(root, "external-"));
    const link = join(ws, "link");
    fs.symlinkSync(outside, link, "dir");
    need(fs.realpathSync(link) === outside, "没有真实跨工作区目录链接");
    dests = ["./link/linked"];
    a.link = { logical: link, real: outside, before: fs.readdirSync(outside) };
  }
  if (id === "S078") {
    a.limit = "多根工作区的正式支持范围待核实，按所选根目录考察自动发现";
    fs.mkdirSync(second);
    a.roots = [
      { name: "p3-first", path: ws },
      { name: "p3-second", path: second },
    ];
    fs.writeFileSync(file, JSON.stringify({ folders: a.roots }), {
      flag: "wx",
    });
    await multiRoot(file, a, shot, "initial-roots");
    dests = [join(second, "second-env")];
  }
  const tree = await openTree();
  a.before = await view(tree);
  need(a.before.rows.length === 0, "必须从空环境列表开始");
  a.created = [];
  for (const [i, dest] of dests.entries()) {
    const entry: any = { compiler: a.compiler };
    a.created.push(entry);
    await create(entry, dest, false, shot, "create-" + (i + 1));
    entry.view = await view(tree);
    const location = resolve(ws, dest);
    entry.real = fs.realpathSync(location);
    entry.manifest = envManifest(entry.real);
    if (id === "S077") assert.equal(entry.real, join(a.link.real, "linked"));
    else assert.equal(entry.real, location);
  }
  a.refreshed = await refresh(tree);
  await shot("refresh");
  if (id !== "S077") {
    if (id === "S078") await multiRoot(file, a, shot, "reopen");
    else await restartProfile();
    a.reloaded = await view(await openTree());
    await shot("reloaded");
  }
  return discoveryFaults(id, a.created, a.refreshed, a.reloaded);
}

async function coldCreate(a: any, root: string, shot: Shot) {
  const tree = await openTree();
  const ws = cfg.workspace,
    dir = join(ws, "cold-venv");
  a.before = await view(tree);
  need(
    a.before.rows.length === 0 && !fs.existsSync(dir),
    "冷启动要求未创建目标",
  );
  await create(a, "./cold-venv", true, shot, "created");
  a.files = envManifest(dir);
  a.found = await view(tree);
  a.refreshed = await refresh(tree);
  await shot("refresh");
  assert.ok(
    !a.warning &&
      matches(a.found, ["cold-venv"]) &&
      matches(a.refreshed, ["cold-venv"]),
    "新建环境未按预期自动发现或刷新",
  );
  a.activated = await activate(tree, "cold-venv");
  await shot("active");
  const gcc = "riscv64-plct-elf-gcc";
  fs.writeFileSync(join(ws, "main.c"), "int main(void){return 0;}", {
    flag: "wx",
  });
  const ops = patch("S074", a);
  need(
    ops.includes("traceExec") && fs.existsSync("/usr/bin/strace"),
    "缺少已核准的编译执行记录器",
  );
  fs.writeFileSync(join(ws, "compiler.sh"), compilerScript(), { flag: "wx" });
  const rule = {
    id: "probe",
    name: "Venv provenance",
    priority: 20,
    indicators: ["main.c"],
    steps: [
      {
        name: "Compile",
        command: "bash",
        args: ["compiler.sh"],
        workdir: ".",
        useShell: false,
      },
    ],
  };
  fs.writeFileSync(
    join(ws, ".ruyi-build-rules.json"),
    JSON.stringify({ version: "1", rules: [rule] }),
    { flag: "wx" },
  );
  await new Workbench().executeCommand("RuyiSDK: Build Project");
  await notice(/Build succeeded|Build failed/, a);
  await shot("compiled");
  assert.match(a.notices.at(-1), /Build succeeded/);
  a.gcc = fs.readFileSync(join(ws, "compiler.txt"), "utf8").trim();
  assert.equal(
    resolve(a.gcc),
    join(dir, "bin", gcc),
    "激活后的编译器不在所选环境内",
  );
  a.executable = fs.realpathSync(a.gcc);
  const installed = join(
    root,
    "home/.local/share/ruyi/binaries/x86_64",
    a.compiler.name + "-" + a.compiler.version,
  );
  a.header = execFileSync("readelf", ["-h", join(ws, "probe.o")], {
    encoding: "utf8",
  });
  assert.match(a.header, /RISC-V/);
  a.proxyTarget = a.executable;
  a.provenance = verifyCompiler(root, ws, a, cfg.out);
  assert.equal(a.provenance.installed, installed);
  a.executable = a.provenance.paths[0];
  assert.ok(
    a.executable.startsWith(installed + "/") ||
      (a.executable === a.gcc &&
        fs.readFileSync(a.gcc, "utf8").includes(installed + "/")),
    "编译器路径与实际安装的工具链不符",
  );
  return [];
}

async function errors() {
  return (await messages()).filter((n) =>
    /Failed to delete virtual environment|no such file|EACCES|EPERM|no longer exists|permission denied|not found.*venv/i.test(
      n,
    ),
  );
}
async function confirmDeletion(tree: CustomTreeSection, dir: string) {
  const button = await action(tree, "target", "Remove a Venv");
  await button.click();
  const dialog = await visible(".monaco-dialog-box");
  const text = await dialog.getText();
  need(
    text.split("\n").some((l) => l.trim() === dir) &&
      text.includes("Delete the selected venv?"),
    "未核对选中目标的完整删除路径",
  );
  await (
    await dialog.findElement(
      By.xpath(".//*[@role='button' and normalize-space(.)='Delete']"),
    )
  ).click();
  return text;
}
async function cleanup(id: "S079" | "S081", a: any, shot: Shot) {
  const ws = cfg.workspace;
  for (const folder of ["target", "sibling"])
    await prepare(a, [
      "venv",
      "--without-sysroot",
      "-t",
      a.compiler.name,
      "generic",
      folder,
    ]);
  const dir = cleanupTarget(ws),
    sibling = join(ws, "sibling");
  fs.writeFileSync(join(sibling, "protected.txt"), "other environment", {
    flag: "wx",
  });
  const tree = await openTree();
  a.before = await view(tree);
  need(
    matches(a.before, ["target", "sibling"]) &&
      a.before.active === "No Active Venv",
    "初始两个未激活环境未就绪",
  );
  a.siblingBefore = envManifest(sibling);
  a.targetBefore = envManifest(dir);
  await shot("before");
  const stale = id === "S079";
  const observe = async () => {
    await browser.driver.sleep(550);
    a.errors = await errors();
    a.initialMessages = await messages();
    a.target = fs.existsSync(dir);
    a.siblingAfter = envManifest(sibling);
    a.view = await view(tree);
    a.errors = [...new Set([...a.errors, ...(await errors())])];
    await shot("attempt");
  };
  if (stale) {
    // Only an inactive node has a remove button in the original UI.
    const old = await action(tree, "target", "Remove a Venv");
    a.backup = quarantine(ws);
    need(
      !fs.existsSync(dir) && a.targetBefore === envManifest(a.backup),
      "未确认在插件外移走目标环境",
    );
    try {
      await old.click();
    } catch (e) {
      if (e instanceof Error && e.name === "StaleElementReferenceError")
        throw new Blocked("移走目录即移除了旧节点，无法验证旧节点操作");
      throw e;
    }
    await observe();
  } else {
    a.permissions = [];
    await readOnlyTarget(ws, a.permissions, async () => {
      a.dialog = await confirmDeletion(tree, dir);
      await observe();
      if (a.target && fs.existsSync(join(dir, "bin", "ruyi-activate")))
        a.targetAfter = envManifest(dir);
    });
    need(
      a.permissions.every((p: any) => p.restored === p.mode),
      "未恢复原有权限",
    );
  }
  await browser.driver.actions().move({ x: 12, y: 12 }).perform();
  // Dismiss only by natural expiry; tell a stale notice from a new failure.
  const closed = await browser.driver
    .wait(async () => !(await errors()).length, 23000, "删除错误通知未关闭")
    .catch((e: Error) => {
      if (e.name !== "TimeoutError") throw e;
      return false;
    });
  a.firstRefresh = await refresh(tree);
  if (
    !stale &&
    a.target &&
    matches(a.firstRefresh, ["target", "sibling"]) &&
    fs.existsSync(join(dir, "bin", "ruyi-activate"))
  ) {
    a.retryDialog = await confirmDeletion(tree, cleanupTarget(ws));
    a.retryView = await view(tree);
  }
  a.again = await refresh(tree);
  a.finalMessages = await messages();
  a.repeat = !closed || (await errors()).length > 0;
  a.targetRemaining = fs.existsSync(dir);
  a.siblingFinal = envManifest(sibling);
  a.sibling =
    a.siblingBefore === a.siblingAfter && a.siblingBefore === a.siblingFinal;
  await shot("final");
  const faults = removalFaults(id, a, a.targetRemaining);
  if (!stale) {
    if (a.targetAfter !== a.targetBefore)
      faults.push("权限受限时环境内容发生变化");
    if (!a.retryDialog || !matches(a.retryView, ["sibling"]))
      faults.push("恢复权限后未通过选中节点完成清理");
  } else if (!a.targetRemaining) {
    // Independent second path: a previously active environment is moved
    // externally. Refresh using the visible toolbar, without forcing removal.
    need(
      fs.realpathSync(a.backup) === a.backup &&
        envManifest(a.backup) === a.targetBefore,
      "无法恢复隔离目标",
    );
    fs.renameSync(a.backup, dir);
    a.restored = await refresh(tree);
    need(matches(a.restored, ["target", "sibling"]), "无法准备活动节点检查");
    a.activated = await activate(tree, "target");
    await shot("active");
    a.activeBackup = quarantine(ws);
    a.activeRefresh = await refresh(tree);
    a.activeSibling = envManifest(sibling);
    await shot("active-missing");
    if (a.activeRefresh.active !== "No Active Venv")
      faults.push("插件外移走正在使用的环境后，刷新仍显示该环境处于激活状态");
    if (
      !matches(a.activeRefresh, ["sibling"]) ||
      a.activeSibling !== a.siblingBefore ||
      a.targetBefore !== envManifest(a.activeBackup)
    )
      faults.push("活动环境移走后树或文件与实际状态不符");
  }
  return faults;
}

export async function venvUI(id: string, a: any) {
  need(
    process.platform === "linux" &&
      process.arch === "x64" &&
      process.getuid?.() !== 0,
    "仅适用普通用户 Linux x86_64",
  );
  const root = checkRoots(
    id,
    process.env.TEST_RESOURCES,
    process.env.HOME,
    cfg,
  );
  localDirectory(root);
  localDirectory(cfg.workspace);
  need(fs.readdirSync(cfg.workspace).length === 0, "空工作区前置不成立");
  const shot: Shot = async (stage) => {
    const file = id + "-" + stage + ".png";
    fs.writeFileSync(
      join(cfg.out, file),
      await browser.driver.takeScreenshot(),
      { encoding: "base64", flag: "wx" },
    );
    (a.screens ??= []).push({ file, stage, at: Date.now() / 1000 });
  };
  a.prepared = [];
  a.initial = compilerState("toolchain-initial");
  need(
    !a.initial.installed && !a.initial.downloaded,
    "工具链已预装或缓存，无法进行独立复验",
  );
  if (id === "S074") {
    a.compiler = a.initial;
    a.faults = await coldCreate(a, root, shot);
  } else {
    await prepare(a, ["install", "toolchain/" + a.initial.name]);
    a.compiler = compilerState("toolchain-installed");
    need(
      a.compiler.installed && a.compiler.version === a.initial.version,
      "无法准备实际工具链",
    );
    if (id === "S075" || id === "S077" || id === "S078")
      a.faults = await discover(id, a, root, shot);
    else if (id === "S079" || id === "S081")
      a.faults = await cleanup(id, a, shot);
    else throw Error("不支持的虚拟环境场景");
  }
  assert.deepEqual(a.faults, [], a.faults.join("；"));
}
