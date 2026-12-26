import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { By } from "vscode-extension-tester";
import { query } from "../news";
import {
  browser,
  cfg,
  expand,
  notice,
  openPackages,
  pane,
  restartProfile,
  stable,
} from "../pages";
import { Blocked } from "../results";
import { roots } from "../sdk-evidence";
import { cancelChoice, closed, selectRepo } from "./menu-controls";
import { localDirectory } from "./venv-files";
import { indexProof } from "./repository-data";
import {
  catalogProof,
  checkConfig,
  checkPanel,
  checkPicker,
  checkRestart,
  checkSwitch,
  loaded,
  type Trace,
  type Change,
} from "./repository-judge";

function requireReady(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Blocked(why);
}
function offline() {
  const names = Object.keys(networkInterfaces());
  requireReady(
    names.length === 1 && names[0] === "lo",
    "X001 要求启动时已进入独立回环网络命名空间",
  );
  return names;
}
const hash = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
const repos = () =>
  query("repo", "list")
    .filter((r) => r.ty === "repoentry-v1")
    .sort((a, b) => a.id.localeCompare(b.id));
const packages = () =>
  query("list", "--name-contains", "").filter(
    (r) => r.ty === "pkglistoutput-v1",
  );
function calls(): Trace[] {
  return fs
    .readFileSync(cfg.calls, "utf8")
    .split("\n")
    .slice(0, -1)
    .filter(Boolean)
    .map((s) => JSON.parse(s))
    .filter(
      (c) =>
        c.binary === cfg.binary &&
        c.parent?.endsWith("/code") &&
        c.outage === false &&
        (c.args.includes("repo") ||
          (c.args[0] === "--porcelain" && c.args[1] === "list")),
    );
}

async function awaitList(offset: number, afterWrite: boolean) {
  return browser.driver
    .wait(() => {
      const log = calls().slice(offset);
      const start = afterWrite
        ? log.findIndex((c) => c.args[0] === "repo")
        : -1;
      return (
        (!afterWrite || start >= 0) &&
        log.slice(start + 1).some((c) => loaded(c.args))
      );
    }, 14000)
    .catch((err: Error) => {
      if (err.name !== "TimeoutError") throw err;
      return false;
    });
}

async function clickToggle(operation: "enable" | "disable") {
  const label = operation === "enable" ? "Enable" : "Disable";
  const elements = await browser.driver.findElements(
    By.css(".quick-input-widget .monaco-list-row"),
  );
  const matches = [];
  for (const row of elements) {
    if (
      (await row.isDisplayed()) &&
      (await row.isEnabled()) &&
      (await row.getAttribute("aria-disabled")) !== "true" &&
      (await row.getText()).trim() === label
    )
      matches.push(row);
  }
  assert.equal(matches.length, 1, "没有唯一可交互的仓库操作 " + label);
  await matches[0].click();
  await closed();
}

