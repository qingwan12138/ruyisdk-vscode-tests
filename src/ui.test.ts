import { maxTransferMs } from "./transferWatch";
import { releaseChecks } from "./limits";
import { checkGuide } from "./guide";
import { upgrade } from "./upgrade";
import { marketplace } from "./marketplace";
import { restartProfile, notice, visible } from "./pages";
import { symlinkSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { By, Key, Workbench, InputBox } from "vscode-extension-tester";
import assert from "node:assert/strict";
import { browser, cfg, action, expand, stable, openPackages } from "./pages";
import { exercise } from "./exercise";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Blocked, category } from "./results";
describe("RuyiSDK Packages", function () {
  before(async () => {
    if (cfg.welcomeStartup) {
      // ExTester 8.32.0 skips Welcome unconditionally. Remove only this switch for this isolated process.
      const {
        SKIP_FIRST_RUN_ARGS: flags,
      } = require("vscode-extension-tester/out/launch/launchConfiguration");
      assert.ok(flags.includes("--skip-welcome"));
      flags.splice(flags.indexOf("--skip-welcome"), 1);
    }
    // The Welcome manual case starts VS Code without opening a project.
    const emptyWindow = cfg.selected.some((c: any) => c.id === "SDK-WELCOME");
    await browser.start(cfg.code, emptyWindow ? [] : [cfg.workspace]);
    await browser.waitForWorkbench(45000);
    await browser.driver.manage().setTimeouts({ implicit: 0 });
  });
  after(async () => {
    await browser.quit();
  });
  for (const { id } of cfg.selected)
    it(id, async function () {
      const started = Date.now(),
        actual: any = {};
      const result: any = {
        status: "error",
        actual,
        screenshot: cfg.version + "-" + id + ".png",
      };
      let driver = browser.driver;
      const restart = async () => {
        await restartProfile();
        driver = browser.driver;
        await openPackages();
      };
      try {
        if (id.startsWith("P3-FRONT-")) {
          this.timeout(990000);
          if (
            !cfg.frontier ||
            id !== "P3-FRONT-" + cfg.frontier.id ||
            cfg.backend !== "real"
          )
            throw Error("定向场景与环境不符");
          try {
            const { frontUI } = await import("./frontier/ui.js");
            await frontUI(cfg.frontier.id, actual);
          } finally {
            driver = browser.driver;
          }
          result.status = "passed";
          return;
        }
        if (id === "SDK-BOUNDARY") {
          await openPackages();
          await notice(
            /below the minimum supported version/,
            actual,
            undefined,
            24000,
          );
          actual.minimum = actual.notices[0].match(
            /^Ruyi version 0\.50\.0 is below the minimum supported version (\d+\.\d+\.\d+)/,
          )?.[1];
          assert.ok(actual.minimum);
          await stable((s) => s.rows.length > 0);
          writeFileSync(
            join(process.env.TEST_RESOURCES!, "fixtures", "boundary"),
            actual.minimum,
          );
          await restart();
          await notice(
            /A new version of Ruyi is available/,
            actual,
            undefined,
            25000,
          );
          assert.ok(
            actual.notices.at(-1).includes("current: " + actual.minimum),
          );
          actual.alerts = await Promise.all(
            (await new Workbench().getNotifications()).map((n) =>
              n.getMessage(),
            ),
          );
          assert.ok(
            !actual.alerts.some((s: string) => s.includes("below the minimum")),
          );
          result.status = "passed";
          return;
        }
        if (id === "SDK-WELCOME") {
          const { welcome } = await import("./welcome.js");
          await welcome(actual);
          result.status = "passed";
          return;
        }
        if (id === "SDK-01") {
          this.timeout(350000);
          await marketplace(actual);
          result.status = "passed";
          return;
        }
        if (id === "SDK-06" || id === "SDK-CHANNELS") {
          this.timeout(200000);
          const channels = id === "SDK-CHANNELS";
          if (process.platform !== "linux")
            throw new Blocked("需要 Linux PATH");
          await notice(/A new version of Ruyi is available/, actual, "Later");
          const latest = actual.notices[0].match(
            channels
              ? /available: (\d+\.\d+\.\d+) \(current: 0\.54\.0\)/
              : /available: (\d+\.\d+\.\d+) \(current: 0\.45\.0\)/,
          )?.[1];
          assert.ok(latest);
          await browser.quit();
          if (channels) {
            if (cfg.ruyiVersion !== latest)
              throw new Blocked("指定二进制与当前最新发行版不符 " + latest);
            symlinkSync(cfg.ruyi, cfg.alt);
          } else
            writeFileSync(
              cfg.alt,
              '#!/bin/sh\nif [ "$1" = --version ]; then echo \'Ruyi ' +
                latest +
                "'; else exit 2; fi\n",
            );
          actual.secondary = latest;
          await browser.start(cfg.code, [cfg.workspace]);
          driver = browser.driver;
          await browser.waitForWorkbench(45000);
          await driver.manage().setTimeouts({ implicit: 0 });
          await openPackages();
          const logs = join(cfg.profile, "logs");
          await driver.wait(() => {
            const files = readdirSync(logs, { recursive: true })
              .map(String)
              .filter((f) => f.endsWith("RuyiSDK.log"));
            actual.scan = files
              .map((f) => readFileSync(join(logs, f), "utf8"))
              .join("\n")
              .split("\n")
              .filter((l) => /GitHub|installation/.test(l));
            if (
              actual.scan.some((l: string) =>
                l.includes("Failed to fetch GitHub"),
              )
            )
              throw new Blocked("插件无法获取 GitHub Releases");
            return (
              /Fetched [1-9]\d* releases/.test(actual.scan.join(" ")) &&
              actual.scan.some((l: string) =>
                l.includes("Found 2 Ruyi installation"),
              )
            );
          }, 16000);
          await driver.sleep(1600);
          actual.after = await Promise.all(
            (await new Workbench().getNotifications()).map((n) =>
              n.getMessage(),
            ),
          );
          assert.doesNotMatch(
            actual.after.join(" "),
            /A new version of Ruyi is available|below the minimum/,
          );
          await stable((s) => s.rows.length > 0);
          if (channels) {
            await (
              await driver.findElement(
                By.xpath(
                  "//*[contains(@class,'statusbar-item')]//*[contains(.,'Ruyi 0.54.0')]",
                ),
              )
            ).click();
            await visible(
              ".quick-input-widget input[placeholder*='Select Ruyi installation']",
              25000,
            );
            actual.choices = await (
              await visible(".quick-input-widget .monaco-list")
            ).getText();
            assert.ok(
              actual.choices.includes(latest) &&
                actual.choices.includes("0.54.0"),
            );
            const box = await InputBox.create(5000);
            await box.setText(latest);
            await box.confirm();
            await notice(/Ruyi path set to/, actual, "Later");
            actual.path = JSON.parse(
              readFileSync(join(cfg.profile, "User/settings.json"), "utf8"),
            )["ruyi.ruyiPath"];
            assert.equal(actual.path, cfg.ruyi);
            await restart();
            await openPackages();
            await stable((s) => s.rows.length > 0);
            actual.bar = await (await visible(".part.statusbar")).getText();
            assert.ok(actual.bar.includes("Ruyi " + latest));
          }
          result.status = "passed";
          return;
        }
        if (id === "SDK-02" || id === "SDK-13") {
          const packFile = join(cfg.profile, "languagepacks.json");
          actual.initialMenu = await (await visible(".menubar")).getText();
          if (!actual.initialMenu.includes("文件")) {
            await driver
              .wait(
                () => {
                  try {
                    return (
                      existsSync(packFile) &&
                      Boolean(
                        JSON.parse(readFileSync(packFile, "utf8"))["zh-cn"],
                      )
                    );
                  } catch {
                    return false;
                  }
                },
                32000,
                "未生成 languagepacks.json",
              )
              .catch(() => console.log(readdirSync(cfg.profile)));
            actual.languageCache = existsSync(packFile)
              ? Object.keys(JSON.parse(readFileSync(packFile, "utf8")))
              : [];
            await browser.quit();
            await browser.start(cfg.code, [cfg.workspace]);
            driver = browser.driver;
            await browser.waitForWorkbench(45000);
            await browser.driver.manage().setTimeouts({ implicit: 0 });
          }

          // ExTester ActivityBar assumes the English aria-label "Active View Switcher".
          await (await visible(".activitybar [aria-label*='Ruyi' i]")).click();
          await driver.wait(async () => {
            actual.sidebar = await (await visible(".part.sidebar")).getText();
            return (
              actual.sidebar.includes("RuyiSDK") ||
              actual.sidebar.includes("RUYISDK")
            );
          }, 8500);
          actual.menu = await (await visible(".menubar")).getText();
          if (!actual.menu.includes("文件"))
            throw new Blocked("中文语言包未生效");
          assert.match(actual.sidebar, /RuyiSDK 软件包/i);
          assert.match(actual.sidebar, /RuyiSDK 虚拟环境/i);
          if (id === "SDK-13") {
            this.timeout(200000);
            try {
              await upgrade(actual);
            } finally {
              driver = browser.driver;
            }
          }
          await driver.wait(
            () => readFileSync(cfg.calls, "utf8").includes('"list"'),
            12000,
          );
          result.status = id === "SDK-13" ? actual.historyStatus : "passed";
          return;
        }
        if (id === "SDK-14") {
          await notice(/Ruyi not found/, actual, "Install Ruyi");
          const center = await new Workbench().openNotificationsCenter();
          const failure = await center.waitForNotification(
            /Automatic installation failed/,
            20000,
          );
          actual.actions = await failure.getText();
          actual.notices.push(await failure.getMessage());
          actual.attempts = readFileSync(
            join(process.env.TEST_RESOURCES!, "attempts"),
            "utf8",
          );
          assert.match(actual.attempts, /pip install/);
          assert.match(actual.attempts, /pipx install/);
          assert.match(actual.actions, /Open Installation Guide/);
          writeFileSync(
            join(cfg.out, "offer.png"),
            await driver.takeScreenshot(),
            "base64",
          );
          // The notification center can reorder rows while the initial index request fails.
          // Wait for the target to settle and use keyboard activation on that exact button.
          const guide = await failure.findElement(
            By.xpath(
              ".//*[@role='button' and normalize-space(.)='Open Installation Guide']",
            ),
          );
          await guide.sendKeys(Key.ENTER);
          const root = process.env.TEST_RESOURCES!;
          await driver.wait(
            async () => {
              if (existsSync(join(root, "opened"))) return true;
              for (const btn of await driver.findElements(
                By.css(".monaco-dialog-box .monaco-button"),
              )) {
                if (
                  (await btn.isDisplayed()) &&
                  (await btn.getText()) === "Open"
                ) {
                  await btn.click();
                  break;
                }
              }
              return false;
            },
            25000,
            "等待系统 URL 处理器收到指南地址",
          );
          actual.url = readFileSync(join(root, "opened"), "utf8").trim();
          assert.equal(
            actual.url,
            "https://ruyisdk.org/en/docs/Package-Manager/installation",
          );
          await checkGuide(actual, cfg.out);
          result.status = "passed";
          return;
        }
        if (id === "PKG-271" && !cfg.expected.qemu)
          throw new Blocked("真实 CLI 未列出 qemu");
        if (id === "PKG-272" && !cfg.expected.versions.length)
          throw new Blocked("真实 CLI 未列出 board-util/wlink");
        const localizedWizard = id === "P3-S065" || id === "P3-S066";
        if (localizedWizard) {
          this.timeout(210000);
          try {
            const { checkLanguage } = await import("./frontier/menu-controls.js");
            await checkLanguage(actual);
          } finally {
            driver = browser.driver;
          }
        }
        const chineseWizard = localizedWizard && cfg.locale === "zh-cn";
        await openPackages(chineseWizard ? "RuyiSDK 软件包" : undefined);
        if (id === "SDK-15" || id === "SDK-16") {
          if (id === "SDK-15") {
            await notice(/Ruyi detected/, actual, "Don't show again");
            assert.ok(actual.notices[0].includes(cfg.ruyi));
            await driver.wait(
              async () =>
                (actual.quiet = JSON.parse(
                  readFileSync(join(cfg.profile, "User/settings.json"), "utf8"),
                )["ruyi.quietRuyiPath"]),
              6000,
            );
            await stable((s) => s.rows.length > 0);
            await restart();
            actual.reloaded = await stable((s) => s.rows.length > 0);
            actual.reminders = [];
            const end = Date.now() + 3800;
            do {
              for (const n of await new Workbench().getNotifications()) {
                const msg = await n.getMessage();
                if (/Ruyi detected/.test(msg)) actual.reminders.push(msg);
              }
              await driver.sleep(300);
            } while (Date.now() < end);
            assert.deepEqual(actual.reminders, []);
          } else {
            if (cfg.backend !== "fixture") throw new Blocked("需要模拟低版本");
            await notice(/below the minimum supported version/, actual);
            assert.match(actual.notices[0], /Ruyi version 0\.45\.0 is below/);
          }
          await stable((s) => s.rows.length > 0);
          result.status = "passed";
          return;
        }
        actual.initial = await stable((s) => !!s.message || s.rows.length > 0);
        await action(chineseWizard ? "清除包搜索" : "Clear Package Search");
        actual.before = await stable((s) => !s.message && s.rows.length > 0);
        if (id.startsWith("P3-ISSUE-")) {
          this.timeout(840000);
          const { restoreOriginal } =
            await import("./reach/original-contract.js");
          const task = restoreOriginal(cfg.original.key, cfg.original.spec);
          assert.deepEqual(task, cfg.original);
          assert.equal(id, task.id);
          actual.proposal = task.hash;
          await (
            await import("./reach/original-ui.js")
          ).originalUI(task.key, task.ops, actual);
          result.status = "passed";
          return;
        }
        if (id.startsWith("P3-VERIFY-")) {
          this.timeout(310000);
          await (
            await import("./reach/ui.js")
          ).verifyUI(id.slice("P3-VERIFY-".length), actual);
          result.status = "passed";
          return;
        }
        if (id === "BETA-COUNT") {
          if (cfg.backend !== "fixture") throw new Blocked("需要固定包数量");
          actual.labels = {};
          for (const [category, pkg] of [
            ["emulator", "qemu-user-riscv-upstream"],
            ["board-util", "wlink"],
          ]) {
            assert.ok(actual.before.rows.includes(category), category);
            await expand(category);
            const state = await stable((s) => s.rows.includes(category));
            for (const key of [category, pkg]) {
              const i = state.rows.indexOf(key);
              assert.ok(i >= 0, key);
              actual.labels[key] = state.descriptions[i];
            }
          }
          console.log("BETA-COUNT", JSON.stringify(actual.labels));
          assert.deepEqual(actual.labels, {
            emulator: "1 package",
            "qemu-user-riscv-upstream": "(1 version)",
            "board-util": "1 package",
            wlink: "(2 versions)",
          });
          result.status = "passed";
          return;
        }
        if (id !== "PKG-271" && id !== "PKG-272") {
          if (
            [
              "PKG-MAC",
              "VENV-309",
              "PKG-313",
              "PKG-312",
              "P3-RECOVER",
            ].includes(id)
          )
            this.timeout(840000);
          else if (id === "SDK-DOWNLOAD") this.timeout(maxTransferMs + 120_000);
          else if (cfg.mode === "recovery") this.timeout(320000);
          if (/^P3-S\d{3}$/.test(id)) {
            this.timeout(210000);
            if (id === "P3-S043") {
              const { indexProbe } = await import("./controls/indexProbe.js");
              await indexProbe(actual);
            } else {
              const { wizardProbe } = await import("./controls/wizard.js");
              await wizardProbe(id.slice(3), actual);
            }
          } else await exercise(id, actual);
          if (id === "SDK-11") {
            await restart();
            actual.reloaded = await driver.wait(async () => {
              const t = await (await visible(".part.statusbar")).getText();
              return /Ruyi 0\.\d+/.test(t) ? t : false;
            }, 18000);
            assert.match(actual.reloaded, /Ruyi 0\.44\.0/);
          }
          result.status = "passed";
          return;
        }
        if (id === "PKG-272") {
          actual.unfiltered = cfg.version + "-" + id + "-before.png";
          writeFileSync(
            join(cfg.out, actual.unfiltered),
            await driver.takeScreenshot(),
            "base64",
          );
        }
        const q = id === "PKG-271" ? "qemu" : "wlink";
        await action("Search Packages");
        const box = await InputBox.create(10000);
        await box.setText(q);
        if ((await box.getText()) !== q) throw Error("输入框文本不匹配");
        await box.confirm();
        const empty = "Searching '" + q + "': No results found.";
        const searched = await stable((s) => s.message.startsWith("Searching"));
        actual.search = searched;
        if (q === "qemu") {
          if (!searched.rows.includes("emulator")) {
            result.status = "failed";
            throw Error("搜索后缺少 emulator");
          }
          await expand("emulator");
          const final = await stable(
            (s) => s.rows.includes("emulator") && s.message.includes("'qemu'"),
          );
          actual.final = final;
          if (!final.rows.includes(cfg.expected.qemu)) {
            result.status = "failed";
            throw Error("缺少目标 qemu 包");
          }
          const children = final.rows.slice(final.rows.indexOf("emulator") + 1);
          const end = final.levels
            .slice(final.rows.indexOf("emulator") + 1)
            .indexOf(1);
          actual.emulators = children
            .slice(0, end < 0 ? undefined : end)
            .sort();
          assert.deepEqual(
            actual.emulators,
            [...cfg.expected.qemuNames].sort(),
          );
          if (final.message === empty) result.signature = "#271";
          result.status =
            final.message === "Searching 'qemu'" ? "passed" : "failed";
        } else if (!searched.rows.includes("board-util")) {
          if (
            searched.message === empty &&
            searched.rows.length === 0 &&
            !actual.before.rows.includes("board-util")
          )
            result.signature = "#272";
          result.status = "failed";
        } else {
          await expand("board-util");
          actual.packages = await stable((s) => s.rows.includes("board-util"));
          if (!actual.packages.rows.includes("wlink")) {
            result.status = "failed";
            throw Error("分类下缺少 wlink");
          }
          await expand("wlink");
          actual.final = await stable(
            (s) => s.rows.includes("board-util") && s.rows.includes("wlink"),
          );
          actual.versions = actual.final.rows
            .filter((_: string, i: number) => actual.final.levels[i] === 3)
            .sort();
          result.status =
            actual.before.rows.includes("board-util") &&
            actual.final.message === "Searching 'wlink'" &&
            JSON.stringify(actual.versions) ===
              JSON.stringify(cfg.expected.versions)
              ? "passed"
              : "failed";
          if (result.status === "failed") result.error = "分类或版本集合不一致";
        }
        if (result.status === "failed")
          throw Error(result.signature || result.error || "结果与预期不同");
      } catch (e) {
        if (result.status === "error")
          result.status =
            e instanceof assert.AssertionError ? "failed" : category(e);
        if (
          releaseChecks.includes(id) &&
          ((result.status === "environment" &&
            /未定位到通知/.test(String(e))) ||
            (result.status === "blocked" &&
              /插件无法获取 GitHub Releases/.test(String(e))))
        ) {
          const logs = join(cfg.profile, "logs");
          if (existsSync(logs)) {
            const failure = readdirSync(logs, { recursive: true })
              .map(String)
              .filter((f) => f.endsWith("RuyiSDK.log"))
              .flatMap((f) => readFileSync(join(logs, f), "utf8").split("\n"))
              .find((l) => l.includes("Failed to fetch GitHub releases"));
            if (failure) {
              actual.upstream = failure;
              result.status = "blocked";
            }
          }
        }
        result.error = String(e);
        // Avoid serializing editor contents, form values or the entire workbench.
        try {
          const dom = await driver.executeScript(function () {
            return Array.from(
              document.querySelectorAll(
                ".notifications-toasts [role],.sidebar [role],.quick-input-widget [role],.statusbar [role]",
              ),
            )
              .filter((el) => el.getClientRects().length)
              .slice(0, 180)
              .map((el) => ({
                role: el.getAttribute("role"),
                label: el.getAttribute("aria-label")?.slice(0, 160),
                expanded: el.getAttribute("aria-expanded"),
              }));
          });
          writeFileSync(
            join(cfg.out, id + ".dom.json"),
            JSON.stringify(dom, null, 2),
          );
        } catch (diagnostic) {
          console.warn("DOM capture unavailable", String(diagnostic));
        }

        console.error(e);
        throw e;
      } finally {
        try {
          writeFileSync(
            join(cfg.out, result.screenshot),
            await driver.takeScreenshot(),
            "base64",
          );
        } finally {
          result.durationMs = Date.now() - started;
          writeFileSync(
            join(cfg.out, id + ".json.result"),
            JSON.stringify(result, null, 2),
          );
        }
      }
    });
});
