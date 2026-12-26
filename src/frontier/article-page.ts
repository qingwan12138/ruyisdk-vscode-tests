import type { WebElement } from "selenium-webdriver";
import { browser } from "../pages";
import { stableText, type SelectionSample } from "../explore/selection";
import { need } from "../reach/judge";
import {
  articleReady,
  candidate,
  checkCleared,
  checkGesture,
  origin,
  type Page,
  type Target,
} from "./article-judge";

type Row = Target & { el: WebElement };
type Shot = (label: string) => Promise<void>;
const stale = (e: unknown) =>
  e instanceof Error && e.name === "StaleElementReferenceError";

// Only measure controls and text. All navigation, selection, cancellation
// and copying are native user gestures via the driver.
function entries() {
  return browser.driver.executeScript<{
    origin: string;
    ready: boolean;
    rows: Row[];
  }>((site: string) => {
    const result = {
      origin: location.origin,
      ready: false,
      rows: [] as unknown[],
    };
    if (
      location.origin !== site ||
      !document.body ||
      document.readyState !== "complete" ||
      document.fonts.status !== "loaded"
    )
      return result;
    result.ready = true;
    const seen = new Set<HTMLElement>();
    for (const node of document.querySelectorAll<HTMLElement>(
      "a,button,[role=link],li,div,p,span,strong",
    )) {
      if (
        !/[·•]/.test(node.textContent ?? "") ||
        (node.textContent?.length ?? 0) > 150
      )
        continue;
      const el = node.closest<HTMLElement>("a,button,[role=link]") ?? node;
      if (seen.has(el)) continue;
      seen.add(el);
      const title = el.innerText.trim();
      let section: HTMLElement | null = el.parentElement;
      while (section && !/最近更新|recent updates/i.test(section.innerText))
        section = section.parentElement;
      if (!section || section.innerText.length > 850) continue;
      const area = section.innerText;
      const link = el instanceof HTMLAnchorElement;
      const kind = link
        ? "anchor"
        : el.matches("[role=link]")
          ? "link"
          : el.matches("button")
            ? "button"
            : getComputedStyle(el).cursor === "pointer"
              ? "pointer"
              : "";
      const r = el.getBoundingClientRect();
      const visible =
        el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        r.left >= 0 &&
        r.top >= 0 &&
        r.right <= innerWidth &&
        r.bottom <= innerHeight &&
        r.width > 10 &&
        r.height > 8;
      const center = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2,
      );
      const clear =
        !!center &&
        el.contains(center) &&
        (!center.closest("a,button,[role=link]") ||
          center.closest("a,button,[role=link]") === el);
      const allowed =
        !!kind &&
        !el.closest(
          "form,header,aside,nav,[download],[disabled],[aria-disabled=true]",
        ) &&
        !el.querySelector(
          "button,a,input,textarea,[role=button],[role=link]",
        ) &&
        !/助手|提问|chat|copilot|assistant|subscribe|download/i.test(
          [el.title, el.getAttribute("aria-label")].join(" "),
        );
      result.rows.push({
        el,
        title,
        area,
        kind,
        href: link ? el.href : "",
        target: el.getAttribute("target") ?? "",
        allowed,
        visible,
        clear,
      });
    }
    return result;
  }, origin);
}

export async function openArticle(a: any, shot: Shot) {
  const d = browser.driver;
  let prev = "",
    since = 0;
  const row = await d.wait(
    async () => {
      try {
        const res = await entries();
        a.home = {
          origin: res.origin,
          ready: res.ready,
          rows: res.rows.map(({ title, kind, visible, allowed, clear }) => ({
            title,
            kind,
            visible,
            allowed,
            clear,
          })),
        };
        const match = res.rows.find((c) => candidate(c));
        if (
          !match ||
          !(await match.el.isDisplayed()) ||
          !(await match.el.isEnabled())
        )
          return false;
        const id = JSON.stringify([
          await match.el.getId(),
          match.title,
          match.href,
        ]);
        if (id !== prev) {
          prev = id;
          since = Date.now();
        }
        return Date.now() - since >= 700 ? match : false;
      } catch (e) {
        if (!stale(e)) throw e;
        return false;
      }
    },
    28000,
    "官方首页未见稳定且可确认的站内教程",
    300,
  );
  need(row, "没有站内教程");
  const target = candidate(row);
  need(target, "无法确认文章入口");
  a.clicked = { title: row.title, kind: row.kind, target };
  await shot("home");
  const same = (await entries()).rows.find(
    (c) =>
      candidate(c) === target && c.href === row.href && c.title === row.title,
  );
  need(
    same && (await same.el.getId()) === (await row.el.getId()),
    "入口在点击前已改变",
  );
  await row.el.click();
  let last = "",
    start = 0;
  const page = await d.wait(
    async () => {
      const p = await pageInfo();
      a.lastPage = p;
      if (!articleReady(p, target)) return false;
      const key = JSON.stringify(p);
      if (key !== last) {
        last = key;
        start = Date.now();
      }
      return Date.now() - start >= 850 ? p : false;
    },
    30000,
    "未进入有标题和普通段落的站内教程",
    320,
  );
  need(page, "未确认独立文档");
  a.article = page;
  await shot("article");
}

