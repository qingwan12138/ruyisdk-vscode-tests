import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual as same } from "node:util";
import { By, Key } from "vscode-extension-tester";
import { browser, cfg, visible } from "../pages";
import { Blocked } from "../results";
import { need } from "../reach/judge";
import { query } from "../news";
import { exerciseProgram } from "./author";
import { envManifest, localDirectory } from "./venv-files";
import { menuFaults, paletteFaults, repoFaults } from "./menu-judge";
import {
  cancelChoice,
  cancelPriority,
  checkLanguage,
  chooseSeed,
  chooseVersion,
  closed,
  openSide,
  probe,
  selectRepo,
  type Capture,
} from "./menu-controls";

function prepareDisabled(root: string) {
  const dest = join(root, "testlocal");
  need(
    process.env.XDG_CACHE_HOME === root + "/home/.cache" &&
      process.env.XDG_CONFIG_HOME === root + "/home/.config" &&
      !fs.lstatSync(dest, { throwIfNoEntry: false }),
    "缺少隔离的仓库配置和缓存目录",
  );
  try {
    const index = localDirectory(join(root, "home/.cache/ruyi/repos/ruyisdk"));
    fs.cpSync(index, dest, {
      recursive: true,
      verbatimSymlinks: true,
      force: false,
      errorOnExist: true,
    });
    for (const args of [
      ["add", "testlocal", "--local", dest, "--name", "TestLocal"],
      ["disable", "testlocal"],
    ])
      execFileSync(cfg.binary, ["repo", ...args], {
        cwd: cfg.workspace,
        encoding: "utf8",
        timeout: 30000,
      });
  } catch (e) {
    throw new Blocked("未能在独立缓存副本上准备禁用仓库 " + String(e));
  }
}
function fingerprint() {
  const f = join(cfg.profile, "User/settings.json");
  const b = fs.readFileSync(f, "utf8");
  const obj = JSON.parse(b);
  const sum = (s: string) => createHash("sha256").update(s).digest("hex");
  return {
    at: Date.now(),
    bytes: sum(b),
    keys: Object.fromEntries(
      Object.keys(obj)
        .sort()
        .map((k) => [k, sum(JSON.stringify(obj[k]))]),
    ),
  };
}
async function awaitProfile(a: any) {
  a.startup = [fingerprint()];
  // First activation may finish writing VS Code's own profile while the
  // explorer and menus are already interactive. Retain both observations.
  await browser.driver.wait(
    async () => {
      const status = await visible(".part.statusbar", 4000);
      if (!(await status.getText()).includes("Ruyi 0.55.0")) return false;
      const calls = fs
        .readFileSync(cfg.calls, "utf8")
        .split("\n")
        .slice(0, -1)
        .map((t) => JSON.parse(t));
      return calls.some(
        (c) =>
          c.binary === cfg.binary &&
          c.parent?.endsWith("/code") &&
          c.args.includes("--version") &&
          c.exit === 0,
      );
    },
    30000,
    "尚未证实真实 Ruyi 已在状态栏完成初始化",
  );
  let last = fingerprint();
  a.startup.push(last);
  await browser.driver.wait(
    () => {
      const now = fingerprint();
      if (last.bytes !== now.bytes) {
        a.startup.push(now);
        last = now;
      }
      return now.at - last.at >= 2300;
    },
    12500,
    "初始配置持续变化，无法记录基准",
  );
  a.beforeSettings = fingerprint();
}
function config() {
  const sha = (f: string) =>
    fs.existsSync(f)
      ? createHash("sha256").update(fs.readFileSync(f)).digest("hex")
      : null;
  return {
    repos: query("repo", "list")
      .filter((r) => r.id)
      .sort((a, b) => a.id.localeCompare(b.id)),
    profile: sha(join(cfg.profile, "User/settings.json")),
    workspace: sha(join(cfg.workspace, ".vscode/settings.json")),
  };
}
function repoCalls() {
  return fs
    .readFileSync(cfg.calls, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((s) => JSON.parse(s))
    .filter(
      (r) =>
        r.binary === cfg.binary &&
        r.parent?.endsWith("/code") &&
        r.outage === false &&
        r.args.includes("repo"),
    );
}
function seed() {
  const dir = join(cfg.workspace, "seed");
  return fs.existsSync(join(dir, "bin/ruyi-activate"))
    ? envManifest(dir)
    : null;
}
const menu = ".context-view .monaco-menu";
async function rightClick(
  node: Awaited<ReturnType<typeof chooseSeed>>,
  stage: string,
  obs: any,
  shot: Capture,
) {
  await browser.driver
    .actions()
    .move({ origin: await node.findElement(By.css(".label-name")) })
    .contextClick()
    .perform();
  const context = await visible(menu, 3000).catch((e) => {
    if (e instanceof Error && e.name === "TimeoutError") return undefined;
    throw e;
  });
  obs.rightClick = context ? await context.getText() : null;
  await shot(stage + "-context");
  return context;
}
async function clean(a: any, shot: Capture) {
  const node = await chooseSeed(a);
  const ctx = await rightClick(node, "seed", (a.clean = {}), shot);
  if (ctx) {
    await browser.driver.actions().sendKeys(Key.ESCAPE).perform();
    await closed(menu);
  }
  // Both pinned releases contribute this action to inline@2, not a submenu.
  await browser.driver
    .actions()
    .move({ origin: await node.findElement(By.css(".label-name")) })
    .perform();
  const button = await browser.driver
    .wait(
      async () => {
        for (const el of await node.findElements(By.css(".action-label"))) {
          const title = await el.getAttribute("aria-label");
          if (
            /^(?:RuyiSDK: )?Remove a Venv$/.test(title ?? "") &&
            (await el.isDisplayed()) &&
            (await el.isEnabled()) &&
            (await el.getAttribute("aria-disabled")) !== "true"
          )
            return el;
        }
        return false;
      },
      5000,
      "等待 seed 环境上的合法行内入口",
    )
    .catch((e) => {
      if (e instanceof Error && e.name === "TimeoutError") return undefined;
      throw e;
    });
  a.clean.cancel = false;
  if (!button) return;
  a.clean.inline = await button.getAttribute("aria-label");
  await shot("seed-inline");
  await button.click();
  const dialog = await visible(".monaco-dialog-box");
  a.clean.dialog = await dialog.getText();
  await shot("seed-dialog");
  await (
    await dialog.findElement(
      By.xpath(".//*[@role='button' and normalize-space(.)='Cancel']"),
    )
  ).click();
  await closed(".monaco-dialog-box");
  a.clean.cancel =
    a.clean.dialog.includes("Delete the selected venv?") &&
    a.clean.dialog
      .split("\n")
      .some((s: string) => s.trim() === join(cfg.workspace, "seed"));
  a.clean.after = seed();
  a.clean.config = config();
}
function clipboard() {
  try {
    return execFileSync("xclip", ["-selection", "clipboard", "-out"], {
      encoding: "utf8",
      timeout: 2500,
      stdio: "pipe",
    });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw new Blocked("缺少 xclip");
    return "";
  }
}
async function copy(a: any, shot: Capture) {
  const node = await chooseVersion(a);
  const expected = a.pkg + "(" + a.version + ")";
  a.copy = { expected, copied: false, clipboard: "" };
  need(clipboard() !== expected, "复制前剪贴板已包含目标 ID，无法归因");
  const ctx = await rightClick(node, "pkg", a.copy, shot);
  if (!ctx) return;
  for (const el of await ctx.findElements(By.css(".action-label"))) {
    if (
      (await el.getText()).trim() !== "Copy Package ID" ||
      !(await el.isDisplayed()) ||
      !(await el.isEnabled())
    )
      continue;
    await el.click();
    await closed(menu);
    a.copy.copied = true;
    await browser.driver
      .wait(
        () => {
          const value = clipboard();
          a.copy.clipboard = /^[\w./+-]+\([\w.+-]+\)$/.test(value)
            ? value
            : "<未读取到软件包 ID>";
          return value === expected;
        },
        6000,
        "等待真实剪贴板更新",
      )
      .catch((e) => {
        if (!(e instanceof Error && e.name === "TimeoutError")) throw e;
      });
    return;
  }
  await browser.driver.actions().sendKeys(Key.ESCAPE).perform();
  await closed(menu);
}

export async function menuUI(id: "S007" | "S008", a: any) {
  const root = process.env.TEST_RESOURCES;
  need(
    root &&
      /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      process.env.HOME === root + "/home" &&
      cfg.workspace === root + "/workspace" &&
      cfg.profile === root + "/settings" &&
      cfg.binary === root + "/bin/ruyi" &&
      cfg.calls === root + "/trace/calls.jsonl" &&
      cfg.selected?.length === 1 &&
      cfg.selected[0].id === "P3-FRONT-" + id &&
      cfg.backend === "real" &&
      cfg.mode === "ui" &&
      !cfg.setupError,
    "命令与菜单场景需要独立真实后端",
  );
  localDirectory(root);
  localDirectory(cfg.workspace);
  const shot: Capture = async (stage) => {
    const file = id + "-" + stage + ".png";
    fs.writeFileSync(
      join(cfg.out, file),
      await browser.driver.takeScreenshot(),
      { encoding: "base64", flag: "wx" },
    );
    (a.screens ??= []).push({ stage, file, at: Date.now() / 1000 });
  };
  const capture = (step: string, n: number) =>
    shot("program-" + n + "-" + step);
  await checkLanguage(a);
  a.limit =
    "插件没有仓库树或持久的仓库选中态。通过管理仓库选择真实条目，退出二级 QuickPick 后检查面板，不宣称覆盖仓库右键。";
  a.seed = seed();
  need(a.seed, "未准备真实 seed 环境");
  if (id === "S008") prepareDisabled(root);
  if (id === "S007") await awaitProfile(a);
  a.before = config();
  need(
    a.before.repos.some((r: any) => r.id === "ruyisdk" && r.active === true),
    "缺少启用的 ruyisdk",
  );
  let opened = false;
  const side = async () => {
    if (!opened) {
      await openSide(a);
      opened = true;
    }
  };
  const finalState = (min: number) => {
    a.after = config();
    a.repoCalls = repoCalls();
    need(
      a.repoCalls.filter(
        (r: any) =>
          same(r.args, ["--porcelain", "repo", "list"]) && r.exit === 0,
      ).length >= min,
      "缺少真实插件读取仓库的 CLI 证据",
    );
    a.mutations = a.repoCalls
      .map((r: any) => r.args)
      .filter((args: string[]) => args[args.indexOf("repo") + 1] !== "list");
    a.seedAfter = seed();
  };
  if (id === "S007") {
    a.palette = {};
    a.baseline = cfg.version === "0.1.8";
    return exerciseProgram(
      id,
      a,
      {
        empty: async () => {
          const selected = await browser.driver.findElements(
            By.css(".part.sidebar [role=treeitem][aria-selected=true]"),
          );
          for (const node of selected)
            need(!(await node.isDisplayed()), "打开面板前已有侧栏选中项");
          await shot("empty");
          await probe("empty", a.palette, shot);
        },
        repo: async () => {
          await selectRepo("ruyisdk", "repo", (a.repo = {}), shot);
          await cancelChoice();
          await probe("repo", a.palette, shot);
        },
        pkg: async () => {
          await side();
          await chooseVersion(a);
          await shot("selected-pkg");
          await probe("pkg", a.palette, shot);
        },
        venv: async () => {
          await side();
          await chooseSeed(a);
          await shot("selected-seed");
          await probe("venv", a.palette, shot);
        },
        verify: async () => {
          finalState(1);
          a.afterSettings = fingerprint();
          a.faults = paletteFaults(a.palette, cfg.locale, a.baseline);
          if (
            a.seedAfter !== a.seed ||
            !same(a.before, a.after) ||
            a.mutations.length
          )
            a.faults.push("面板探索更改了配置或环境");
          assert.deepEqual(a.faults, [], a.faults.join("；"));
        },
      },
      capture,
    );
  }
  a.limit +=
    "清理只提供行内按钮。移除、启用、禁用点击即写入，因此记录可用入口，进入优先级输入后取消。";
  need(
    a.before.repos.some(
      (r: any) =>
        r.id === "testlocal" &&
        r.local_path === join(root, "testlocal") &&
        r.active === false,
    ),
    "缺少已禁用的本地副本",
  );
  const repo = async (active: boolean) => {
    const stage = active ? "repoEnabled" : "repoDisabled";
    const r = (a[stage] = { active } as any);
    await selectRepo(active ? "ruyisdk" : "testlocal", stage, r, shot);
    r.priorityCancelled = await cancelPriority(stage, r, shot);
    r.after = config();
    r.unchanged = same(a.before, r.after);
  };
  await exerciseProgram(
    id,
    a,
    {
      repoEnabled: () => repo(true),
      repoDisabled: () => repo(false),
      clean: async () => {
        await side();
        await clean(a, shot);
      },
      copy: async () => {
        await side();
        await copy(a, shot);
      },
      verify: async () => {
        finalState(2);
        a.faults = [
          ...repoFaults(a.repoEnabled),
          ...repoFaults(a.repoDisabled),
          ...menuFaults({
            pkg: a.pkg,
            version: a.version,
            clipboard: a.copy.clipboard,
            copied: a.copy.copied,
            cancel: a.clean.cancel,
            seed: a.clean.after === a.seed && a.seedAfter === a.seed,
            unchanged:
              same(a.before, a.after) && same(a.before, a.clean.config),
            mutations: a.mutations,
          }),
        ];
        assert.deepEqual(a.faults, [], a.faults.join("；"));
      },
    },
    capture,
  );
}