export async function repositoryUI(a: any) {
  const root = process.env.TEST_RESOURCES;
  requireReady(
    process.platform === "linux" &&
      process.arch === "x64" &&
      cfg.frontier?.key === "X001" &&
      cfg.backend === "real" &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.locale === "en",
    "X001 需 Linux x64、目标 VSIX 和 Ruyi 0.55.0 的真实后端",
  );
  requireReady(
    root &&
      /^\/tmp\/p0-[A-Za-z0-9]{6}$/.test(root) &&
      cfg.workspace === join(root, "workspace") &&
      cfg.binary === join(root, "bin/ruyi") &&
      cfg.profile === join(root, "settings"),
    "未取得本轮独立目录和真实 CLI",
  );
  const home = join(root, "home");
  for (const [k, p] of Object.entries({
    HOME: "",
    XDG_CACHE_HOME: ".cache",
    XDG_CONFIG_HOME: ".config",
    XDG_DATA_HOME: ".local/share",
    XDG_STATE_HOME: ".local/state",
  })) {
    requireReady(
      process.env[k] === localDirectory(join(home, p)),
      k + " 未隔离",
    );
  }
  a.scope =
    "本轮真实索引和逐文件相同的本地副本，整个 UI 会话仅回环。验证本地配置、重启持久化与离线缓存，不访问或切换线上生产镜像。";
  a.network = offline();
  a.steps = [];
  a.images = [];
  a.cli = [];
  const source = localDirectory(join(home, ".cache/ruyi/repos/ruyisdk"));
  const mirror = join(root, "xlocal");
  const config = join(home, ".config/ruyi/config.toml");
  const shot = async (name: string) => {
    const file = "X001-" + name + ".png";
    fs.writeFileSync(
      join(cfg.out, file),
      await browser.driver.takeScreenshot(),
      { encoding: "base64", flag: "wx" },
    );
    a.images.push(file);
  };
  const run = (...args: string[]) => {
    a.cli.push(["repo", ...args]);
    execFileSync(cfg.binary, ["repo", ...args], {
      cwd: cfg.workspace,
      encoding: "utf8",
      timeout: 30000,
      stdio: "pipe",
    });
  };
  requireReady(await awaitList(0, false), "初始会话没有真实插件列包调用");
  a.startup = calls();
  assert.ok(a.startup.some((c: Trace) => loaded(c.args) && c.exit === 0));
  const initial = (a.initial = {
    repos: repos(),
    ui: await stable((s) => !s.busy),
    catalog: catalogProof(packages()),
  });
  requireReady(
    !fs.lstatSync(mirror, { throwIfNoEntry: false }) &&
      initial.repos.length === 1 &&
      initial.repos[0].id === "ruyisdk" &&
      initial.repos[0].active === true &&
      !initial.repos[0].local_path &&
      !initial.repos[0].is_system &&
      initial.catalog.packages > 0,
    "需要只有官方仓库的全新 Ruyi 配置及已预热索引",
  );
  checkPanel(initial, initial, true);
  await shot("initial");
  a.index = indexProof(source);
  fs.cpSync(source, mirror, {
    recursive: true,
    verbatimSymlinks: true,
    force: false,
    errorOnExist: true,
  });
  a.copy = indexProof(mirror);
  assert.deepEqual(a.copy, a.index, "本地副本与预热索引内容不一致");

  try {
    run(
      "add",
      "xlocal",
      "--local",
      mirror,
      "--name",
      "X001 Local",
      "--priority",
      "11",
    );
    run("disable", "xlocal");
    const base = (a.setup = repos());
    const local = base.find((r: any) => r.id === "xlocal");
    requireReady(
      local &&
        local.active === false &&
        !local.remote &&
        local.local_path === mirror &&
        local.priority === 11 &&
        !local.is_system &&
        fs.realpathSync(config) === config,
      "未能准备禁用的本地索引与独立配置",
    );
    assert.deepEqual(
      base.find((r: any) => r.id === "ruyisdk"),
      initial.repos[0],
    );
    checkConfig(base, base, "ruyisdk");
    async function observe(
      stage: string,
      change: Change | null,
      active: string | null,
    ) {
      const offset = calls().length;
      const step: any = { stage, change, network: offline(), before: repos() };
      const previous = a.steps.at(-1)?.repos ?? base;
      a.steps.push(step);
      assert.deepEqual(
        step.before,
        previous,
        "两步之间真实仓库配置发生了额外变化",
      );
      try {
        if (!change) {
          await restartProfile();
          await openPackages();
          step.networkAfter = offline();
          assert.ok(
            await awaitList(offset, false),
            "重启后插件没有重新调用真实 CLI 列包",
          );
          step.reopened = repos();
          checkConfig(base, step.reopened, active);
        }
        const id = change?.[1] ?? "xlocal";
        const repo = (step.reopened ?? step.before).find(
          (r: any) => r.id === id,
        );
        assert.ok(repo);
        if (change) assert.equal(repo.active, change[0] === "disable");
        await selectRepo(id, stage, step, shot);
        checkPicker(step, repo);
        if (change) {
          await clickToggle(change[0]);
          const expected =
            "Repository " + id + " " + change[0] + "d successfully";
          await notice(
            new RegExp(
              "^(" +
                expected +
                "|Failed to " +
                change[0] +
                " repository " +
                id +
                ":)",
            ),
            step,
          );
          assert.equal(step.notices.at(-1), expected);
        } else await cancelChoice();
        if (change)
          assert.ok(
            await awaitList(offset, true),
            "修改后插件没有重新调用真实 CLI 列包",
          );
        step.ui = await stable((s) => !s.busy);
        await shot(stage + "-sidebar");
        step.session = hash((await browser.driver.getSession()).getId());
        step.repos = repos();
        step.config = hash(fs.readFileSync(config));
        step.catalog = catalogProof(packages());
        checkConfig(base, step.repos, active);
        checkPanel(initial, step, active !== null);
      } finally {
        step.calls = calls().slice(offset);
      }
      checkSwitch(step.calls, change);
      return step;
    }
    // Empty intervals distinguish a newly rendered copy from stale identical rows.
    await observe("official-off", ["disable", "ruyisdk"], null);
    const selected = await observe("local-on", ["enable", "xlocal"], "xlocal");
    const reboot = await observe("restarted", null, "xlocal");
    checkRestart(selected, reboot);
    const rows = packages();
    const labels = roots(reboot.ui);
    const sample = labels
      .map((group) => ({
        group,
        names: rows
          .filter((r) => r.category === group)
          .map((r) => r.name as string)
          .sort(),
      }))
      .filter((g) => g.names.length)
      .sort((x, y) => x.names.length - y.names.length)[0];
    assert.ok(sample, "未识别可见的真实软件包分类");
    await expand(sample.group);
    reboot.sample = { ...sample, visible: await stable((s) => !s.busy) };
    await shot("restarted-package");
    const observed = reboot.sample.visible;
    assert.ok(
      observed.rows.some(
        (x: string, i: number) =>
          observed.levels[i] === 2 && sample.names.includes(x),
      ),
      "重启后未出现真实本地索引内的软件包",
    );
    await (await pane.findItem(sample.group))!.collapse();
    await observe("local-off", ["disable", "xlocal"], null);
    await observe("official-on", ["enable", "ruyisdk"], "ruyisdk");
    a.finalIndex = indexProof(source);
    a.finalCopy = indexProof(mirror);
    assert.deepEqual(a.finalIndex, a.index);
    assert.deepEqual(a.finalCopy, a.index);
  } finally {
    // A fallback CLI cleanup is never part of a successful user switch.
    const cleanup: any = (a.cleanup = { before: repos(), emergency: false });
    if (cleanup.before.some((r: any) => r.id === "ruyisdk" && !r.active)) {
      cleanup.emergency = true;
      run("enable", "ruyisdk");
    }
    if (
      cleanup.before.some(
        (r: any) => r.id === "xlocal" && r.local_path === mirror,
      )
    )
      run("remove", "xlocal");
    cleanup.after = repos();
  }
  assert.equal(a.cleanup.emergency, false);
  assert.deepEqual(a.cleanup.after, initial.repos, "清理后真实配置未恢复");
}
