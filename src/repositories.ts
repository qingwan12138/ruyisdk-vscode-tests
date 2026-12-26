import { mirrorReady, roots, verifyRefresh } from "./sdk-evidence";
import { InputBox, Workbench, ActivityBar, Key } from "vscode-extension-tester";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  action,
  search,
  pane,
  expand,
  cfg,
  browser,
  stable,
  notice,
  visible,
} from "./pages";
import { query } from "./news";
import { Blocked } from "./results";
async function fill(text: string) {
  const box = await InputBox.create(16000);
  await box.setText(text);
  await box.confirm();
}
async function manage(operation: string) {
  await new Workbench().executeCommand("RuyiSDK: Manage Repositories");
  await visible(
    ".quick-input-widget input[placeholder*='repository to manage']",
  );
  await fill("ruyisdk");
  await browser.driver.wait(
    async () =>
      (
        await (await visible(".quick-input-widget .monaco-list")).getText()
      ).includes("Set Priority"),
    8000,
  );
  await fill(operation);
}
export async function repository(id: string, a: any) {
  const repo = () => query("repo", "list").find((r) => r.id === "ruyisdk");
  const original = repo();
  if (!original?.active) throw new Blocked("需要已启用的 ruyisdk 仓库");
  if (id === "PKG-02") {
    a.original = original.priority;
    try {
      await manage("Set Priority");
      await visible(".quick-input-widget .quick-input-message");
      await fill("17");
      await notice(/priority set to 17 successfully/, a);
      a.priority = repo().priority;
      assert.equal(a.priority, 17);
    } finally {
      execFileSync(cfg.binary, [
        "repo",
        "set-priority",
        "ruyisdk",
        String(a.original),
      ]);
      a.restored = repo().priority;
      assert.equal(a.restored, a.original);
    }
    return;
  }

  const packages = () =>
    query("list", "--name-contains", "")
      .filter((p) => p.ty === "pkglistoutput-v1")
      .map((p) => p.category + "/" + p.name)
      .sort();
  a.cliBefore = packages();
  if (!a.cliBefore.includes("board-util/wlink"))
    throw new Blocked("需要 wlink");
  a.originalRoots = roots(a.before);
  assert.ok(a.originalRoots.length > 0);
  try {
    await manage("Disable");
    await notice(/ruyisdk disabled successfully/, a);
    a.disabled = repo();
    assert.equal(a.disabled.active, false);
    a.cliDisabled = packages();
    if (a.cliDisabled.length)
      throw new Blocked("禁用后仍有可查询的软件包，无法验证唯一仓库");
    a.hidden = await stable((s) => !s.busy);
    assert.deepEqual(a.hidden.rows, [], "禁用唯一仓库后侧栏应为空");
  } finally {
    if (!repo().active) {
      await manage("Enable");
      await notice(/ruyisdk enabled successfully/, a);
    }
    assert.equal(repo().active, true);
  }
  a.cliEnabled = packages();
  a.enabled = await stable((s) => !s.busy);
  a.restoredRoots = roots(a.enabled);
  verifyRefresh(a);
}
export async function extract(a: any) {
  const root = cfg.workspace;
  const file = "rvv-autovec/test.c";
  assert.ok(!fs.existsSync(join(root, file)));
  const versions = query("list", "--name-contains", "ruyisdk-demo").find(
    (r) => r.name === "ruyisdk-demo",
  )?.vers;
  if (!versions?.length) throw new Blocked("需要 ruyisdk-demo");
  for (const option of ["current folder", "new subfolder"]) {
    if (option === "current folder") {
      const explorer = await new ActivityBar().getViewControl("Explorer");
      await explorer!.openView();
      const tree = await visible(
        ".part.sidebar .explorer-folders-view .monaco-list",
      );
      const rect = await tree.getRect();
      await browser.driver
        .actions()
        .move({ origin: tree, y: Math.floor(rect.height / 2) - 25 })
        .contextClick()
        .perform();
      const menu = await visible(".context-view .monaco-menu");
      a.menu = await menu.getText();
      assert.match(a.menu, /Extract RuyiSDK Package/);
      assert.equal(a.menu.split("\n")[0], "Extract RuyiSDK Package");
      await browser.driver.sleep(650);
      await browser.driver
        .actions()
        .sendKeys(Key.HOME)
        .sendKeys(Key.ENTER)
        .perform();
    } else
      await new Workbench().executeCommand("RuyiSDK: Extract RuyiSDK Package");
    await visible(
      ".quick-input-widget input[placeholder*='package version to extract']",
    );
    await fill("ruyisdk-demo");
    await visible(
      ".quick-input-widget input[placeholder*='extraction folder']",
    );
    await fill(option);
    await notice(
      option === "current folder"
        ? /Successfully extracted|failed to extract/
        : /Successfully extracted .* to .*\/ruyisdk-demo-|failed to extract/,
      a,
      undefined,
      60000,
    );
    assert.match(a.notices.at(-1), /Successfully extracted ruyisdk-demo/);

    const match = a.notices.at(-1).match(/ruyisdk-demo \(([^)]+)\) to (.+)$/);
    assert.ok(match && versions.some((v: any) => v.semver === match[1]));
    const dest =
      option === "current folder"
        ? root
        : join(root, "ruyisdk-demo-" + match[1]);
    assert.equal(match[2], dest);
    const source = join(dest, file);
    a[option] = {
      source,
      bytes: fs.existsSync(source) ? fs.statSync(source).size : 0,
    };
    assert.ok(a[option].bytes > 0);
    if (option === "new subfolder")
      assert.deepEqual(
        fs.readFileSync(source),
        fs.readFileSync(join(root, file)),
      );
  }
}

