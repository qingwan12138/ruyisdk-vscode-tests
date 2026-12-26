import { palette, localRepo, conflict, board } from "./betaIssues";
import { downloadTarget } from "./downloadTarget";
import { execFileSync } from "node:child_process";
import { TransferWatch, maxTransferMs } from "./transferWatch";
import { editorText, offlineTarget, verifyOfflineInstall } from "./offline";
import { verifyProgress } from "./sdk-evidence";
import { walkthrough } from "./walkthrough";
import { networkInterfaces } from "node:os";
import {
  EditorView,
  TextEditor,
  Key,
  By,
  InputBox,
  Workbench,
} from "vscode-extension-tester";
import { multiVersionToolchain } from "./ruyi";
import { issueRoute } from "./issueRoute";
import assert from "node:assert/strict";
import fs from "node:fs";
import { dirname, join } from "node:path";
import {
  action,
  browser,
  cfg,
  expand,
  frame,
  notice,
  pane,
  search,
  stable,
  visible,
} from "./pages";
import { Blocked } from "./results";
import { repository, extract, mirrorInstall } from "./repositories";
import { venv } from "./venv";
import { news, query } from "./news";

async function details(a: any, pattern: RegExp, token: string) {
  await notice(
    pattern,
    a,
    token === "Build system detection rules" ? "View Example" : "View Details",
  );
  let previous = "";
  await browser.driver.wait(
    async () => {
      a.text = await browser.driver.executeScript<string>(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            ".editor-instance .monaco-editor .view-lines",
          ),
        )
          .filter(
            (el) =>
              el.checkVisibility() && el.getBoundingClientRect().height > 0,
          )
          .map((el) => el.innerText)
          .join("\n")
          .replaceAll("\u00a0", " "),
      );
      if (a.text && a.text === previous) return true;
      previous = a.text;
      return false;
    },
    8000,
    "未获得稳定的详情正文",
    500,
  );
  assert.ok(a.text.includes(token));
}

// ExTester can see the toast while VS Code is still replacing the progress
// notification. Only click once the actual button is stable and unobstructed.
async function failureDetails(a: any, op: "install" | "update") {
  const driver = browser.driver;
  const failure =
    op === "update"
      ? /Failed to update package index/
      : /Failed to install package/;
  await notice(
    op === "install"
      ? /Failed to install package|Successfully installed/
      : failure,
    a,
    undefined,
    op === "install" ? 65000 : 30000,
  );
  assert.match(a.notices.at(-1), failure);
  let previous = "",
    since = 0;
  a.detailsTarget = [];
  const button = await driver.wait(
    async () => {
      try {
        for (const n of await new Workbench().getNotifications()) {
          if (!failure.test(await n.getMessage())) continue;
          for (const action of await n.getActions()) {
            if ((await action.getTitle()) !== "View Details") continue;
            const sample = await driver.executeScript<{
              rect: number[];
              ready: boolean;
            }>((el: HTMLElement) => {
              const b = el.getBoundingClientRect();
              const target = document.elementFromPoint(
                b.x + b.width / 2,
                b.y + b.height / 2,
              );
              return {
                rect: [b.x, b.y, b.width, b.height],
                ready:
                  document.hasFocus() &&
                  b.width > 0 &&
                  b.height > 0 &&
                  el.contains(target) &&
                  el.getAttribute("aria-disabled") !== "true",
              };
            }, action);
            const key = JSON.stringify([await action.getId(), sample.rect]);
            if (a.detailsTarget.length < 60) a.detailsTarget.push(sample);
            if (!sample.ready) continue;
            if (previous !== key) {
              previous = key;
              since = Date.now();
            }
            return Date.now() - since >= 300 ? action : false;
          }
        }
      } catch (error) {
        if (!(
          error instanceof Error && error.name === "StaleElementReferenceError"
        ))
          throw error;
      }
      previous = "";
      return false;
    },
    10000,
    "View Details 按钮未稳定显示或被遮挡",
    100,
  );
  if (!button) throw Error("未定位到 View Details");
  // A WebDriver click response alone does not establish delivery to this button.
  await driver.executeScript((el: HTMLElement) => {
    const w = window as any;
    w.__detailsClick = false;
    el.addEventListener(
      "click",
      (e) => {
        w.__detailsClick = e.isTrusted;
      },
      { capture: true, once: true },
    );
  }, button);
  try {
    await button.click();
    a.detailsClicked = await driver.executeScript(
      () => (window as any).__detailsClick,
    );
    if (!a.detailsClicked)
      throw Error("View Details 未收到 WebDriver 原生点击");
  } finally {
    await driver.executeScript(() => {
      delete (window as any).__detailsClick;
    });
  }
  await compareError(a, op);
}

