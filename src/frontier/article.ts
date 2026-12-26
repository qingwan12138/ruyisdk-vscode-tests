import assert from "node:assert/strict";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { WebElement } from "selenium-webdriver";
import { By, Key, WebView, Workbench } from "vscode-extension-tester";
import { browser, cfg, frame, visible } from "../pages";
import { Blocked, category } from "../results";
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
const ctrl = (key: string) =>
  browser.driver
    .actions()
    .keyDown(Key.CONTROL)
    .sendKeys(key)
    .keyUp(Key.CONTROL)
    .perform();
const focused = ".editor-instance .monaco-editor.focused";

// Keep the board iframe visible in group 1. The VSIX does not opt into
// retainContextWhenHidden, so opening a tab over it can reload the tutorial.
async function paste(
  proof: any,
  previous: string | undefined,
  shot: (label: string) => Promise<void>,
) {
  const d = browser.driver,
    clipboard = (await import("clipboardy")).default;
  await enter("workbench");
  await ctrl("2");
  await d.wait(
    () =>
      d.executeScript<boolean>(() => {
        const groups = Array.from(
          document.querySelectorAll(".editor-group-container"),
        );
        const board = groups.find(
          (g) =>
            g.querySelector<HTMLElement>(".tab.active")?.innerText.trim() ===
            "RuyiSDK Examples",
        );
        return (
          groups.length === 2 &&
          !!board &&
          groups.some((g) => g !== board && g.classList.contains("active"))
        );
      }),
    8500,
    "未获得独立的第二编辑器组",
  );
  await ctrl("n");
  await d.wait(
    async () => {
      proof.destination = await d.executeScript<string>(
        (s: string) =>
          document
            .querySelector(s)
            ?.closest(".editor-group-container")
            ?.querySelector<HTMLElement>(".tab.active .label-name")
            ?.innerText.trim() ?? "",
        focused,
      );
      return (
        /^Untitled-\d+$/.test(proof.destination) &&
        proof.destination !== previous
      );
    },
    12000,
    "未看到新的纯文本编辑器",
  );
  await visible(focused);
  const lines = () =>
    d.executeScript<string[]>(
      (s: string) =>
        Array.from(
          document.querySelectorAll(s + " .view-line"),
          (l) => l.textContent?.trim() ?? "",
        ),
      focused,
    );
  proof.blank = await d.wait(
    async () => {
      const content = await lines();
      return content.length === 1 && content[0] === "";
    },
    5000,
    "不能确认独立编辑器初始为空白",
  );
  assert.equal(await clipboard.read(), proof.selected, "粘贴前剪贴板发生改变");
  await ctrl("v");
  await d.wait(
    async () => (await lines()).some(Boolean),
    5000,
    "粘贴后没有显示文本",
  );
  await shot("paste");
  // Read from the same focused editor, with a different clipboard value
  // first. A no-op paste or recopy cannot return the original selection.
  const sentinel = "P3-after-" + randomUUID();
  await clipboard.write(sentinel);
  need((await clipboard.read()) === sentinel, "独立读回前剪贴板不可用");
  await visible(focused);
  await ctrl("a");
  await ctrl("c");
  await d.wait(
    async () => (await clipboard.read()) !== sentinel,
    4500,
    "无法从目标编辑器读回",
  );
  proof.pasted = await clipboard.read();
  assert.equal(proof.pasted, proof.selected, "粘贴到独立编辑器后内容有误");
}