export async function mirrorInstall(a: any) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8", timeout: 30000 }).trim();
  const cli = (...args: string[]) =>
    execFileSync(cfg.binary, args, { timeout: 60000, encoding: "utf8" });
  const active = () => query("repo", "list").filter((r) => r.active);
  const base = join(process.env.XDG_CACHE_HOME!, "ruyi/repos");
  const source = join(base, "ruyisdk");
  const root = fs.mkdtempSync(join(cfg.workspace, "git-"));
  const bare = join(root, "index.git");
  git("clone", "--bare", source, bare);
  a.commit = git("-C", bare, "rev-parse", "main");
  const port = 19000 + (process.pid % 20000);
  const url = "git://127.0.0.1:" + port + "/index.git";
  const daemon = spawn(
    "git",
    [
      "daemon",
      "--listen=127.0.0.1",
      "--port=" + port,
      "--base-path=" + root,
      "--export-all",
      bare,
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const state = (a.daemon = {
    pid: daemon.pid,
    url,
    started: Date.now(),
    stderr: "",
    error: "",
    refs: "",
    lastProbe: "",
    ready: 0,
    exit: null as string | number | null,
  });
  daemon.stderr.on("data", (chunk) => {
    state.stderr = (state.stderr + chunk).slice(-2000);
  });
  daemon.on("error", (err) => {
    state.error = String(err);
  });
  daemon.on("exit", (code, signal) => {
    state.exit = code ?? signal;
  });
  try {
    await browser.driver.wait(
      () => {
        if (state.error) throw new Blocked(state.error);
        try {
          state.refs = git("ls-remote", url, "refs/heads/main");
        } catch (e) {
          state.lastProbe = String(e).slice(-500);
        }
        return mirrorReady(
          a.commit,
          state.refs,
          daemon.exitCode,
          daemon.signalCode,
        );
      },
      5000,
      "本地索引没有公布相同的 main 提交",
    );
    state.ready = Date.now();
    const spec = "board-util/wlink(==" + cfg.expected.versions.at(-1) + ")";
    async function refreshIndex() {
      const start = fs.readFileSync(cfg.calls, "utf8").length;
      await action("Update Package Manager Index");
      return await browser.driver.wait(
        () => {
          const calls = fs
            .readFileSync(cfg.calls, "utf8")
            .slice(start)
            .split("\n")
            .slice(0, -1)
            .filter(Boolean)
            .map((x) => JSON.parse(x));
          const i = calls.findIndex(
            (x) => x.args.includes("update") && x.exit === 0,
          );
          return i >= 0 &&
            calls
              .slice(i + 1)
              .some((x) => x.args.includes("list") && x.exit === 0)
            ? calls.map((x) => x.args)
            : false;
        },
        45000,
        "外部安装后未观察到插件成功更新索引并重新列包",
      );
    }
    async function install(key: string, repo: string) {
      const stage = (a[key] = { sources: active() } as any);
      assert.deepEqual(
        stage.sources.map((s: any) => s.id),
        [repo],
      );
      stage.output = cli("install", spec);
      stage.installed = query("list", "--name-contains", "wlink")
        .find((p) => p.name === "wlink")
        .vers.filter((v: any) => v.is_installed)
        .map((v: any) => v.semver);
      assert.deepEqual(stage.installed, [cfg.expected.versions.at(-1)]);
      // An external install does not invalidate the extension's package cache.
      stage.refresh = await refreshIndex();
      await action("Clear Package Search");
      await stable((s) => !s.message && s.rows.length > 0);
      stage.search = await search("wlink");
      assert.ok(
        stage.search.rows.includes("board-util"),
        "搜索 wlink 后未显示 board-util",
      );
      await expand("board-util");
      await stable((s) => s.rows.includes("wlink"));
      stage.label = await (await pane.findItem("wlink"))!.getText();
      assert.match(stage.label, /1\/\d+ installed/);
      fs.writeFileSync(
        join(cfg.out, key + ".png"),
        await browser.driver.takeScreenshot(),
        "base64",
      );
    }
    // The retry scenario may have installed wlink in the same disposable HOME.
    const installed = () =>
      query("list", "--name-contains", "wlink")
        .find((p) => p.name === "wlink")
        .vers.filter((v: any) => v.is_installed)
        .map((v: any) => v.semver);
    a.prior = installed();
    if (a.prior.length) cli("uninstall", "-y", "board-util/wlink");
    a.beforeInstall = installed();
    assert.deepEqual(a.beforeInstall, []);
    await install("official", "ruyisdk");
    cli("repo", "add", "mirror", url, "--branch", "main", "--priority", "11");
    try {
      cli("repo", "disable", "ruyisdk");
      a.switchRefresh = await refreshIndex();
      await notice(
        /Package index updated successfully|Failed to update package index/,
        a,
        undefined,
        45000,
      );
      assert.match(a.notices.at(-1), /updated successfully/);
      a.mirrorCommit = git("-C", join(base, "mirror"), "rev-parse", "HEAD");
      assert.equal(a.mirrorCommit, a.commit);
      await install("mirror", "mirror");
      assert.equal(a.mirror.sources[0].remote, url);
      assert.equal(a.official.label, a.mirror.label);
    } finally {
      cli("repo", "enable", "ruyisdk");
      cli("repo", "remove", "mirror");
    }
  } finally {
    if (daemon.exitCode === null && daemon.signalCode === null && daemon.pid) {
      const done = new Promise<void>((resolve) =>
        daemon.once("close", () => resolve()),
      );
      daemon.kill();
      await done;
    }
  }
}