function pageInfo() {
  return browser.driver.executeScript<Page>((site: string) => {
    const p = {
      origin: location.origin,
      path: "",
      ready: document.readyState,
      fonts: document.fonts.status,
      heading: "",
      landing: true,
      prose: 0,
      chars: 0,
    };
    if (p.origin !== site || !document.body) return p;
    p.path = location.pathname + location.hash.split("?")[0];
    try {
      p.path = decodeURIComponent(p.path);
    } catch {
      p.path = "";
    }
    const readable = (el: HTMLElement) =>
      !el.closest(
        "nav,aside,header,footer,[role=navigation],.sidebar,.hero,.recent-updates,.card,[aria-hidden=true]",
      ) &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      el.getBoundingClientRect().height > 0;
    const headings = Array.from(
      document.querySelectorAll<HTMLElement>(
        "h1,h2,h3,[role=heading],.article-title,.doc-title",
      ),
    )
      .filter(
        (el) =>
          readable(el) &&
          el.getBoundingClientRect().top < innerHeight &&
          el.getBoundingClientRect().bottom > 0,
      )
      .map((el) => el.innerText.trim())
      .filter((s) => s && !/^RuyiSDK Board Docs$/i.test(s));
    p.heading = headings.slice(0, 5).join(" / ").slice(0, 270);
    p.landing =
      /RuyiSDK\s*·\s*RISC-V|在 RISC-V 开发板上运行你的第一个程序/i.test(
        document.body.innerText,
      );
    const prose = Array.from(
      document.querySelectorAll<HTMLElement>(
        "p, article li, .markdown-body li, main li",
      ),
    ).filter(
      (el) =>
        readable(el) &&
        !el.closest("a,form,button,code,pre") &&
        el.innerText.trim().length >= 4,
    );
    p.prose = prose.length;
    p.chars = prose.reduce(
      (total, el) => total + el.innerText.trim().length,
      0,
    );
    return p;
  }, origin);
}

type Drag = Omit<SelectionSample, "ms" | "element"> & {
  el: WebElement;
  left: number;
  right: number;
  y: number;
  middle: number;
  paragraph: string;
  role: string;
};
function textTarget(previous: string) {
  return browser.driver.executeScript<Drag | null>(
    (site: string, before: string) => {
      if (location.origin !== site || !document.body) return null;
      const article =
        "article,.markdown-body,.vp-doc,.article-body,.doc-content,[class*=markdown]";
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(
          "p,article li,.markdown-body li,main li",
        ),
      );
      candidates.sort(
        (a, b) => Number(!!b.closest(article)) - Number(!!a.closest(article)),
      );
      for (const p of candidates) {
        if (
          (before && p.innerText.includes(before)) ||
          p.closest(
            "nav,aside,header,footer,a,form,button,code,pre,[role=navigation],.sidebar,.hero,.recent-updates,.card,[aria-hidden=true]",
          ) ||
          p.innerText.trim().length < 8 ||
          /^\d{4}-\d\d-\d\d$/.test(p.innerText.trim()) ||
          !p.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          }) ||
          !p.getBoundingClientRect().height
        )
          continue;
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const el = node.parentElement;
          if (
            !el ||
            el.closest(
              "a,button,input,code,pre,[role=button],[role=link],[contenteditable=true]",
            ) ||
            getComputedStyle(el).userSelect === "none" ||
            getComputedStyle(el).cursor === "pointer"
          )
            continue;
          for (const m of (node.textContent ?? "").matchAll(
            /[\p{L}\p{N}]{4,12}/gu,
          )) {
            if (m[0] === before) continue;
            const range = document.createRange();
            range.setStart(node, m.index!);
            range.setEnd(node, m.index! + m[0].length);
            const lines = range.getClientRects(),
              r = lines[0];
            if (
              lines.length !== 1 ||
              r.width < 24 ||
              r.height < 8 ||
              r.top < 0 ||
              r.left < 0 ||
              r.bottom >= innerHeight ||
              r.right >= innerWidth
            )
              continue;
            const left = Math.ceil(r.left + 1),
              right = Math.floor(r.right - 1),
              middle = Math.floor((left + right) / 2),
              y = Math.floor(r.top + r.height / 2);
            const hit = [left, middle, right].every((x) =>
              el.contains(document.elementFromPoint(x, y)),
            );
            if (!hit) continue;
            const b = el.getBoundingClientRect(),
              cx = Math.floor(
                (Math.max(0, b.left) + Math.min(innerWidth, b.right)) / 2,
              ),
              cy = Math.floor(
                (Math.max(0, b.top) + Math.min(innerHeight, b.bottom)) / 2,
              );
            return {
              el,
              paragraph: p.tagName,
              role: p.closest(article)?.tagName ?? "prose",
              hit,
              text: m[0],
              body: document.body.innerText.length,
              box: [left, y, right, cx, cy].join(","),
              fonts: document.fonts.status,
              document: document.readyState,
              left: left - cx,
              right: right - cx,
              middle: middle - cx,
              y: y - cy,
            };
          }
        }
      }
      return null;
    },
    origin,
    previous,
  );
}