async function compareError(a: any, op: string) {
  await visible(".editor-instance .monaco-editor .view-lines");
  const stderr = fs.readFileSync(join(cfg.out, op + ".stderr"), "utf8").trim();
  a.details = (await new TextEditor().getText()).trim();
  assert.ok(stderr.length > 0);
  assert.equal(
    a.details.replaceAll("\r\n", "\n"),
    op === "install" ? editorText(stderr) : stderr.replaceAll("\r\n", "\n"),
  );
}

async function install(id: string, a: any) {
  const real = cfg.backend === "real",
    transfer = ["SDK-DOWNLOAD", "PKG-312", "PKG-313", "P3-RECOVER"].includes(
      id,
    ),
    desc = id === "BUILD-DESC" || transfer;
  const offline = id === "PKG-03" && cfg.mode === "offline";
  const mac = id === "PKG-MAC";
  if (mac && (process.platform !== "darwin" || process.arch !== "arm64"))
    throw new Blocked("需要 macOS ARM64");
  const selected =
    transfer || (offline && process.arch === "arm64")
      ? downloadTarget(
          ["emulator", "toolchain"].flatMap((category) =>
            query("list", "--category-is", category),
          ),
          process.arch,
        )
      : undefined;
  if (selected) a.downloadTarget = selected;
  if (offline && selected) a.offlineTarget = selected;
  const name =
    selected?.name ??
    (mac
      ? "gnu-ruyisdk"
      : offline
        ? "qemu-system-riscv-upstream"
        : desc
          ? "gnu-plct"
          : real
            ? "wlink"
            : "gcc-upstream");
  const group =
    selected?.category ??
    (offline ? "emulator" : name === "wlink" ? "board-util" : "toolchain");
  const latest =
    mac || id === "BUILD-DESC"
      ? query("list", "--name-contains", name)
          .find((r) => r.name === name)
          ?.vers.find((v: any) => v.remarks.includes("latest"))
      : undefined;
  const version =
    selected?.version ??
    (offline
      ? (a.offlineTarget = offlineTarget(
          query("list", "--name-contains", name),
        )).version
      : mac || desc
        ? latest?.semver
        : real
          ? cfg.expected.versions.at(-1)
          : "13.2.0");
  if (!version) throw new Blocked("未找到版本 " + name);
  if (mac) {
    a.target = name;
    a.before = query("list", "--name-contains", name)
      .find((r) => r.name === name)
      ?.vers.filter((v: any) => v.is_installed);
    assert.deepEqual(a.before, []);
  }
  a.search = await search(name);
  assert.ok(a.search.rows.includes(group));
  await expand(group);
  await stable((s) => s.rows.includes(group));
  await expand(name);
  a.tree = await stable((s) => s.rows.includes(name));
  assert.ok(a.tree.rows.includes(version));
  const item = await pane.findItem(version);
  if (!item) throw Error("缺少版本行");
  if (desc || id === "BUILD-01" || id === "SDK-07" || id === "SDK-07-CURL") {
    await browser.driver
      .actions()
      .move({
        origin: await item.findElement(By.css(".label-name")),
        duration: 450,
      })
      .perform();
    await item.click();
    const modifier = process.platform === "darwin" ? Key.META : Key.CONTROL;
    await browser.driver
      .actions()
      .keyDown(modifier)
      .sendKeys("k")
      .sendKeys("i")
      .keyUp(modifier)
      .perform();
    a.tip = await browser.driver.wait(
      async () => {
        const text = await browser.driver.executeScript<string>(() =>
          Array.from(
            document.querySelectorAll<HTMLElement>(
              ".monaco-hover,.monaco-hover-content,.workbench-hover",
            ),
          )
            .map((el) => el.innerText)
            .join(" ")
            .trim(),
        );
        return text || false;
      },
      5000,
      "未检测到悬浮层",
    );
    if (desc) {
      a.description = selected?.description ?? latest.pm?.metadata?.desc;
      if (!a.description) throw new Blocked("真实索引缺少描述");
      assert.ok(a.tip.includes("Description: " + a.description));
      if (!transfer) return;
      a.indexBytes = selected!.bytes;
      a.expectedTotal = a.tip.match(/Download size: ([0-9.]+ [KMGT]iB)/)?.[1];
      assert.ok(a.expectedTotal && a.indexBytes > 0);
      await browser.driver.actions().sendKeys(Key.ESCAPE).perform();
    } else {
      assert.ok(a.tip.includes("Description: Fixture GNU compiler"));
      assert.ok(a.tip.includes("Download size: 1.99 MiB"));
      if (id === "BUILD-01") return;
      await browser.driver.actions().sendKeys(Key.ESCAPE).perform();
      a.indexBytes = query("list", "--name-contains", name)
        .find((r) => r.name === name)
        ?.vers.find((v: any) => v.semver === version)?.download_size_host_bytes;
      assert.equal(a.indexBytes, 2086666);
      a.expectedTotal = (a.indexBytes / 1048576).toFixed(2) + " MiB";
      assert.equal(a.expectedTotal, "1.99 MiB");
      fs.writeFileSync(
        join(dirname(cfg.ruyi), "progress"),
        id === "SDK-07" ? "auto" : "curl",
      );
    }
  }
  const button = await item.getActionButton("Install Package");
  if (!button) throw Error("未定位到安装按钮");
  const stderrFile = join(cfg.out, "install.stderr");
  if (transfer && fs.existsSync(stderrFile))
    fs.renameSync(stderrFile, join(cfg.out, "before-download.stderr"));
  if (id === "PKG-313") a.beforeButton = await button.getAttribute("outerHTML");
  await button.click();
  await notice(/Install .*\?/, a, "Install");
  if (id === "P3-RECOVER")
    return (await import("./explore/recover.js")).recover(
      a,
      selected!,
      details,
    );
  if (id === "PKG-312" || id === "PKG-313") {
    const watch = new TransferWatch();
    const start = performance.now();
    await browser.driver.wait(
      () => {
        watch.poll(stderrFile, performance.now() - start);
        if (watch.total && watch.bytes >= watch.total)
          throw new Blocked("未捕获到真实下载中的窗口");
        return watch.total && watch.bytes > 0;
      },
      180000,
      "等待真实下载字节增长",
      200,
    );
    a.activeBytes = [watch.bytes, watch.total];
  }
  if (id === "PKG-312") {
    await notice(/Installing|Starting installation/i, a, "Cancel", 12000);
    await notice(
      /Failed to install package|Successfully installed|cancell?ed/i,
      a,
    );
    const outcome = a.notices.at(-1);
    await fs.promises.writeFile(
      join(cfg.out, "cancel.png"),
      await browser.driver.takeScreenshot(),
      "base64",
    );
    if (/Failed to install/.test(outcome)) {
      await details(a, /Failed to install package/, "Command cancelled");
      assert.fail("#312 主动取消显示安装失败");
    }
    assert.match(outcome, /cancell?ed/i);
    a.after = query("list", "--name-contains", name)
      .find((r) => r.name === name)
      ?.vers.filter((v: any) => v.is_installed);
    assert.deepEqual(a.after, []);
    return;
  }
  if (id === "PKG-313") {
    await notice(/Installing|Starting installation/i, a);
    const row = await pane.findItem(version);
    if (!row) throw new Blocked("安装中未定位版本行");
    await browser.driver.actions().move({ origin: row }).perform();
    a.during = await row.getAttribute("outerHTML");
    fs.writeFileSync(
      join(cfg.out, "during.png"),
      await browser.driver.takeScreenshot(),
      "base64",
    );
    if (!a.during.includes(version)) throw Error("采样时版本行已变化");
    const installAction = await row.getActionButton("Install Package");
    a.action = await installAction?.getAttribute("outerHTML");
    a.busy =
      !installAction ||
      /installing|codicon-loading|codicon-modifier-spin|aria-busy="true"/i.test(
        a.during,
      ) ||
      /aria-disabled="true"/.test(a.action ?? "");
    a.stillRunning = false;
    for (const n of await new Workbench().getNotifications()) {
      const text = await n.getMessage();
      if (
        text.includes(name) &&
        /Installing|Starting installation|Downloaded/i.test(text)
      )
        a.stillRunning = true;
    }
  }
  if (id === "BETA-CANCEL") {
    const dir = dirname(cfg.ruyi);
    const pidFile = join(dir, "install.pid");
    await browser.driver.wait(() => fs.existsSync(pidFile), 10000);
    a.pid = Number(fs.readFileSync(pidFile, "utf8"));
    const alive = () => fs.existsSync("/proc/" + a.pid);
    assert.ok(alive());
    fs.writeFileSync(
      join(cfg.out, "before-cancel.png"),
      await browser.driver.takeScreenshot(),
      "base64",
    );
    await notice(/Installing|Starting installation/i, a, "Cancel", 8000);
    const start = Date.now();
    while (alive() && Date.now() - start < 10000)
      await browser.driver.sleep(200);
    a.elapsedMs = Date.now() - start;
    a.stopped = !alive();
    console.log(
      "BETA-CANCEL",
      JSON.stringify({ pid: a.pid, stopped: a.stopped, ms: a.elapsedMs }),
    );
    assert.ok(
      a.stopped && !fs.existsSync(join(dir, "expired")),
      "安装进程未在取消后退出",
    );
    return;
  }
  if (transfer) {
    a.progress = [];
    a.messages = [];
    const watch = new TransferWatch();
    a.transfer = watch;
    const started = performance.now();
    const finish = await browser.driver.wait(
      async () => {
        for (const n of await new Workbench().getNotifications()) {
          let text: string;
          try {
            text = await n.getMessage();
            if (text.includes(name) && a.messages.at(-1) !== text) {
              a.messages.push(text);
              if (a.messages.length === 1)
                fs.writeFileSync(
                  join(cfg.out, "install-start.png"),
                  await browser.driver.takeScreenshot(),
                  "base64",
                );
            }
          } catch (e) {
            if (e instanceof Error && e.name === "StaleElementReferenceError")
              continue;
            throw e;
          }
          if (
            /Successfully installed|Failed to install package/.test(text) &&
            text.includes(name)
          )
            return text;
          if (
            /Downloaded .* of /.test(text) &&
            text.includes(name) &&
            text !== a.progress.at(-1)
          ) {
            a.progress.push(text);
            if (a.progress.length === 1)
              fs.writeFileSync(
                join(cfg.out, "real-progress.png"),
                await browser.driver.takeScreenshot(),
                "base64",
              );
          }
        }
        watch.poll(stderrFile, Math.round(performance.now() - started));
        return false;
      },
      maxTransferMs + 5000,
      "等待真实下载完成",
    );
    a.notices.push(finish);
    fs.copyFileSync(
      join(cfg.out, "install.stderr"),
      join(cfg.out, "download.stderr"),
    );
    if (!String(finish).includes("Successfully installed"))
      throw new Blocked("下载失败，检查 download.stderr");
    assert.ok(String(finish).includes(version));
    a.installed = query("list", "--name-contains", name)
      .find((r) => r.name === name && r.category === group)
      .vers.filter((v: any) => v.is_installed)
      .map((v: any) => v.semver);
    assert.deepEqual(a.installed, [version]);
    await stable((s) => s.rows.includes(name));
    a.label = await (await pane.findItem(name))!.getText();
    assert.match(a.label, /1\/\d+ installed/);
    if (id === "PKG-313") {
      if (!a.stillRunning) throw new Blocked("没有观测到安装中通知");
      assert.ok(a.busy, "#313 安装中仍显示可用安装按钮");
      return;
    }
    a.rawProgress = fs
      .readFileSync(join(cfg.out, "download.stderr"), "utf8")
      .split(/\r?\n/)
      .filter((s) => s.includes('"downloadprogress-v1"'))
      .map((s) => JSON.parse(s))
      .map((r) => [r.progress_bytes, r.total_bytes]);
    assert.ok(a.progress.length, "无可见下载进度");
    a.totals = [
      ...new Set(
        a.progress.map((s: string) => s.match(/ of ([0-9.]+ [KMGT]iB)/)?.[1]),
      ),
    ];
    assert.deepEqual(a.totals, [a.expectedTotal]);
    return;
  }
  if (id === "SDK-07" || id === "SDK-07-CURL") {
    const legacy = id === "SDK-07-CURL";
    const protocolFile = join(dirname(cfg.ruyi), "install-protocol.json");
    await browser.driver.wait(
      () => fs.existsSync(protocolFile),
      10000,
      "未记录安装协议",
    );
    const install = JSON.parse(fs.readFileSync(protocolFile, "utf8"));
    a.installArgs = install.args;
    a.protocol = install.protocol;
    if (legacy) assert.equal(a.protocol, "curl");
    a.progress = [];
    for (const [i, current] of (legacy
      ? ["972 KiB"]
      : ["512 KiB", "1 MiB"]
    ).entries()) {
      await notice(
        i === 0
          ? /Downloaded .* of |Failed to install package/
          : /Downloaded 1 MiB of |Failed to install package/,
        a,
      );
      const msg = a.notices.at(-1);
      a.progress.push(msg);
      fs.writeFileSync(
        join(cfg.out, id + "-progress-" + i + ".png"),
        await browser.driver.takeScreenshot(),
        "base64",
      );
      if (legacy)
        assert.ok(msg.includes("Downloaded " + current + " of 1.9 MiB ("), msg);
      else assert.ok(msg.includes("Downloaded " + current + " of "), msg);
    }
    await details(a, /Failed to install package/, "FIXTURE_INSTALL_FAILURE");
    if (legacy) a.reproduced = "#270";
    else {
      const events = fs.readFileSync(
        join(dirname(cfg.ruyi), "progress.jsonl"),
        "utf8",
      );
      fs.writeFileSync(join(cfg.out, "progress.jsonl"), events);
      a.events = events
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s));
      a.totals = a.progress.map(
        (msg: string) => msg.match(/ of ([0-9.]+ [KMGT]iB)\s+\(/)?.[1],
      );
      verifyProgress(a);
    }
    return;
  }
  if (id === "PKG-03") {
    await failureDetails(a, "install");
    assert.match(
      a.details,
      /resolve|connect|network|curl:|unreachable|failed to fetch|all source URLs have failed/i,
    );
    const after = query("list", "--name-contains", name).find(
      (r) => r.name === name && r.category === group,
    );
    assert.ok(after, "失败后 CLI 仍应列出目标包");
    a.versions = after.vers.map((v: any) => v.is_installed);
    if (offline) {
      a.installCalls = fs
        .readFileSync(cfg.calls, "utf8")
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s))
        .filter((c) => c.args.includes("install"));
      verifyOfflineInstall(
        a.offlineTarget,
        a.installCalls,
        cfg.binary,
        after.vers,
      );
    }
    assert.ok(a.versions.length && a.versions.every((v: boolean) => !v));
    return;
  }
  if (!real)
    return details(a, /Failed to install package/, "FIXTURE_INSTALL_FAILURE");
  await notice(
    /Successfully installed|Failed to install package/,
    a,
    undefined,
    mac ? 720000 : 70000,
  );
  if (!a.notices.at(-1).includes("Successfully installed"))
    throw new Blocked("真实安装未成功，检查网络和 stderr");
  assert.ok(a.notices.at(-1).includes(version));
  a.installed = query("list", "--name-contains", name)
    .find((x) => x.name === name)
    .vers.filter((v: any) => v.is_installed)
    .map((v: any) => v.semver);
  assert.deepEqual(a.installed, [version]);
  await stable((s) => s.rows.includes(name));
  a.label = await (await pane.findItem(name))!.getText();
  assert.match(a.label, /1\/\d+ installed/);
  if (mac) {
    assert.ok(a.notices.at(-1).includes(name));
    a.uninstall = execFileSync(
      cfg.binary,
      ["uninstall", "-y", group + "/" + name],
      { encoding: "utf8", timeout: 60000 },
    );
    a.after = query("list", "--name-contains", name)
      .find((r) => r.name === name)
      ?.vers.filter((v: any) => v.is_installed);
    assert.deepEqual(a.after, []);
  }
}

