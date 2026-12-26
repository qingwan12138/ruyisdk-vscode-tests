import type { WebElement } from "selenium-webdriver";
import { WebView } from "vscode-extension-tester";
import { browser, visible } from "../pages";
import { need } from "../reach/judge";
import { stableText } from "../explore/selection";
import { origin } from "./article-judge";
import {
  requireEdge,
  requireDrag,
  type Menu,
  type Surface,
  type Gesture,
  type Trace,
} from "./edge-judge";

export type Shot = (label: string) => Promise<void>;
export async function panel() {
  await browser.driver.switchTo().defaultContent();
  await new WebView().switchToFrame(12000);
}
export async function content(page: Surface) {
  // Call from the VS Code Webview. Only the board's plain text is in a child
  // document. Its Copy button belongs to the enclosing VS Code Webview.
  if (page === "board")
    await browser.driver.switchTo().frame(await visible("#board-docs-iframe"));
}
export async function leaveContent(page: Surface) {
  if (page === "board") await browser.driver.switchTo().parentFrame();
}

export function readMenu() {
  return browser.driver.executeScript<Menu>(() => {
    const root = document.querySelector<HTMLElement>(
      "#context-menu,#contextMenu",
    );
    const copy = root?.querySelector<HTMLButtonElement>(
      "#copy-selection,#copySelection",
    );
    const box = (el?: Element | null) => {
      const { left, top, right, bottom } =
        el?.getBoundingClientRect() ?? new DOMRect();
      return { left, top, right, bottom };
    };
    const shown = (el?: Element | null) =>
      !!(
        el?.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
        el.getBoundingClientRect().height > 0
      );
    const b = box(copy);
    return {
      width: innerWidth,
      height: innerHeight,
      devicePixelRatio,
      visualWidth: visualViewport?.width,
      visualHeight: visualViewport?.height,
      clientWidth: document.documentElement.clientWidth,
      clientHeight: document.documentElement.clientHeight,
      offsetWidth: root?.offsetWidth,
      offsetHeight: root?.offsetHeight,
      position: root?.style.cssText,
      rect: box(root),
      button: b,
      theme: document.body.dataset.vscodeThemeId || document.body.className,
      contrasting:
        document.body.classList.contains("vscode-high-contrast") ||
        document.body.dataset.vscodeThemeKind === "vscode-high-contrast",
      visible: shown(root) || shown(copy),
      enabled:
        !!copy && !copy.disabled && !copy.closest('[aria-disabled="true"]'),
      item: shown(copy) ? copy!.innerText.trim() : "",
      labels: Array.from(
        root?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
      )
        .filter(shown)
        .map((e) => e.innerText.trim()),
      clear:
        !!copy &&
        [
          [(b.left + b.right) / 2, (b.top + b.bottom) / 2],
          [b.left + 3, b.top + 3],
          [b.right - 3, b.bottom - 3],
        ].every(([x, y]) => copy.contains(document.elementFromPoint(x, y))),
    };
  });
}

export async function observe() {
  await browser.driver.executeScript(() => {
    const w = window as any;
    if (w.__edgeTrace) return;
    w.__edgeTrace = [];
    const record = (e: Event, extra = {}) => {
      w.__edgeTrace.push({
        type: e.type,
        trusted: e.isTrusted,
        focused: document.hasFocus(),
        at: Date.now(),
        ...extra,
      });
    };
    // Passive evidence only. In particular focus is measured on the Webview
    // window itself, not a transient blur on a child element.
    const passive = { capture: true, passive: true };
    window.addEventListener("blur", (e) => record(e), { passive: true });
    window.addEventListener("focus", (e) => record(e), { passive: true });
    document.addEventListener("scroll", (e) => record(e), passive);
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") record(e, { type: e.key });
      },
      passive,
    );
    document.addEventListener(
      "click",
      (e) => {
        const target = e.target as Element | null;
        record(e, {
          x: e.clientX,
          y: e.clientY,
          copy: !!target?.closest("button#copy-selection,button#copySelection"),
          outside: !!target && !target.closest("#context-menu,#contextMenu"),
        });
      },
      passive,
    );
  });
}
export function trace() {
  return browser.driver.executeScript<{
    events: Trace[];
    focused: boolean;
    y: number;
  }>(() => {
    const events = (window as any).__edgeTrace;
    if (!Array.isArray(events)) throw Error("S017 观察期间页面已替换");
    return { events, focused: document.hasFocus(), y: scrollY };
  });
}

// Selenium includes a wheel action, but the current @types release omits it.
export async function wheel(delta: number) {
  const d = browser.driver;
  const anchor = await d.executeScript<WebElement | null>(
    () => document.scrollingElement,
  );
  need(anchor, "没有可确认的页面滚动容器");
  const actions = d.actions() as unknown as {
    scroll(
      x: number,
      y: number,
      dx: number,
      dy: number,
      el: WebElement,
      duration: number,
    ): { perform(): Promise<void> };
  };
  // ChromeDriver's wheel uses display pixels. At window.zoomLevel -1 a
  // 38-pixel tick moved the document by 45.6 CSS pixels in run 51961784789.
  const scale = await d.executeScript<number>("return devicePixelRatio");
  await actions
    .scroll(0, 0, 0, Math.round(delta * scale), anchor, 90)
    .perform();
  await d.sleep(320);
}