export async function gesture(a: any, slot: string, shot: Shot, previous = "") {
  const d = browser.driver;
  const proof: any = (a[slot] = { samples: [] });
  const start = Date.now();
  const target = await d.wait(
    async () => {
      try {
        const row = await textTarget(previous);
        if (!row) return false;
        const { el, left, right, middle, y, ...sample } = row;
        const view = {
          ...sample,
          element: await el.getId(),
          ms: Date.now() - start,
        };
        proof.samples.push(view);
        return stableText(proof.samples.slice(-3)) && (await el.isDisplayed())
          ? row
          : false;
      } catch (e) {
        if (!stale(e)) throw e;
        return false;
      }
    },
    14000,
    "正文没有稳定、可见且无遮挡的不同文本",
    360,
  );
  need(target, "无法确认用户选区目标");
  const { el, left, right, middle, y, text } = target;
  proof.expected = text;
  if (previous || slot === "reopen") {
    // A click on the panel's Copy button does not collapse the underlying
    // iframe selection. Refocus by a real single click on the measured prose.
    // Never start the next drag on the adjacent edge of the old selection.
    const before = await d.executeScript<string>(
      "return getSelection()?.toString()",
    );
    await d.executeScript((item: Element) => {
      (window as any).__articleClick = null;
      document.addEventListener(
        "click",
        (e) => {
          (window as any).__articleClick = {
            trusted: e.isTrusted && e.button === 0,
            hit: item.contains(e.target as Node),
            x: e.clientX,
            y: e.clientY,
          };
        },
        { capture: true, once: true, passive: true },
      );
    }, el);
    await d.actions().move({ origin: el, x: middle, y }).click().perform();
    // Keep the following drag separate from double-click selection.
    await d.sleep(620);
    proof.cleared = await d.executeScript(
      (old: string) => ({
        ...(window as any).__articleClick,
        before: old,
        after: getSelection()?.toString(),
        collapsed: getSelection()?.isCollapsed,
        focused: document.hasFocus(),
      }),
      before,
    );
    await shot(slot + "-cleared");
    checkCleared(proof.cleared, previous || a.first.selected);
    const current = await textTarget(previous);
    need(
      current &&
        current.box === target.box &&
        current.text === text &&
        (await current.el.getId()) === (await el.getId()),
      "点击后段落位置或内容发生改变",
    );
  }
  await d.executeScript(() => {
    const w = window as any;
    w.__articleDrag = [];
    for (const key of ["mousedown", "mouseup", "dragstart"] as const) {
      document.addEventListener(
        key,
        (e: MouseEvent) => {
          w.__articleDrag.push({
            kind: key,
            trusted: e.isTrusted,
            button: e.button,
            x: e.clientX,
            y: e.clientY,
          });
        },
        { capture: true, passive: true, once: true },
      );
    }
  });
  await d
    .actions()
    .move({ origin: el, x: left, y })
    .press()
    .move({ origin: el, x: right, y, duration: 370 })
    .release()
    .perform();
  proof.selected = await d.executeScript("return getSelection()?.toString()");
  proof.drag = await d.executeScript("return window.__articleDrag");
  await shot(slot + "-selected");
  need(
    proof.drag.length === 2 &&
      proof.drag[0].kind === "mousedown" &&
      proof.drag[1].kind === "mouseup" &&
      proof.drag.every((e: any) => e.trusted && e.button === 0),
    "未确认正文真实左键拖选，或误拖了已有选区",
  );
  need(proof.selected === text, "普通鼠标拖选与指定的文章段落文本不一致");
  await d.executeScript(() => {
    document.addEventListener(
      "contextmenu",
      (event) => {
        const s = getSelection(),
          rects = s?.rangeCount
            ? Array.from(s.getRangeAt(0).getClientRects())
            : [];
        (window as any).__articleContext = {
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
  await d.actions().move({ origin: el, x: middle, y }).contextClick().perform();
  await d.sleep(450);
  proof.event = await d.executeScript("return window.__articleContext");
  proof.retained = await d.executeScript("return getSelection()?.toString()");
  proof.page = await pageInfo();
  await shot(slot + "-right");
  need(
    proof.page.path === a.article.path &&
      articleReady(proof.page, a.clicked.target),
    "右键操作前后文章上下文不一致",
  );
  checkGesture(proof, previous);
}