export async function exercise(id: string, a: any) {
  const target = cfg.selected.find((c: any) => c.id === id);
  if (target.backend && target.backend !== cfg.backend)
    throw new Blocked("需要后端 " + target.backend);
  if (cfg.mode === "offline") {
    a.interfaces = Object.keys(networkInterfaces());
    a.uid = process.getuid!();
    assert.ok(a.uid > 0);
    assert.deepEqual(a.interfaces, ["lo"]);
  }
  const wb = new Workbench();
  if (id.startsWith("NEWS-")) return news(id, a);
  const route = issueRoute(id);
  if (route === "palette") return palette(a);
  if (route === "install") return install(id, a);
  switch (id) {
    case "PKG-02":
    case "SDK-03":
      return repository(id, a);
    case "BUILD-05":
      return extract(a);
    case "PKG-ABORT": {
      a.search = await search("qemu");
      assert.ok(a.search.rows.includes("emulator"));
      await action("Search Packages");
      const box = await InputBox.create(10000);
      await box.setText("not-the-original");
      assert.equal(await box.getText(), "not-the-original");
      await box.cancel();
      a.after = await stable((s) => !s.busy);
      assert.deepEqual(a.after.rows, a.search.rows);
      assert.equal(a.after.message, a.search.message);
      await action("Search Packages");
      const reopened = await InputBox.create(10000);
      try {
        a.prefill = await reopened.getText();
      } finally {
        await reopened.cancel();
      }
      assert.equal(a.prefill, "qemu");
      return;
    }
    case "PKG-LITERAL":
    case "SDK-10":
    case "PKG-CLEAR": {
      const literal = id === "PKG-LITERAL";
      const clear = literal || id === "PKG-CLEAR";
      const q = literal
        ? "QeMu.*[X]"
        : clear
          ? "zz-no-such-package-449231"
          : "ABC";
      a.search = await search(literal ? "  " + q + "  " : q);
      if (clear) {
        assert.deepEqual(a.search.rows, []);
        assert.equal(
          a.search.message,
          "Searching '" + q + "': No results found.",
        );
        await action("Clear Package Search");
        a.cleared = await stable((s) => !s.message);
        assert.deepEqual(a.cleared.rows, a.before.rows);
      }
      await action("Search Packages");
      const box = await InputBox.create(10000);
      try {
        a.prefill = await box.getText();
      } finally {
        await box.cancel();
      }
      assert.equal(a.prefill, clear ? "" : q);
      assert.ok(a.search.message.includes("'" + q + "'"));
      return;
    }
    case "SDK-08": {
      // The news editor retains another iframe. ExTester may otherwise bind to it while Home is opening.
      const editors = new EditorView();
      a.tabs = await editors.getOpenEditorTitles();
      if (a.tabs.includes("Ruyi News Cards"))
        await editors.closeEditor("Ruyi News Cards");
      // Extension Home may win startup before VS Code opens its
      // welcome editor. Establish the manual case's starting page, without
      // selecting the extension guide or repeating a failed Home click.
      if (cfg.welcomeStartup || process.env.SDK08_PREPARE_WELCOME === "1") {
        await wb.executeCommand("Help: Welcome");
        await visible(
          ".gettingStarted.showDetails,.gettingStarted.showCategories",
        );
        a.welcomeTabs = await editors.getOpenEditorTitles();
        a.startCategory = await browser.driver.executeScript(() =>
          Array.from(
            document.querySelectorAll<HTMLElement>(
              ".gettingStarted.showDetails h2[x-category-title-for]",
            ),
          )
            .filter((el) => el.offsetWidth && el.offsetHeight)
            .map((el) => el.getAttribute("x-category-title-for")),
        );
        assert.ok(
          !a.startCategory.some((id: string) => /#ruyi\.welcome$/i.test(id)),
          "起始页已显示 RuyiSDK 引导，不能证明首页导航",
        );
        fs.writeFileSync(
          join(cfg.out, "home-start.png"),
          await browser.driver.takeScreenshot(),
          "base64",
        );
      }
      a.navigation = [];
      const openGuide = async (key: string) => {
        const event = { key, opened: Date.now(), clicked: 0, verified: 0 };
        a.navigation.push(event);
        await wb.executeCommand("RuyiSDK: Show Home Page");
        await browser.driver.wait(
          async () =>
            (await (await visible(".tab.active")).getText()).trim() ===
            "RuyiSDK",
          12000,
          "等待首页成为活动编辑器",
        );
        await frame(async () => {
          event.clicked = Date.now();
          await (await visible("button[onclick*=openWalkthrough]")).click();
        });
        try {
          await walkthrough(a, key);
          event.verified = Date.now();
        } finally {
          fs.writeFileSync(
            join(cfg.out, "home-" + key + ".png"),
            await browser.driver.takeScreenshot(),
            "base64",
          );
        }
      };
      await openGuide("first");
      await openGuide("second");
      return;
    }
    case "SDK-04":
      await wb.executeCommand("RuyiSDK: Show Home Page");
      a.body = await frame(async () => (await visible("body")).getText());
      assert.match(a.body, /Welcome to RuyiSDK/);
      assert.match(a.body, /Browse Package/);
      return;
    case "BUILD-04":
      await wb.executeCommand("RuyiSDK: Build Project");
      await details(
        a,
        /No supported build system/,
        "Build system detection rules",
      );
      assert.equal(a.severity, "warning");
      return;
    case "SDK-05":
      return mirrorInstall(a);
    case "PKG-RETRY": {
      const marker = join(cfg.out, "deny-download");
      fs.writeFileSync(marker, "");
      a.offline = {};
      try {
        await install("PKG-03", a.offline);
        assert.match(a.offline.details, /proxy|127\.0\.0\.1/i);
        fs.copyFileSync(
          join(cfg.out, "install.stderr"),
          join(cfg.out, "retry.stderr"),
        );
        fs.writeFileSync(
          join(cfg.out, "retry.png"),
          await browser.driver.takeScreenshot(),
          "base64",
        );
      } finally {
        fs.rmSync(marker, { force: true });
      }
      await action("Clear Package Search");
      await stable((s) => !s.message && s.rows.length > 0);
      await install("PKG-04", a);
      a.attempts = fs
        .readFileSync(cfg.calls, "utf8")
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s))
        .filter((c) => c.args.includes("install"));
      assert.equal(a.attempts.length, 2);
      const [first, second] = a.attempts;
      assert.deepEqual(first.args, second.args);
      assert.ok(
        first.outage && first.exit !== 0 && !second.outage && second.exit === 0,
      );
      return;
    }
    case "OFFLINE-UPDATE":
      await action("Update Package Manager Index");
      return failureDetails(a, "update");
    case "BUILD-DESC":
      return install(id, a);
    case "SDK-09": {
      const marker = join(dirname(cfg.ruyi), "fail-update");
      fs.writeFileSync(marker, "");
      try {
        await action("Update Package Manager Index");
        await details(
          a,
          /Failed to update package index/,
          "FIXTURE_UPDATE_FAILURE",
        );
      } finally {
        fs.rmSync(marker);
      }
      return;
    }
    case "BETA-EMPTY": {
      if (cfg.backend !== "fixture") throw new Blocked("需要固定索引");
      const dir = dirname(cfg.ruyi);
      const marker = join(dir, "empty-tools");
      fs.writeFileSync(marker, "");
      try {
        await new Workbench().executeCommand("RuyiSDK: Create a New Venv");
        const profile = await InputBox.create(12000);
        await profile.setText("generic");
        await profile.confirm();
        await notice(/No toolchains|Failed to create venv/, a);
        a.query = JSON.parse(
          fs.readFileSync(join(dir, "empty-result"), "utf8"),
        );
        assert.equal(
          a.notices.at(-1),
          "No toolchains are available on the current host.",
        );
        assert.doesNotMatch(fs.readFileSync(cfg.calls, "utf8"), /"venv"/);
      } finally {
        fs.rmSync(marker, { force: true });
      }
      return;
    }
    case "BETA-CANCEL": {
      if (cfg.backend !== "fixture") throw new Blocked("仅支持模拟安装");
      const marker = join(dirname(cfg.ruyi), "cancel-test");
      fs.writeFileSync(marker, "");
      try {
        await install(id, a);
      } finally {
        fs.rmSync(marker, { force: true });
      }
      return;
    }
    case "SDK-07-CURL":
    case "SDK-07":
      try {
        await install(id, a);
      } finally {
        fs.rmSync(join(dirname(cfg.ruyi), "progress"), { force: true });
      }
      return;
    case "SDK-11": {
      if (process.platform !== "linux")
        throw new Blocked("双 PATH 样本需要 Linux");
      await (
        await browser.driver.findElement(
          By.xpath(
            "//*[contains(@class,'statusbar-item')]//*[contains(.,'Ruyi 0.45.0')]",
          ),
        )
      ).click();
      await visible(
        ".quick-input-widget input[placeholder*='Select Ruyi installation']",
        25000,
      );
      a.choices = await (
        await visible(".quick-input-widget .monaco-list")
      ).getText();
      const box = await InputBox.create(5000);
      await box.setText("0.44.0");
      await box.confirm();
      await notice(/Ruyi path set to/, a, "Later");
      a.path = JSON.parse(
        fs.readFileSync(join(cfg.profile, "User/settings.json"), "utf8"),
      )["ruyi.ruyiPath"];
      assert.equal(a.path, cfg.alt);
      if (!a.choices.includes("Outdated")) {
        const logs = join(cfg.profile, "logs");
        const reason = fs
          .readdirSync(logs, { recursive: true })
          .map(String)
          .filter((f) => f.endsWith("RuyiSDK.log"))
          .sort()
          .at(-1);
        if (reason) {
          const last = fs
            .readFileSync(join(logs, reason), "utf8")
            .split("\n")
            .filter((l) =>
              /Failed to fetch GitHub releases|Fetched [0-9]+ releases/.test(l),
            )
            .at(-1);
          if (last?.includes("rate limit exceeded")) throw new Blocked(last);
        }
      }
      assert.match(a.choices, /Outdated/);
      return;
    }

    case "SDK-311":
      return board(a);
    case "PKG-310":
      return localRepo(a);
    case "VENV-309":
      return conflict(a);
    case "BUILD-307":
      return venv(id, a);
    case "P3-AUTO-S042":
      return (await import("./author/ui.js")).authored(a);
    case "P3-BOARD":
    case "P3-HOME":
    case "P3-READONLY":
    case "P3-CARDS":
      return (await import("./explore/clipboard.js")).probe(id, a);
    case "P3-RECOVER":
    case "PKG-312":
    case "PKG-313":
    case "SDK-DOWNLOAD":
    case "PKG-MAC":
    case "PKG-04":
      return install(id, a);
    case "VENV-02":
    case "VENV-SYSROOT":
    case "VENV-01":
    case "VENV-03":
    case "VENV-04":
    case "VENV-06":
    case "VENV-07":
      return venv(id, a);
    case "VENV-05": {
      const tool = multiVersionToolchain(
        query("list", "--category-is", "toolchain"),
        process.platform,
      );
      a.latest = tool.latest;
      a.tool = tool.name;
      const matches = (text: string) =>
        text.startsWith(tool.name) &&
        /^\s*v/.test(text.slice(tool.name.length));
      await wb.executeCommand("RuyiSDK: Create a New Venv");
      const box = await InputBox.create(18000);
      await box.setText("generic");
      await box.confirm();
      await visible(
        ".quick-input-widget input[placeholder*='toolchains']",
        25000,
      );
      const tools = await InputBox.create(5000);
      try {
        await tools.setText(tool.name);
        await browser.driver.wait(async () => {
          a.rows = await Promise.all(
            (
              await browser.driver.findElements(
                By.css(".quick-input-widget .monaco-list-row"),
              )
            ).map((el) => el.getText()),
          );
          return a.rows.filter(matches).length >= 2;
        }, 6000);
        assert.ok(a.rows.find(matches).includes("v" + a.latest));
        const list = async () => {
          const rows = await browser.driver.findElements(
            By.css(".quick-input-widget .monaco-list-row"),
          );
          const items = [];
          for (const row of rows) {
            const text = await row.getText();
            if (matches(text)) items.push({ row, text });
          }
          return items;
        };
        const options = (await list()).slice(0, 2);
        if (options.length !== 2 || options[0].text === options[1].text)
          throw new Blocked("缺少两个不同的工具链版本");
        a.multi = [];
        for (const option of options) {
          const current = (await list()).find((x) => x.text === option.text);
          if (!current) throw Error("工具链版本行已变化");
          await (
            await current.row.findElement(By.css(".monaco-checkbox"))
          ).click();
          await browser.driver.sleep(600);
          const picked = [];
          for (const item of await list()) {
            const check = await item.row.findElement(
              By.css(".monaco-checkbox"),
            );
            if ((await check.getAttribute("aria-checked")) === "true")
              picked.push(item.text);
          }
          a.multi.push({ clicked: option.text, picked });
          if (!picked.length) throw Error("未确认工具链选中状态");
          assert.deepEqual(
            picked,
            [option.text],
            "#295 同名工具链应只保留新选择的版本",
          );
        }
      } finally {
        await tools.cancel();
      }
      return;
    }
    default:
      throw Error("未实现 " + id);
  }
}