type Measure = {
  width: number;
  height: number;
  scroll: number;
  max: number;
  delta: number;
  body: number;
  text: string;
  fonts: string;
  document: string;
  box: string;
  el: WebElement;
  hit: boolean;
  left: number;
  right: number;
  y: number;
  near: number;
};

function measure(page: Surface, avoid: string[], path: string) {
  return browser.driver.executeScript<Measure | null>(
    (kind: Surface, exclude: string[], site: string, article: string) => {
      if (
        kind === "board" &&
        (location.origin !== site ||
          decodeURIComponent(
            location.pathname + location.hash.split("?")[0],
          ) !== article)
      )
        return null;
      const root = document.scrollingElement;
      if (
        !root ||
        document.readyState !== "complete" ||
        document.fonts.status !== "loaded"
      )
        return null;
      const w = innerWidth,
        h = innerHeight,
        max = root.scrollHeight - root.clientHeight;
      const selector =
        kind === "home"
          ? "header .subtitle,.card p"
          : kind === "news"
            ? "#content p,#content li"
            : "article p,article li,.markdown-body p,.vp-doc p,.doc-content p";
      const unsafe =
        "button,a,input,select,form,textarea,[role=button],[role=link],[contenteditable=true],code,pre,nav,footer,aside,[aria-hidden=true]";
      let best: unknown = null,
        score = Infinity;
      for (const p of document.querySelectorAll<HTMLElement>(selector)) {
        if (
          !p.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          }) ||
          p.getBoundingClientRect().right < w * 0.78
        )
          continue;
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const el = node.parentElement;
          if (
            !el ||
            el.closest(unsafe) ||
            getComputedStyle(el).userSelect === "none" ||
            getComputedStyle(el).cursor === "pointer"
          )
            continue;
          // Range is only for measuring glyphs. WebDriver performs the selection.
          const range = document.createRange();
          for (const m of (node.textContent ?? "").matchAll(
            /[\p{L}\p{N}]{3,8}/gu,
          )) {
            let text = m[0];
            // Keep a different selection possible even when the only word at
            // this edge is short. Freeze the complete phrase before dragging.
            if (exclude.includes(text) && text.length === 3) {
              const prefix = (node.textContent ?? "")
                .slice(0, m.index)
                .match(/[\p{L}\p{N}]{2,12} +$/u);
              if (prefix) text = prefix[0] + text;
            }
            while (text.length && exclude.includes(text))
              text = Array.from(text).slice(1).join("");
            if (text.length < 3) continue;
            const end = m.index! + m[0].length;
            range.setStart(node, end - text.length);
            range.setEnd(node, end);
            const rs = range.getClientRects(),
              r = rs[0];
            if (
              rs.length !== 1 ||
              r.width < 16 ||
              r.height < 8 ||
              r.left < 0 ||
              r.right > w - 2
            )
              continue;
            const x1 = Math.ceil(r.left + 1),
              x2 = Math.floor(r.right - 1),
              x = Math.floor(r.right - 5),
              y = Math.floor((r.top + r.bottom) / 2);
            if (w - x > Math.min(w * 0.215, 117)) continue;
            // Keep the drag inside the original bottom 12% / 40px bound,
            // away from Blink's auto-scroll strip. Verify the actual right
            // click against the original bound independently after dragging.
            const gap = Math.min(36, Math.floor(h * 0.12) - 4);
            const delta = y - (h - gap),
              desired = scrollY + delta;
            if (desired < -2 || desired > max + 2) continue;
            const here = Math.abs(delta) <= 2;
            const hit =
              here &&
              [x1, x, x2].every((px) =>
                el.contains(document.elementFromPoint(px, y)),
              );
            if (here && !hit) continue;
            const cost = (hit ? 0 : 200 + Math.abs(delta)) + w - x;
            if (cost >= score) continue;
            const b = el.getClientRects()[0];
            const cx = Math.floor(
                (Math.max(0, b.left) + Math.min(w, b.right)) / 2,
              ),
              cy = Math.floor((Math.max(0, b.top) + Math.min(h, b.bottom)) / 2);
            score = cost;
            best = {
              width: w,
              height: h,
              scroll: scrollY,
              max,
              delta,
              body: document.body.innerText.length,
              text,
              fonts: document.fonts.status,
              document: document.readyState,
              hit,
              el,
              left: x1 - cx,
              right: x2 - cx,
              near: x - cx,
              y: y - cy,
              box: [x1, x2, x, y, cx, cy].join(","),
            };
          }
        }
      }
      return best;
    },
    page,
    avoid,
    origin,
    path,
  );
}

