import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { By, InputBox, Key } from "vscode-extension-tester";
import { action, browser, cfg, expand, snapshot } from "../pages";
import { need } from "../reach/judge";
import { closed } from "./menu-controls";
import { loaded } from "./repository-judge";
import { isolated, readCatalog, withFault } from "./index-fault-data";
import {
  captureKind,
  compareFault,
  errorMessage,
  marker,
  miss,
  reread,
  type Call,
  type Hint,
} from "./index-fault-judge";

const command = "RuyiSDK: Reload Package Tree UI";
const calls = (): Call[] =>
  fs
    .readFileSync(cfg.calls, "utf8")
    .split("\n")
    .slice(0, -1)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
type View = Awaited<ReturnType<typeof snapshot>>;
type Capture = (key: string) => Promise<void>;

// Observe both empty and error states; neither is a readiness requirement.
async function settled() {
  let last = "",
    since = 0;
  return browser.driver.wait(
    async () => {
      const s = await snapshot(),
        state = JSON.stringify(s);
      if (last !== state) {
        last = state;
        since = Date.now();
      }
      return !s.busy && Date.now() - since >= 1300 ? s : false;
    },
    24000,
    "软件包侧栏尚未稳定",
    180,
  ) as Promise<View>;
}

async function search(query: string) {
  await action("Search Packages");
  const box = await InputBox.create(12000);
  await box.setText(query);
  if ((await box.getText()) !== query) throw Error("输入框中的查询与操作不符");
  await box.confirm();
  await closed();
  return settled();
}

async function reload(key: string, a: any, shot: Capture, exit: number) {
  const d = browser.driver;
  await d.actions().sendKeys(Key.F1).perform();
  const box = await InputBox.create(10000);
  await box.setText(">" + command);
  const item = await d.wait(
    async () => {
      try {
        const hits = [];
        for (const row of await d.findElements(
          By.css(".quick-input-widget .monaco-list-row"),
        )) {
          if (!(await row.isDisplayed())) continue;
          const name = (await row.findElements(By.css(".label-name")))[0];
          if (
            name &&
            (await name.isDisplayed()) &&
            (await name.getText()).trim() === command
          )
            hits.push(row);
        }
        return hits.length === 1 ? hits[0] : false;
      } catch (e) {
        if (e instanceof Error && e.name === "StaleElementReferenceError")
          return false;
        throw e;
      }
    },
    11000,
    "未能定位真实的离线重新加载命令",
  );
  need(
    item &&
      (await item.isEnabled()) &&
      (await item.getAttribute("aria-disabled")) !== "true",
    "重新加载命令不可用",
  );
  await shot(key + "-palette");
  const offset = calls().length;
  const entry: any = { key, title: await item.getText(), clicked: Date.now() };
  a.reloads.push(entry);
  try {
    await item.click();
    await closed();
    const found = await d
      .wait(
        () =>
          calls()
            .slice(offset)
            .some((c) => loaded(c.args) && c.started * 1000 >= entry.clicked),
        28000,
        "未记录这次命令的列包调用",
        180,
      )
      .catch((e: Error) => {
        if (e.name !== "TimeoutError") throw e;
        return false;
      });
    need(found, "用户点击重新加载后没有新的真实列包记录，无法区分缓存");
    const ui = await settled();
    entry.ui = ui;
    await shot(key);
    entry.fresh = reread(
      calls().slice(offset),
      entry.clicked,
      cfg.binary,
      exit,
    );
    return ui;
  } finally {
    entry.calls = calls().slice(offset);
  }
}

// Read only user-visible workbench notifications and dialogs. Source labels
// are not always exposed in VS Code. Preserve unattributed messages verbatim.
async function watch() {
  await browser.driver.executeScript(() => {
    const events: { at: number; text: string; source: string }[] = [];
    let prev: string[] = [];
    const sample = () => {
      const now: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(
        ".notifications-toasts .notification-list-item-message,.notifications-center .notification-list-item-message,.monaco-dialog-box .dialog-message,.monaco-dialog-box .dialog-message-detail",
      )) {
        if (
          !el.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          }) ||
          !el.getBoundingClientRect().height
        )
          continue;
        const text = el.innerText.replace(/\s+/g, " ").trim();
        if (!text) continue;
        const src = el
          .closest(".notification-list-item")
          ?.querySelector<HTMLElement>(".notification-list-item-source");
        const source = src?.checkVisibility() ? src.innerText.trim() : "";
        const k = JSON.stringify([text, source]);
        if (!prev.includes(k)) events.push({ at: Date.now(), text, source });
        now.push(k);
      }
      prev = now;
    };
    const o = new MutationObserver(sample);
    o.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const timer = setInterval(sample, 100);
    (window as any).__s043Read = (stop: boolean) => {
      sample();
      if (stop) {
        o.disconnect();
        clearInterval(timer);
        delete (window as any).__s043Read;
      }
      return events;
    };
    sample();
  });
}
function diagnostics() {
  const logs = join(cfg.profile, "logs");
  return fs
    .readdirSync(logs, { recursive: true })
    .map(String)
    .filter((p) => p.endsWith("RuyiSDK.log"))
    .flatMap((p) => fs.readFileSync(join(logs, p), "utf8").split(/\r?\n/))
    .filter(
      (line) => line.includes("Failed to list packages:") || marker.test(line),
    );
}

