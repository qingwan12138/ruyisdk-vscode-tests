import assert from "node:assert/strict";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { WebElement } from "selenium-webdriver";
import { Key, TextEditor, WebView, Workbench } from "vscode-extension-tester";
import { browser, cfg, frame, visible } from "../pages";
import { Blocked } from "../results";
import { need } from "../reach/judge";
import { checkCopy, checkMenu, type MenuItem } from "./article-judge";
import { gesture, openArticle } from "./article-page";

type Layer = "document" | "panel" | "workbench";
const layers: Layer[] = ["workbench", "panel", "document"];

async function enter(layer: Layer) {
  const d = browser.driver;
  await d.switchTo().defaultContent();
  if (layer === "workbench") return;
  await new WebView().switchToFrame(12000);
  if (layer === "document")
    await d.switchTo().frame(await visible("#board-docs-iframe", 22000));
}

function items(layer: Layer) {
  return browser.driver.executeScript<(MenuItem & { el: WebElement })[]>(
    (context: string) => {
      const selector =
        context === "workbench"
          ? ".context-view .action-label,.context-view [role=menuitem]"
          : context === "panel"
            ? "#context-menu [role=menuitem]"
            : "[role=menuitem],[role=menu] button";
      return Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter(
          (e) =>
            !e.querySelector("[role=menuitem],.action-label") &&
            e.checkVisibility({
              checkOpacity: true,
              checkVisibilityCSS: true,
            }) &&
            e.getBoundingClientRect().height > 0,
        )
        .map((e) => {
          const r = e.getBoundingClientRect();
          const clear = e.contains(
            document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            ),
          );
          const label = e.innerText.trim();
          const safe =
            !e.closest("form,[disabled],[aria-disabled=true],.disabled") &&
            (context !== "document" || !e.closest("a,[role=link]")) &&
            (context !== "panel" || e.id === "copy-selection");
          return { el: e, label, layer: context, clickable: clear && safe };
        });
    },
    layer,
  );
}

async function menus() {
  const all: MenuItem[] = [];
  for (const layer of layers) {
    await enter(layer);
    for (const { el, ...item } of await items(layer)) all.push(item);
  }
  return all;
}

async function readMenu(proof: any) {
  const d = browser.driver;
  const started = Date.now();
  proof.menuLayers = layers;
  proof.samplesMenu = [];
  let last = "",
    since = 0;
  const result = await d.wait(
    async () => {
      const seen = await menus();
      const key = JSON.stringify(seen);
      const retained = await d.executeScript(
        "return getSelection()?.toString()",
      );
      proof.samplesMenu.push({ ms: Date.now() - started, seen, retained });
      if (last !== key) {
        last = key;
        since = Date.now();
      }
      const stable = Date.now() - since >= (seen.length ? 550 : 3500);
      return stable && proof.samplesMenu.length >= 3
        ? { seen, retained }
        : false;
    },
    22000,
    "右键菜单无法稳定读取",
    250,
  );
  need(
    result && result.retained === proof.selected,
    "右键后正文选区在采样期间丢失",
  );
  return checkMenu(result.seen);
}
async function paste(a: any) {
  const d = browser.driver;
  await enter("workbench");
  await d
    .actions()
    .keyDown(Key.CONTROL)
    .sendKeys("n")
    .keyUp(Key.CONTROL)
    .perform();
  await d.wait(
    async () => {
      a.destination = (await (await visible(".tab.active")).getText()).trim();
      return /^Untitled-\d+$/.test(a.destination);
    },
    12000,
    "未看到新的纯文本编辑器",
  );
  await visible(".editor-instance .monaco-editor.focused");
  await d
    .actions()
    .keyDown(Key.CONTROL)
    .sendKeys("v")
    .keyUp(Key.CONTROL)
    .perform();
  await d.sleep(600);
  const clipboard = (await import("clipboardy")).default;
  // Read the destination independently. An unchanged source clipboard cannot pass.
  await clipboard.write("P3-after-" + randomUUID());
  return new TextEditor().getText();
}

