import fs from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { By, Key, TextEditor, Workbench } from "vscode-extension-tester";
import { cfg, browser, frame, visible } from "../pages";
import { Blocked } from "../results";
import { openNews } from "../news";
import { assertCopy } from "./proof";

const shot = async (name: string) =>
  fs.writeFileSync(
    join(cfg.out, name + ".png"),
    await browser.driver.takeScreenshot(),
    "base64",
  );
async function menu(selector: string) {
  const nodes = await browser.driver.findElements(By.css(selector));
  const visible = [];
  for (const node of nodes)
    if (await node.isDisplayed())
      visible.push({ node, label: (await node.getText()).trim() });
  return visible;
}
const outer =
  ".context-view .action-menu-item .action-label,.context-view .monaco-menu .action-label";
async function cards(a: any) {
  const d = browser.driver;
  await openNews();
  await frame(async () => {
    const card = await visible(".card");
    a.before = await (await visible("#toggleFilter")).getText();
    await d.executeScript(() => {
      document.addEventListener(
        "contextmenu",
        (event) => {
          (window as any).__p3Context = {
            trusted: event.isTrusted,
            prevented: event.defaultPrevented,
          };
        },
        { once: true },
      );
    });
    await d.actions().contextClick(card).perform();
    await d.sleep(500);
    a.context = await d.executeScript("return window.__p3Context");
    a.inner = (await menu("[role=menuitem]")).map((x) => x.label);
  });
  a.outer = (await menu(outer)).map((x) => x.label);
  await shot("cards-menu");
  assert.deepEqual(a.context, { trusted: true, prevented: true });
  assert.deepEqual([...a.outer, ...a.inner], []);
  await frame(async () => {
    await (await visible("#toggleFilter")).click();
  });
  await d.sleep(900);
  await frame(async () => {
    a.filtered = await (await visible("#toggleFilter")).getText();
    assert.equal(a.before, "Show Unread");
    assert.equal(a.filtered, "Show All");
    a.readCards = (await d.findElements(By.css(".card:not(.unread)"))).length;
    assert.equal(a.readCards, 0);
    await (await visible("#toggleFilter")).click();
  });
  await d.sleep(900);
  await frame(async () => {
    a.after = await (await visible("#toggleFilter")).getText();
  });
  assert.equal(a.after, a.before);
}

