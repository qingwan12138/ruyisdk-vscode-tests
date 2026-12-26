import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { By, InputBox } from "vscode-extension-tester";
import { browser, cfg, notice, openPackages, stable, visible } from "../pages";
import { need } from "../reach/judge";
import { oldDigest } from "../reach/environment";
import { hash } from "../target";
import {
  checkAccess,
  installed,
  offer,
  stableTarget,
  verifyDeferred,
} from "./defer-judge";
import { closed } from "./menu-controls";
import { messages } from "./venv-wizard";

const update = /^A new version of Ruyi is available/;
const quick = ".quick-input-widget";
const profile = () => join(cfg.profile, "User/settings.json");

function state() {
  const optional = (p: string) => (fs.existsSync(p) ? hash(p) : null);
  const settings = JSON.parse(fs.readFileSync(profile(), "utf8"));
  return {
    path: settings["ruyi.ruyiPath"],
    check: settings["ruyi.checkForUpdates"],
    profile: hash(profile()),
    workspace: optional(join(cfg.workspace, ".vscode/settings.json")),
    config: optional(join(process.env.XDG_CONFIG_HOME!, "ruyi/config.toml")),
    binary: optional(cfg.binary),
    wrapper: optional(cfg.ruyi),
    local: optional(join(process.env.HOME!, ".local/bin/ruyi")),
  };
}

function versions() {
  return fs
    .readFileSync(cfg.calls, "utf8")
    .split("\n")
    .slice(0, -1)
    .map((s) => JSON.parse(s))
    .filter(
      (c) =>
        c.binary === cfg.binary &&
        c.parent?.endsWith("/code") &&
        c.args.length === 1 &&
        c.args[0] === "--version" &&
        c.exit === 0,
    );
}

function releases(a: any, count: number) {
  const logs = join(cfg.profile, "logs");
  a.scan = !fs.existsSync(logs)
    ? []
    : fs
        .readdirSync(logs, { recursive: true })
        .map(String)
        .filter((n) => n.endsWith("RuyiSDK.log"))
        .flatMap((n) => fs.readFileSync(join(logs, n), "utf8").split(/\r?\n/))
        .filter((l) =>
          /Failed to fetch GitHub releases|Fetched .*releases|Scanning for Ruyi|Found \d+ Ruyi installation/.test(
            l,
          ),
        );
  return checkAccess(a.scan, count);
}

async function status() {
  const item = await browser.driver.wait(
    async () => {
      for (const el of await browser.driver.findElements(
        By.css(".part.statusbar .statusbar-item"),
      )) {
        if (
          (await el.isDisplayed()) &&
          (await el.getText()).trim() === "Ruyi " + installed
        )
          return el;
      }
      return false;
    },
    28000,
    "未确认当前 Ruyi 状态栏版本",
  );
  if (!item) throw Error("未定位到 Ruyi 管理入口");
  return item;
}

async function picker(placeholder: string) {
  await visible(quick + ' input[placeholder="' + placeholder + '"]', 52000);
  const list = await visible(quick + " .monaco-list");
  const rows = [];
  for (const row of await list.findElements(By.css(".monaco-list-row"))) {
    if (!(await row.isDisplayed())) continue;
    const name = await row.findElement(By.css(".label-name"));
    if (!(await name.isDisplayed())) throw Error("安装列表标题不完整");
    rows.push({
      row,
      label: (await name.getText()).trim(),
      text: (await row.getText()).trim(),
    });
  }
  if (!rows.length) throw Error("未读取到可见选择项");
  return {
    rows,
    view: {
      placeholder,
      text: await list.getText(),
      labels: rows.map((r) => r.label),
    },
  };
}

// Observe the workbench only. Never dispatch an action, change the UI or call
// an extension command from injected JavaScript. A renderer reload loses proof.
async function watch() {
  await browser.driver.executeScript(() => {
    const events: { at: number; items: string[] }[] = [];
    const sample = () => {
      const items = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".notifications-toasts .notification-list-item-message",
        ),
      )
        .filter(
          (e) =>
            e.checkVisibility({
              checkOpacity: true,
              checkVisibilityCSS: true,
            }) && e.getBoundingClientRect().height > 0,
        )
        .map((e) => e.innerText.replace(/\s+/g, " ").trim())
        .filter((t) =>
          /new version of Ruyi|Updating Ruyi via|Ruyi path (?:set|cleared)|Ruyi (?:has been )?updated|Failed to update Ruyi/i.test(
            t,
          ),
        );
      if (JSON.stringify(items) !== JSON.stringify(events.at(-1)?.items))
        events.push({ at: Date.now(), items });
    };
    const observer = new MutationObserver(sample);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const timer = setInterval(sample, 100);
    (window as any).__s053Stop = () => {
      observer.disconnect();
      clearInterval(timer);
      sample();
      delete (window as any).__s053Stop;
      return events;
    };
    sample();
  });
}

