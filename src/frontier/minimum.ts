import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import {
  ActivityBar,
  CustomTreeSection,
  By,
  BottomBarPanel,
  Key,
} from "vscode-extension-tester";
import {
  cfg,
  browser,
  openPackages,
  stable,
  pane,
  frame,
  visible,
} from "../pages";
import { openNews, query } from "../news";
import { Blocked } from "../results";
import { hash } from "../target";
import { hostCommand, verifyVersionView } from "./visible-evidence";
function cli(...args: string[]) {
  return execFileSync(
    cfg.cli,
    [
      "--user-data-dir=" + cfg.profile,
      "--extensions-dir=" + cfg.extensions,
      ...args,
    ],
    { timeout: 60000, encoding: "utf8" },
  ).trim();
}
function config() {
  const ws = fs.readFileSync(
    join(cfg.workspace, ".vscode", "settings.json"),
    "utf8",
  );
  const user = JSON.parse(
    fs.readFileSync(join(cfg.profile, "User", "settings.json"), "utf8"),
  );
  return {
    workspace: JSON.parse(ws),
    path: user["ruyi.ruyiPath"],
    quiet: user["ruyi.quietRuyiPath"],
  };
}
async function inspect(phase: string, e: any) {
  const d = browser.driver;
  const shot = async (tag: string) =>
    fs.writeFileSync(
      join(cfg.out, "S001-" + phase + "-" + tag + ".png"),
      await d.takeScreenshot(),
      "base64",
    );
  e.installed = cli("--list-extensions", "--show-versions")
    .toLowerCase()
    .split(/\r?\n/)
    .find((s) => s.startsWith(cfg.id + "@"));
  const [host, revision, arch] = cli("--version").split(/\s+/);
  e.host = host;
  assert.equal(arch, "x64");
  const version = phase === "before" ? "0.1.8" : "0.1.9-beta.1";
  e.config = config();
  await openPackages();
  e.categories = (await stable((r) => r.rows.length > 0)).rows;
  await shot("packages");
  await pane.collapse();
  const view = await (await new ActivityBar().getViewControl(
    "RuyiSDK",
  ))!.openView();
  const v = await view
    .getContent()
    .getSection("RuyiSDK Virtual Environment", CustomTreeSection);
  await v.expand();
  e.env = await d.wait(
    async () => {
      const t = await v.getText();
      return /No virtual environments found|Create Virtual Environment/.test(t)
        ? t
        : false;
    },
    15000,
    "初始空虚拟环境面板未就绪",
  );
  await shot("venv");
  await pane.expand();
  await openNews();
  await d.sleep(1200);
  const expected = query("news", "list")
    .filter((n) => n.ty === "newsitem-v1")
    .map((n) => n.id)
    .sort();
  if (!expected.length) throw new Blocked("实际 CLI 未提供新闻");
  e.news = await frame(async () => {
    await visible("#cardsContainer");
    return d.executeScript<string[]>(() =>
      Array.from(document.querySelectorAll<HTMLElement>(".card-id"), (el) =>
        el.innerText.split("•").at(-1)!.trim(),
      ).sort(),
    );
  });
  await shot("news");
  e.cliNews = expected;
  e.calls = fs
    .readFileSync(cfg.calls, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((s) => JSON.parse(s))
    .filter(
      (c) =>
        c.parent?.endsWith("/code") && c.args?.includes("list") && c.exit === 0,
    ).length;
  const root = join(cfg.profile, "logs");
  const files = fs
    .readdirSync(root, { recursive: true })
    .map(String)
    .filter((f) => /exthost\.log$|RuyiSDK\.log$/i.test(f));
  e.activation = files
    .flatMap((f) =>
      fs
        .readFileSync(join(root, f), "utf8")
        .split(/\r?\n/)
        .filter((s) =>
          /activat.*ruyisdk|ruyisdk.*activat|not compatible|incompatible version/i.test(
            s,
          ),
        ),
    )
    .slice(-32);
  e.status = await (await visible(".part.statusbar")).getText();
  e.versionFolder = fs
    .readdirSync(cfg.extensions)
    .find((n: string) => n.toLowerCase() === e.installed?.replace("@", "-"));
  // Show the installed version in the built-in extension details editor as independent UI evidence.
  await d
    .actions()
    .keyDown("\uE009")
    .keyDown("\uE008")
    .sendKeys("x")
    .keyUp("\uE008")
    .keyUp("\uE009")
    .perform();
  const box = await visible(
    ".extensions-viewlet textarea, .extensions-viewlet input, .extensions-viewlet-content textarea, .extensions-viewlet-content input, .extensions-viewlet .native-edit-context",
    5000,
  );
  // Ctrl+Shift+X puts the keyboard in the visible Monaco search control.
  // Its textarea is behind the painted input and isn't a pointer target.
  await d.wait(
    () =>
      d.executeScript<boolean>(
        (el: Element) => document.hasFocus() && el === document.activeElement,
        box,
      ),
    7500,
    "扩展搜索框未取得真实键盘焦点",
  );
  await d
    .actions()
    .keyDown(Key.CONTROL)
    .sendKeys("a")
    .keyUp(Key.CONTROL)
    .sendKeys(Key.BACK_SPACE)
    .sendKeys("@installed ruyisdk")
    .perform();
  await d.wait(
    () =>
      d.executeScript<boolean>(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            ".extensions-viewlet .view-lines .view-line,.extensions-viewlet-content .view-lines .view-line",
          ),
        ).some(
          (row) =>
            row.offsetWidth &&
            row.innerText.replaceAll("\u00a0", " ").trim() ===
              "@installed ruyisdk",
        ),
      ),
    6500,
    "扩展检索内容不正确",
  );
  await d.sleep(800);
  // The search persists across restarts. Match a unique installed extension
  // and wait for the version actually rendered by its details editor.
  const row = await d.wait(
    async () => {
      const matches = [];
      try {
        for (const item of await d.findElements(
          By.css(".part.sidebar .monaco-list-row"),
        )) {
          if (
            (await item.isDisplayed()) &&
            /^RuyiSDK(?:\s|$)/.test((await item.getText()).trim())
          )
            matches.push(item);
        }
        return matches.length === 1 ? matches[0] : false;
      } catch (e) {
        if (e instanceof Error && e.name === "StaleElementReferenceError")
          return false;
        throw e;
      }
    },
    14000,
    "未能唯一定位已安装的 RuyiSDK",
  );
  assert.ok(row, "未找到扩展详情行");
  await row.click();
  const text = await d.wait(
    async () =>
      d.executeScript<{ badge: string; name: string } | null>(() => {
        for (const title of document.querySelectorAll<HTMLElement>(
          ".extension-editor .header .title",
        )) {
          const read = (selector: string) => {
            const x = title.querySelector<HTMLElement>(selector);
            if (
              !x ||
              !x.offsetWidth ||
              !x.offsetHeight ||
              getComputedStyle(x).visibility !== "visible"
            )
              return "";
            const r = x.getBoundingClientRect();
            if (
              !x.contains(
                document.elementFromPoint(
                  r.x + r.width / 2,
                  r.y + r.height / 2,
                ),
              )
            )
              return "";
            return x.innerText.trim();
          };
          const name = read(".name"),
            badge = read(".version");
          if (name === "RuyiSDK" && badge) return { name, badge };
        }
        return null;
      }),
    11000,
    "没有可见的版本标记",
  );
  await shot("extension");
  const t = await new BottomBarPanel().openTerminalView();
  const command = hostCommand(cfg.code, cfg.cli);
  await t.executeCommand(command, 13000);
  await d.sleep(1100);
  await shot("host");
  const terminal = await t.getText(5000);
  e.view = { ...text, version, host, revision, terminal };
  verifyVersionView(e.view);
  await t.killTerminal();
}
export async function upgradeMinimum(a: any) {
  a.before = {};
  await inspect("before", a.before);
  if (
    a.before.installed !== cfg.id + "@0.1.8" ||
    a.before.host !== "1.88.0" ||
    a.before.config.path !== cfg.ruyi ||
    !a.before.calls
  )
    throw new Blocked("未取得最低宿主 0.1.8 基线配置或激活证据");
  await browser.quit();
  a.digest = hash(cfg.next.vsix);
  if (a.digest !== cfg.next.info.sha256)
    throw new Blocked("待升级 VSIX 摘要不符");
  a.upgrade = cli("--install-extension", cfg.next.vsix, "--force");
  await Reflect.get(browser, "launch").call(browser, cfg.code, [cfg.workspace]);
  await browser.waitForWorkbench(45000);
  await browser.driver.manage().setTimeouts({ implicit: 0 });
  a.after = {};
  await inspect("after", a.after);
  assert.equal(a.after.installed, cfg.id + "@0.1.9-beta.1");
  assert.equal(a.after.host, a.before.host);
  assert.ok(a.after.versionFolder && a.after.calls > a.before.calls);
  assert.deepEqual(a.after.config, a.before.config, "升级改写现有配置");
  for (const v of [a.before, a.after]) {
    assert.ok(
      v.categories.includes("emulator") && v.categories.includes("toolchain"),
    );
    assert.ok(v.env.length);
    assert.deepEqual(v.news, v.cliNews);
    assert.match(v.status, /Ruyi 0\.55\.0/);
    assert.doesNotMatch(
      v.activation.join("\n"),
      /activat.*fail|not compatible|incompatible version/i,
    );
  }
}