export async function indexFaultUI(a: any) {
  isolated();
  a.scope =
    "官方缓存已预热，真实 CLI。仅回环、同一会话，手工重载树，不更新索引。仅复核已缓存索引失效和恢复。";
  a.cli = [];
  a.images = [];
  a.reloads = [];
  const d = browser.driver,
    session = (await d.getSession()).getId();
  const shot = async (key: string) => {
    const image = "S043-index-" + key + ".png";
    fs.writeFileSync(join(cfg.out, image), await d.takeScreenshot(), {
      encoding: "base64",
      flag: "wx",
    });
    a.images.push({ key, image, at: Date.now() });
  };
  a.startup = calls();
  need(
    a.startup.some(
      (c: Call) =>
        c.binary === cfg.binary &&
        c.parent?.endsWith("/code") &&
        loaded(c.args) &&
        c.exit === 0 &&
        c.outage === false,
    ),
    "首轮没有真实 VS Code 列包成功记录",
  );
  const base = (a.base = readCatalog(a, "normal"));
  need(base, "缺少正常软件包目录");
  a.initial = await settled();
  need(a.initial.rows.includes("board-util"), "初始真实侧栏未显示 board-util");
  await shot("initial");
  const offset = calls().length;
  await watch();
  try {
    a.ordinary = await search(miss);
    await shot("ordinary");
    a.normal = await reload("normal", a, shot, 0);
    need(diagnostics().length === 0, "注入前已出现读取异常");
    await withFault(a, base.target, async () => {
      readCatalog(a, "fault");
      a.fault = await reload("fault", a, shot, 1);
      a.repeat = await search(miss);
      await shot("repeat");
      a.diagnostics = diagnostics();
    });
    a.restoredCatalog = readCatalog(a, "restored");
    assert.deepEqual(
      a.restoredCatalog,
      base,
      "恢复后真实软件包、版本或仓库发生变化",
    );
    a.recovered = await reload("recovered", a, shot, 0);
    a.final = await search("wlink");
    for (const [parent, child] of [
      ["board-util", "wlink"],
      ["wlink", base.target.version],
    ]) {
      if (a.final.rows.includes(parent) && !a.final.rows.includes(child)) {
        await expand(parent);
        a.final = await settled();
      }
    }
    await shot("final");
    a.sameSession = (await d.getSession()).getId() === session;
    isolated();
  } finally {
    a.pluginCalls = calls().slice(offset);
    a.notifications = await d.executeScript(
      () => (window as any).__s043Read?.(true) ?? null,
    );
  }
  need(a.sameSession && a.notifications, "未取得同一工作台会话的通知记录");
  need(
    !a.pluginCalls.some((c: Call) => c.args.includes("update")),
    "故障前后存在额外联网更新命令",
  );
  need(
    a.diagnostics.some((l: string) => l.includes("Failed to list packages:")) &&
      a.diagnostics.some((l: string) => marker.test(l)),
    "插件日志未能独立证明同一次 TOML 解析错误",
  );
  const hints = a.notifications.filter(
    (n: { at: number }) => n.at >= a.damaged.from && n.at <= a.restored.at,
  );
  a.assessment = {
    expected: errorMessage,
    normal: a.normal.message,
    failed: a.fault.message,
    repeated: a.repeat.message,
    recovered: a.recovered.message,
    sameAsMiss:
      a.normal.message === a.fault.message &&
      a.normal.message === a.repeat.message,
    notices: hints.map((n: Hint) => ({ ...n, origin: captureKind(n) })),
    scope:
      "侧栏和工作台可见通知分开记录。无来源的通知不归给插件，日志不等于可见提示。",
  };
  compareFault({
    ordinary: a.ordinary,
    normal: a.normal,
    fault: a.fault,
    repeat: a.repeat,
    recovered: a.recovered,
    final: a.final,
    version: base.target.version,
  });
}
