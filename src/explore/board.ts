import assert from "node:assert/strict";
import type { WebElement } from "selenium-webdriver";
import { browser, visible } from "../pages";
import { Blocked } from "../results";
import { onSelection, stableText, type SelectionSample } from "./selection";
type Drag = {
  el: WebElement;
  left: number;
  right: number;
  middle: number;
  y: number;
  text: string;
  hit: boolean;
  document: string;
  fonts: string;
  body: number;
  box: string;
};

// Start in the Board Docs webview. Use the hydrated page body, never the navigation title.
export async function boardGesture(a: any) {
  const d = browser.driver;
  await d.switchTo().frame(await visible("#board-docs-iframe"));
  const samples: SelectionSample[] = (a.bodySamples = []);
  const t0 = Date.now();
  const target = await d
    .wait(
      async () => {
        const x = await d.executeScript<Drag | null>(() => {
          if (!document.body) return null;
          const walker = document.createTreeWalker(
            document.body,
            NodeFilter.SHOW_TEXT,
          );
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const el = n.parentElement,
              match = n.textContent?.match(/\bRISC-V\b/);
            if (
              !el ||
              !match ||
              match.index === undefined ||
              !el.closest("h1,h2,main p,[role=main] p,.vp-doc p") ||
              el.closest(
                "header,nav,footer,a,button,aside,[hidden],[aria-hidden=true]",
              ) ||
              getComputedStyle(el).userSelect === "none"
            )
              continue;
            const range = document.createRange();
            range.setStart(n, match.index);
            range.setEnd(n, match.index + match[0].length);
            const box = el.getBoundingClientRect(),
              rect = range.getClientRects()[0];
            if (
              !rect ||
              rect.width < 25 ||
              rect.height < 8 ||
              rect.left < 0 ||
              rect.top < 0 ||
              rect.bottom > innerHeight ||
              rect.right > innerWidth
            )
              continue;
            const cx = Math.floor(
              (Math.max(0, box.left) + Math.min(innerWidth, box.right)) / 2,
            );
            const cy = Math.floor(
              (Math.max(0, box.top) + Math.min(innerHeight, box.bottom)) / 2,
            );
            const left = Math.ceil(rect.left + 1),
              right = Math.floor(rect.right - 1);
            const y = Math.floor(rect.top + rect.height / 2),
              middle = Math.floor((left + right) / 2);
            const hit = [left, middle, right].every((px) =>
              el.contains(document.elementFromPoint(px, y)),
            );
            return {
              el,
              text: match[0],
              left: left - cx,
              right: right - cx,
              middle: middle - cx,
              y: y - cy,
              hit,
              document: document.readyState,
              fonts: document.fonts.status,
              body: document.body.innerText.length,
              box: [left, y, right, cx, cy].join(","),
            };
          }
          return null;
        });
        if (!x) return false;
        const { el, left, right, middle, y, ...observation } = x;
        samples.push({
          ...observation,
          ms: Date.now() - t0,
          element: await el.getId(),
        });
        return stableText(samples.slice(-3)) ? x : false;
      },
      25000,
      "Board Docs 未出现稳定且可见的正文",
      350,
    )
    .catch((e: Error) => {
      if (e.name === "TimeoutError")
        throw new Blocked("Board Docs 外部正文未就绪，详见 bodySamples");
      throw e;
    });
  if (!target) throw new Blocked("未获得可见的正文目标");
  a.text = await d.executeScript("return document.body.innerText");
  const origin = target.el;
  await d
    .actions()
    .move({ origin, x: target.left, y: target.y })
    .press()
    .move({ origin, x: target.right, y: target.y, duration: 350 })
    .release()
    .perform();
  a.selected = await d.executeScript("return getSelection()?.toString()");
  if (a.selected !== target.text) throw Error("正文鼠标拖选未命中，停止右击");
  await d.executeScript(() => {
    document.addEventListener(
      "contextmenu",
      (event) => {
        const s = getSelection();
        const rects = s?.rangeCount
          ? Array.from(s.getRangeAt(0).getClientRects())
          : [];
        (window as any).__p3Context = {
          trusted: event.isTrusted,
          selection: s?.toString(),
          x: event.clientX,
          y: event.clientY,
          inside: rects.some(
            (r) =>
              event.clientX >= r.left &&
              event.clientX <= r.right &&
              event.clientY >= r.top &&
              event.clientY <= r.bottom,
          ),
        };
      },
      { capture: true, once: true },
    );
  });
  await d
    .actions()
    .move({ origin, x: target.middle, y: target.y })
    .contextClick()
    .perform();
  await d.sleep(500);
  a.event = await d.executeScript("return window.__p3Context");
  a.retained = await d.executeScript("return getSelection()?.toString()");
  if (!onSelection(a.event, a.selected))
    throw Error("未核实正文选区内的可信右键事件");
  assert.equal(a.retained, a.selected, "右击后选区丢失");
  await d.switchTo().parentFrame();
}