export async function deferUI(a: any) {
  need(
    cfg.backend === "real" &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === installed &&
      cfg.locale === "en" &&
      process.platform === "linux" &&
      process.arch === "x64",
    "S053-real 仅验证目标 VSIX 和 Linux x64 真实 CLI",
  );
  const root = process.env.TEST_RESOURCES;
  need(
    root &&
      process.env.HOME === join(root, "home") &&
      process.env.XDG_CONFIG_HOME === join(root, "home/.config") &&
      cfg.binary === join(root, "bin/ruyi") &&
      cfg.ruyi === join(root, "trace/ruyi") &&
      process.env.PATH?.split(":").includes(dirname(cfg.ruyi)),
    "未隔离真实 CLI 或安装列表不可见",
  );
  const file = join(".cache", "releases", "ruyi", "latest.json");
  need(fs.existsSync(file), "受信步骤未获得官方最新正式版元数据");
  const release = JSON.parse(fs.readFileSync(file, "utf8"));
  a.release = {
    sha256: hash(file),
    tag: release.tag_name,
    url: release.html_url,
    published: release.published_at,
    fetched: fs.statSync(file).mtimeMs,
  };
  need(
    a.release.fetched <= Date.now() &&
      Date.now() - a.release.fetched < 30 * 60 * 1000,
    "最新正式版元数据已经过期",
  );
  a.expected = stableTarget(release);
  a.scope =
    "原版 VSIX、真实 CLI、插件直连发行服务。手动进入更新方式选择器后按 Esc 取消，不执行 pip 或 pipx。";
  const d = browser.driver;
  const cli = () =>
    execFileSync(cfg.binary, ["--version"], {
      encoding: "utf8",
      timeout: 25000,
    }).trim();
  a.timeline = [];
  const event = (action: string) => a.timeline.push({ action, at: Date.now() });
  const shot = async (stage: string) => {
    const name = "S053-real-" + stage + ".png";
    fs.writeFileSync(join(cfg.out, name), await d.takeScreenshot(), {
      encoding: "base64",
      flag: "wx",
    });
    event(name);
  };
  let watching = false;
  try {
    await openPackages();
    await notice(update, a, undefined, 45000);
    a.first = a.notices[0];
    event("首次提示");
    await stable((s) => s.rows.length > 0);
    await status();
    let changed = Date.now(),
      last = hash(profile());
    await d.wait(
      () => {
        const now = hash(profile());
        if (now !== last) {
          last = now;
          changed = Date.now();
        }
        return Date.now() - changed >= 2300;
      },
      14000,
      "激活后配置持续变化",
    );
    a.before = state();
    need(
      a.before.path === cfg.ruyi &&
        a.before.check === true &&
        a.before.binary === oldDigest &&
        a.before.local === null &&
        versions().length > 0,
      "起始配置、旧版二进制或 VS Code 探测记录不符",
    );
    a.cliBefore = cli();
    need(a.cliBefore.split(/\s+/).includes(installed), "真实 CLI 版本不符");
    a.firstVisible = (await messages()).filter((t) => update.test(t));
    assert.deepEqual(a.firstVisible, [a.first], "首次通知必须唯一且可见");
    a.fetches = releases(a, 1);
    await shot("prompt");
    const dismiss = (a.dismiss = { notices: [] as string[] });
    await notice(update, dismiss, "Later");
    assert.deepEqual(dismiss.notices, [a.first], "点击稍后时通知内容已变化");
    event("Later");
    await d.wait(
      async () => !(await messages()).some((t) => update.test(t)),
      8000,
      "稍后按钮未关闭通知",
    );
    await watch();
    watching = true;
    a.afterLater = state();
    assert.deepEqual(
      a.afterLater,
      a.before,
      "关闭更新提示后文件或配置发生变化",
    );
    await shot("later");
    const bar = await status();
    a.status = await bar.getText();
    const n = versions().length;
    event("点击 Ruyi 状态栏");
    await bar.click();
    const { rows, view } = await picker("Select Ruyi installation");
    a.management = view;
    await shot("manage");
    // The manager reads release tags and performs a separate silent check.
    a.fetchesAfter = releases(a, a.fetches + 2);
    a.versionCalls = versions();
    need(a.versionCalls.length > n, "管理器未再次调用真实 Ruyi 探测版本");
    const i = offer(view.labels, a.expected);
    need(
      rows.some(
        (r) =>
          r.label.startsWith("ruyi (" + installed + ")") &&
          r.text.includes(dirname(cfg.ruyi)),
      ),
      "安装行未绑定本次 CLI 路径",
    );
    event(view.labels[i]);
    await rows[i].row.click();
    const next = await picker(
      "Select the installation method you used to install Ruyi",
    );
    a.methods = next.view.labels;
    a.methodPicker = next.view;
    a.atMethods = state();
    await shot("methods");
    const input = await InputBox.create(5000);
    event("Escape");
    await input.cancel();
    await closed();
    await d.sleep(2200);
    await closed();
    a.after = state();
    await shot("cancelled");
  } catch (e) {
    if (!(e instanceof assert.AssertionError)) releases(a, 0);
    throw e;
  } finally {
    if (watching) {
      a.observed = await d.executeScript(
        () => (window as any).__s053Stop?.() ?? null,
      );
      if (a.observed)
        a.extra = a.observed.flatMap((r: { items: string[] }) => r.items);
    }
  }
  need(a.observed?.length > 0, "未覆盖静默检查期间的可见通知");
  verifyDeferred(a);
  a.finalStatus = await (await status()).getText();
  a.cliAfter = cli();
  assert.equal(a.cliAfter, a.cliBefore, "取消更新后真实 CLI 版本输出变化");
}