export async function edgeGesture(
  page: Surface,
  proof: any,
  shot: Shot,
  avoid: string[],
  path: string,
) {
  const d = browser.driver,
    start = Date.now();
  proof.samples = [];
  const target = await d.wait(
    async () => {
      const m = await measure(page, avoid, path);
      if (!m) return false;
      const { el, ...row } = m;
      proof.samples.push({
        ...row,
        ms: Date.now() - start,
        element: await el.getId(),
      });
      if (!m.hit) {
        if (proof.samples.length > 12) return false;
        await wheel(m.delta);
        return false;
      }
      return stableText(proof.samples.slice(-3)) && (await el.isDisplayed())
        ? m
        : false;
    },
    8000,
    "没有适合窗口右下边缘选择的稳定可见文字",
    340,
  );
  need(target, "页面的边缘文本不可达");
  const { el, left, right, y, near, text, width, height } = target;
  Object.assign(proof, { width, height, expected: text });
  if (await d.executeScript("return !!getSelection()?.toString()")) {
    const before = await trace();
    await d.actions().move({ origin: el, x: near, y }).click().perform();
    await d.sleep(560);
    const after = await trace();
    proof.clear = {
      events: after.events.slice(before.events.length),
      focused: after.focused,
      collapsed: await d.executeScript("return getSelection()?.isCollapsed"),
    };
    need(
      proof.clear.focused &&
        proof.clear.collapsed &&
        proof.clear.events.some(
          (e: Trace) => e.type === "click" && e.trusted,
        ) &&
        !(await d.executeScript("return !!getSelection()?.toString()")),
      "旧选区未清除",
    );
  }
  await d.executeScript(() => {
    const drag = { startScroll: scrollY, events: [] as unknown[] };
    (window as any).__edgeDrag = drag;
    for (const type of ["mousedown", "mouseup"] as const)
      document.addEventListener(
        type,
        (e) =>
          drag.events.push({
            type: e.type,
            trusted: e.isTrusted,
            button: e.button,
            x: e.clientX,
            y: e.clientY,
          }),
        { passive: true, capture: true, once: true },
      );
  });
  await d
    .actions()
    .move({ origin: el, x: left, y })
    .press()
    .move({ origin: el, x: right, y, duration: 0 })
    .release()
    .perform();
  proof.drag = await d.executeScript(
    "return {...window.__edgeDrag,endScroll:scrollY}",
  );
  proof.selected = await d.executeScript("return getSelection()?.toString()");
  await shot("selected");
  requireDrag(proof.drag, text, proof.selected, avoid);
  await d.executeScript(() => {
    const w = window as any;
    w.__edgeRight = null;
    document.addEventListener(
      "contextmenu",
      (e) => {
        const s = getSelection();
        const rects = s?.rangeCount
          ? [...s.getRangeAt(0).getClientRects()]
          : [];
        w.__edgeRight = {
          x: e.clientX,
          y: e.clientY,
          selection: s?.toString(),
          trusted: e.isTrusted && e.button === 2,
          inside: rects.some(
            (r) =>
              e.clientX >= r.left &&
              e.clientX <= r.right &&
              e.clientY >= r.top &&
              e.clientY <= r.bottom,
          ),
        };
      },
      { capture: true, once: true, passive: true },
    );
  });
  await d.actions().move({ origin: el, x: near, y }).contextClick().perform();
  await d.sleep(440);
  proof.event = await d.executeScript("return window.__edgeRight");
  proof.retained = await d.executeScript("return getSelection()?.toString()");
  await shot("right");
  requireEdge(proof as Gesture);
}

// Use an unambiguous, inert paragraph or background outside the menu. Never
// click links, form controls, assistant affordances or child-frame overlays.
export async function outside(menu: Menu) {
  const d = browser.driver;
  const hit = await d.executeScript<{
    el: WebElement;
    x: number;
    y: number;
  } | null>((r: Menu["rect"]) => {
    for (const fy of [0.45, 0.6, 0.7, 0.35, 0.22])
      for (const fx of [0.5, 0.35, 0.73, 0.17]) {
        const x = Math.floor(innerWidth * fx),
          y = Math.floor(innerHeight * fy);
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
          continue;
        const el = document.elementFromPoint(x, y);
        if (
          !el ||
          !el.matches("p,li,h1,h2,h3,article,section,main,body,div") ||
          el.closest(
            "button,a,input,select,form,textarea,[role=button],[role=link],[onclick],[tabindex],nav,aside,footer,[contenteditable=true]",
          ) ||
          getComputedStyle(el).cursor === "pointer"
        )
          continue;
        const b = el.getClientRects()[0];
        return {
          el,
          x:
            x -
            Math.floor(
              (Math.max(0, b.left) + Math.min(innerWidth, b.right)) / 2,
            ),
          y:
            y -
            Math.floor(
              (Math.max(0, b.top) + Math.min(innerHeight, b.bottom)) / 2,
            ),
        };
      }
    return null;
  }, menu.rect);
  need(hit, "没有可确认的非交互菜单外区域");
  await d
    .actions()
    .move({ origin: hit.el, x: hit.x, y: hit.y })
    .click()
    .perform();
}