export async function probe(id: string, a: any) {
  if (id === "P3-CARDS") return cards(a);
  const d = browser.driver,
    board = id === "P3-BOARD",
    readonly = id === "P3-READONLY";
  const wb = new Workbench();
  const clipboard = (await import("clipboardy")).default;
  const seed = "P3-" + randomUUID();
  await clipboard.write(seed);
  assert.equal(await clipboard.read(), seed);
  await wb.executeCommand("RuyiSDK: Show Home Page");
  await d.wait(
    async () =>
      (await (await visible(".tab.active")).getText()).trim() === "RuyiSDK",
    15000,
  );
  if (board) {
    await frame(async () => {
      await (await visible("button[onclick*=openBoardDocs]")).click();
    });
    await d.wait(
      async () =>
        /RuyiSDK Examples/.test(await (await visible(".tab.active")).getText()),
      15000,
    );
  }
  await frame(async () => {
    if (board) {
      await d.switchTo().frame(await visible("#board-docs-iframe"));
      const loaded = await d
        .wait(
          async () =>
            d.executeScript<boolean>(() =>
              /RISC-V|RuyiSDK Board Docs|Milk-V/.test(
                document.body?.innerText ?? "",
              ),
            ),
          25000,
        )
        .catch(() => false);
      if (!loaded) throw new Blocked("外部 Board Docs 正文不可读");
    } else await visible("h1");
    const target = await d.executeScript<any>((nested: boolean) => {
      const walker = document.createTreeWalker(
        nested ? document.body : document.querySelector("h1")!,
        NodeFilter.SHOW_TEXT,
      );
      let n: Node | null;
      while ((n = walker.nextNode())) {
        const el = n.parentElement!;
        if (
          !el.offsetWidth ||
          !el.offsetHeight ||
          !n.textContent
            ?.trim()
            .match(nested ? /RuyiSDK Board Docs|RISC-V|Milk-V/ : /RuyiSDK/)
        )
          continue;
        el.scrollIntoView({ block: "center" });
        const range = document.createRange();
        range.selectNodeContents(n);
        const rect = range.getClientRects()[0];
        if (!rect || rect.width < 10) continue;
        const s = getSelection()!;
        s.removeAllRanges();
        s.addRange(range);
        const box = el.getBoundingClientRect();
        document.addEventListener(
          "contextmenu",
          (event) => {
            (window as any).__p3Context = {
              trusted: event.isTrusted,
              selection: getSelection()?.toString(),
            };
          },
          { once: true, capture: true },
        );
        return {
          el,
          text: s.toString(),
          x: Math.round(
            rect.left + rect.width / 2 - (box.left + box.width / 2),
          ),
          y: Math.round(
            rect.top + rect.height / 2 - (box.top + box.height / 2),
          ),
        };
      }
      return null;
    }, board);
    if (!target?.text) throw new Blocked("未找到可选文本");
    a.selected = target.text;
    await d
      .actions()
      .move({ origin: target.el, x: target.x, y: target.y })
      .contextClick()
      .perform();
    await d.sleep(500);
    a.event = await d.executeScript("return window.__p3Context");
    a.retained = await d.executeScript("return getSelection()?.toString()");
    if (!a.event?.trusted || a.event.selection !== a.selected)
      throw Error("未捕获在实际选区上的原生右键");
    assert.equal(a.retained, a.selected);
    if (board) await d.switchTo().parentFrame();
    const items = await menu("[role=menuitem]");
    a.inside = items.map((x) => x.label);
    await shot("selection-menu");
    if (readonly) {
      assert.deepEqual(a.inside, ["Copy"]);
      const content = () =>
        d.executeScript("return document.querySelector('h1').innerText");
      a.before = await content();
      await d.actions().sendKeys(Key.ESCAPE).perform();
      await d.sleep(300);
      a.dismissed = (await menu("[role=menuitem]")).length === 0;
      assert.ok(a.dismissed);
      await d
        .actions()
        .keyDown(Key.CONTROL)
        .sendKeys("x")
        .keyUp(Key.CONTROL)
        .perform();
      await d
        .actions()
        .keyDown(Key.CONTROL)
        .sendKeys("v")
        .keyUp(Key.CONTROL)
        .perform();
      a.after = await content();
      assert.equal(a.before, a.after);
      a.clipboardUnchanged = (await clipboard.read()) === seed;
      assert.ok(a.clipboardUnchanged);
    } else {
      const copy = items.find((x) => x.label === "Copy");
      if (copy) {
        await copy.node.click();
        a.menu = "webview";
      }
    }
  });
  if (!a.menu) {
    const items = await menu(outer);
    a.outside = items.map((x) => x.label);
    if (readonly) {
      assert.deepEqual(a.outside, []);
      return;
    }
    const copy = items.find((x) => x.label === "Copy");
    if (copy) {
      await copy.node.click();
      a.menu = "workbench";
    }
  }
  assert.ok(a.menu, board ? "#311 开发板正文右键无 Copy" : "首页右键无 Copy");
  await d
    .wait(async () => (await clipboard.read()) !== seed, 5000, "剪贴板未更新")
    .catch(() => assert.fail("Copy 未写入剪贴板"));
  a.clip = await clipboard.read();
  assert.equal(a.clip, a.selected);
  // The command palette also matches "New Text File Comparison" on newer Code.
  await d
    .actions()
    .keyDown(Key.CONTROL)
    .sendKeys("n")
    .keyUp(Key.CONTROL)
    .perform();
  await d.wait(
    async () => {
      a.destination = await (await visible(".tab.active")).getText();
      return /^Untitled-\d+$/.test(a.destination.trim());
    },
    12000,
    "没有独立的未命名文本编辑器",
  );
  await visible(".editor-instance .monaco-editor.focused");
  await d
    .actions()
    .keyDown(Key.CONTROL)
    .sendKeys("v")
    .keyUp(Key.CONTROL)
    .perform();
  await d.sleep(500);
  await shot("paste");
  // Ensure an editor that never received a paste cannot pass by reading the existing clipboard.
  await clipboard.write("P3-verify-" + randomUUID());
  a.pasted = await new TextEditor().getText();
  assertCopy(a.selected, a.retained, !!a.menu, a.pasted);
}