export async function articleUI(a: any) {
  need(
    cfg.frontier?.key === "S011-article" &&
      cfg.backend === "real" &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.locale === "en" &&
      process.platform === "linux" &&
      process.arch === "x64" &&
      process.env.GITHUB_ACTIONS === "true" &&
      cfg.settings["chat.disableAIFeatures"] === true,
    "要求隔离 Linux Actions、真实 VSIX 与 CLI，禁用聊天功能",
  );
  const d = browser.driver,
    clipboard = (await import("clipboardy")).default;
  a.scope =
    "官方站内教程的普通正文选择、取消和复制。未操作助手，不检验其他窗口消息，也不代替 S011 受控判定。";
  a.images = [];
  const shot = async (label: string) => {
    const file = "S011-article-" + label + ".png";
    fs.writeFileSync(join(cfg.out, file), await d.takeScreenshot(), {
      encoding: "base64",
      flag: "wx",
    });
    a.images.push({ label, file, at: Date.now() });
  };
  const seed = "P3-article-" + randomUUID();
  try {
    a.stage = "clipboard";
    await clipboard.write(seed);
    need((await clipboard.read()) === seed, "隔离系统剪贴板不可用");
    a.stage = "open";
    await new Workbench().executeCommand("RuyiSDK: Show Home Page");
    await d.wait(
      async () =>
        (await (await visible(".tab.active")).getText()).trim() === "RuyiSDK",
      14000,
    );
    await frame(async () => {
      await (await visible("button[onclick*=openBoardDocs]")).click();
    });
    await d.wait(
      async () =>
        (await (await visible(".tab.active")).getText()).trim() ===
        "RuyiSDK Examples",
      18000,
    );
    await enter("document");
    await openArticle(a, shot);
    need((await menus()).length === 0, "选区前可见旧菜单");
    a.stage = "first";
    await gesture(a, "first", shot);
    a.first.menu = await readMenu(a.first);
    await shot("first-menu");
    a.stage = "cancel";
    for (const layer of layers) {
      await enter(layer);
      await d.executeScript(() => {
        (window as any).__p3esc = [];
        window.addEventListener(
          "keydown",
          (e) => {
            if (e.key === "Escape")
              (window as any).__p3esc.push({
                trusted: e.isTrusted,
                focus: document.hasFocus(),
                at: Date.now(),
              });
          },
          { capture: true, passive: true },
        );
      });
    }
    await d.actions().sendKeys(Key.ESCAPE).perform();
    await d.sleep(500);
    a.cancelMenus = await menus();
    a.unchanged = (await clipboard.read()) === seed;
    a.cancelled = a.cancelMenus.length === 0;
    await shot("cancel");
    a.escapeEvents = {};
    for (const layer of layers) {
      await enter(layer);
      a.escapeEvents[layer] = await d.executeScript("return window.__p3esc");
    }
    need(
      layers.some((layer) =>
        a.escapeEvents[layer]?.some((p: any) => p.trusted && p.focus),
      ),
      "未记录当前窗口的真实 Esc",
    );
    assert.ok(a.unchanged, "取消前后剪贴板被改写");
    if (!a.cancelled) {
      // Preserve the failed Esc assertion. Exercise the visible Copy command
      // before testing the next selection, never hide or dismiss by script.
      const layer = a.first.menu.layer as Layer;
      await enter(layer);
      const current = checkMenu(await items(layer));
      await current.el.click();
      await d.wait(
        async () => (await clipboard.read()) !== seed,
        5500,
        "首次复制未写入剪贴板",
      );
      a.firstCopied = await clipboard.read();
      assert.equal(a.firstCopied, a.first.selected);
      need((await menus()).length === 0, "点击 Copy 后仍有旧菜单");
      await shot("first-copy");
      await clipboard.write(seed);
    }
    a.stage = "second";
    await gesture(a, "second", shot, a.first.selected);
    const menu = (a.second.menu = await readMenu(a.second));
    await shot("second-menu");
    a.stage = "copy";
    assert.equal(menu.layer, a.first.menu.layer, "相同正文的菜单层次发生变化");
    await enter(menu.layer as Layer);
    const selected = checkMenu(await items(menu.layer as Layer));
    assert.equal(selected.label, menu.label);
    need(
      (await selected.el.isDisplayed()) && (await selected.el.isEnabled()),
      "Copy 已消失",
    );
    assert.ok((await clipboard.read()) === seed, "点击复制前剪贴板已变化");
    await selected.el.click();
    await d
      .wait(
        async () => (await clipboard.read()) !== seed,
        6000,
        "复制后没有写入",
      )
      .catch((e: Error) => {
        if (e.name !== "TimeoutError") throw e;
        assert.fail("点击 Copy 未更新剪贴板");
      });
    const clip = await clipboard.read();
    assert.ok(clip === a.second.selected, "剪贴板与第二次选区不符，停止粘贴");
    a.clipboard = clip;
    a.stage = "paste";
    a.pasted = await paste(a);
    await shot("paste");
    a.selectionVerified =
      a.pasted === a.second.selected &&
      a.clipboard === a.second.selected &&
      a.second.selected !== a.first.selected;
    assert.ok(a.cancelled, "文章菜单未响应用户 Esc");
    checkCopy({
      cancelled: a.cancelled,
      unchanged: a.unchanged,
      first: a.first.selected,
      second: a.second.selected,
      clipboard: a.clipboard,
      pasted: a.pasted,
    });
    a.stage = "done";
  } catch (e) {
    if (a.stage === "first" || a.stage === "second")
      a.seedUnchanged = await clipboard.read().then(
        (t) => t === seed,
        () => null,
      );
    await shot("stop").catch(() => {});
    if (
      e instanceof Error &&
      ((["open", "first", "second"].includes(a.stage) &&
        [
          "TimeoutError",
          "NoSuchFrameError",
          "StaleElementReferenceError",
          "MoveTargetOutOfBoundsError",
          "ElementClickInterceptedError",
        ].includes(e.name)) ||
        (a.stage === "clipboard" && !(e instanceof Blocked)))
    )
      throw new Blocked("教程或手势前置未确认 " + a.stage + " " + e.message);
    throw e;
  } finally {
    await d.switchTo().defaultContent();
  }
}