async function copy(proof: any, seed: string) {
  const d = browser.driver,
    clipboard = (await import("clipboardy")).default;
  await enter(proof.menu.layer);
  const selected = checkMenu(await items(proof.menu.layer));
  assert.equal(selected.label, proof.menu.label);
  need(
    (await selected.el.isDisplayed()) && (await selected.el.isEnabled()),
    "Copy 已消失",
  );
  assert.equal(await clipboard.read(), seed, "点击复制前剪贴板已变化");
  await selected.el.click();
  await d
    .wait(async () => (await clipboard.read()) !== seed, 6000, "复制后没有写入")
    .catch((e: Error) => {
      if (e.name !== "TimeoutError") throw e;
      assert.fail("点击 Copy 未更新剪贴板");
    });
  proof.clipboard = await clipboard.read();
  assert.equal(
    proof.clipboard,
    proof.selected,
    "剪贴板与当次选区不符，停止粘贴",
  );
  need((await menus()).length === 0, "点击 Copy 后仍有旧菜单");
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
  let seed = "P3-article-" + randomUUID();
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
    const originalDocument = await (
      await d.findElement(By.css("body"))
    ).getId();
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
    a.escapeObserved = layers.some((layer) =>
      a.escapeEvents[layer]?.some((p: any) => p.trusted && p.focus),
    );
    need(a.escapeObserved, "未记录当前窗口的真实 Esc");
    a.escapeVerdict = a.cancelled ? "passed" : "failed";
    assert.ok(a.unchanged, "取消前后剪贴板被改写");
    if (a.cancelled) {
      // A working Esc closes the first menu. Open it again with an actual
      // gesture on the same text rather than dropping the first paste check.
      a.stage = "reopen";
      await gesture(a, "reopen", shot);
      need(
        a.reopen.selected === a.first.selected,
        "退出后首次复制选区发生变化",
      );
      a.reopen.menu = await readMenu(a.reopen);
      assert.equal(a.reopen.menu.layer, a.first.menu.layer);
      await shot("reopen-menu");
    }
    a.stage = "first-copy";
    await copy(a.first, seed);
    a.firstCopied = a.first.clipboard;
    await shot("first-copy");
    a.stage = "first-paste";
    await paste(a.first, undefined, (label) => shot("first-" + label));
    a.firstPasted = a.first.pasted;
    await ctrl("1");
    await visible(".editor-group-container.active .tab.active");
    await enter("document");
    a.sameDocument =
      originalDocument ===
      (await (await d.findElement(By.css("body"))).getId());
    need(a.sameDocument, "粘贴后教程文档被重新加载，无法复验同一文档旧选区");
    seed = "P3-article-second-" + randomUUID();
    await clipboard.write(seed);
    need((await clipboard.read()) === seed, "第二次复制前无法重新隔离剪贴板");
    a.stage = "second";
    await gesture(a, "second", shot, a.first.selected);
    const menu = (a.second.menu = await readMenu(a.second));
    await shot("second-menu");
    a.stage = "copy";
    assert.equal(menu.layer, a.first.menu.layer, "相同正文的菜单层次发生变化");
    await copy(a.second, seed);
    a.clipboard = a.second.clipboard;
    await shot("second-copy");
    a.stage = "paste";
    await paste(a.second, a.first.destination, shot);
    a.pasted = a.second.pasted;
    a.destination = a.second.destination;
    a.selectionVerified =
      a.firstPasted === a.first.selected &&
      a.firstCopied === a.first.selected &&
      a.first.destination !== a.second.destination &&
      a.pasted === a.second.selected &&
      a.clipboard === a.second.selected &&
      a.second.selected !== a.first.selected;
    a.stage = "verdict";
    assert.ok(a.cancelled, "文章菜单未响应用户 Esc");
    checkCopy({
      cancelled: a.cancelled,
      unchanged: a.unchanged,
      first: a.first.selected,
      second: a.second.selected,
      firstCopied: a.firstCopied,
      firstPasted: a.firstPasted,
      firstDestination: a.first.destination,
      destination: a.second.destination,
      firstBlank: a.first.blank,
      blank: a.second.blank,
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
    const missing =
      e instanceof Error &&
      ((["open", "first", "second", "reopen", "first-paste", "paste"].includes(
        a.stage,
      ) &&
        [
          "TimeoutError",
          "NoSuchFrameError",
          "StaleElementReferenceError",
          "MoveTargetOutOfBoundsError",
          "ElementClickInterceptedError",
        ].includes(e.name)) ||
        (a.stage === "clipboard" && !(e instanceof Blocked)));
    if (a.escapeVerdict === "failed" && a.stage !== "verdict") {
      // A later prerequisite problem must not overwrite a trusted Esc and
      // an independently observed menu that stayed open.
      a.followup = {
        stage: a.stage,
        status: missing
          ? "blocked"
          : e instanceof assert.AssertionError
            ? "failed"
            : category(e),
        error: String(e),
      };
      assert.fail("文章菜单未响应用户 Esc。后续 " + a.stage + " " + String(e));
    }
    if (missing)
      throw new Blocked("教程或手势前置未确认 " + a.stage + " " + e.message);
    throw e;
  } finally {
    await d.switchTo().defaultContent();
  }
}
