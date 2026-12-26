import { spawnSync } from "node:child_process";
import { By, Key, type WebDriver, type WebElement } from "selenium-webdriver";
import {
  destinationLabels,
  readable,
  type Paint,
  type PathProof,
  type Reveal,
} from "./extract-judge";

// Font availability is an environment prerequisite, never a substitute for
// visible glyph geometry or the screenshots taken in the actual picker.
export function cjkCoverage(path: string) {
  const chars = [...new Set(path.match(/[\u4e00-\u9fff]/gu) ?? [])];
  return chars.map((char) => {
    const code = char.codePointAt(0)!.toString(16);
    const r = spawnSync(
      "/usr/bin/fc-list",
      ["--format=%{family}\\n", ":lang=zh-cn:charset=" + code],
      { encoding: "utf8", timeout: 3000, maxBuffer: 65536 },
    );
    return {
      char,
      code,
      exit: r.status,
      family:
        r.status === 0
          ? (r.stdout.split(/\r?\n/).filter(Boolean)[0] ?? "")
          : "",
      error: r.error?.name,
    };
  });
}

// Executed in the renderer with WebDriver. Only read the rendered text,
// ancestor clips, character ranges and topmost element at each painted cell.
// Do not use the accessibility label, a title attribute or a hidden twin.
function measure(el: HTMLElement): Paint {
  const clean = (s: string) => s.replaceAll("\u00a0", " ").trim();
  const style = (e: Element) => window.getComputedStyle(e);
  const visible = (e: Element) =>
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    !/^(?:transparent|rgba\([^)]*, 0\))$/.test(style(e).color);
  const b = el.getBoundingClientRect();
  const result: Paint = {
    text: clean(el.innerText),
    box: [b.x, b.y, b.width, b.height],
    glyphs: 0,
    clipped: 0,
    covered: 0,
    hidden: 0,
    overflow: false,
  };
  const group = el.closest(".monaco-list-row,.monaco-hover,[role=tooltip]");
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const p = n.parentElement!;
    const value = n.textContent ?? "";
    if (!value.trim() || !visible(p)) continue;
    let left = 0,
      top = 0,
      right = window.innerWidth,
      bottom = window.innerHeight;
    for (let a: HTMLElement | null = p; a; a = a.parentElement) {
      const css = style(a),
        rect = a.getBoundingClientRect();
      if (css.display === "inline" || css.display === "contents") continue;
      if (css.overflowX !== "visible") {
        left = Math.max(left, rect.left + a.clientLeft);
        right = Math.min(right, rect.left + a.clientLeft + a.clientWidth);
        if (
          css.textOverflow === "ellipsis" &&
          a.scrollWidth > a.clientWidth &&
          clean(a.innerText) === result.text
        )
          result.overflow = true;
      }
      if (css.overflowY !== "visible") {
        top = Math.max(top, rect.top + a.clientTop);
        bottom = Math.min(bottom, rect.top + a.clientTop + a.clientHeight);
      }
    }
    let index = 0;
    for (const ch of value) {
      const start = index;
      index += ch.length;
      if (!ch.trim()) continue;
      result.glyphs++;
      range.setStart(n, start);
      range.setEnd(n, index);
      const r = range.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) {
        result.hidden++;
        continue;
      }
      if (
        r.left < left - 0.5 ||
        r.right > right + 0.5 ||
        r.top < top - 0.5 ||
        r.bottom > bottom + 0.5
      ) {
        result.clipped++;
        continue;
      }
      const hit = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2,
      );
      if (
        !hit ||
        !(p.contains(hit) || (hit.contains(p) && group?.contains(hit)))
      )
        result.covered++;
    }
  }
  return result;
}

const picker = ".quick-input-widget",
  detail = ".quick-input-list-label-meta";
const popup =
  ".monaco-hover .hover-contents, [role=tooltip]:not(.monaco-hover)";
const clean = (s: string) => s.replaceAll("\u00a0", " ").trim();

async function displayed(driver: WebDriver, selector: string) {
  const found: WebElement[] = [];
  for (const el of await driver.findElements(By.css(selector))) {
    try {
      if (await el.isDisplayed()) found.push(el);
    } catch (e) {
      if (!(e instanceof Error && e.name === "StaleElementReferenceError"))
        throw e;
    }
  }
  return found;
}

async function inspect(driver: WebDriver, el: WebElement) {
  return driver.executeScript<Paint>(measure, el);
}

async function prompt(driver: WebDriver, expected: string) {
  const deadline = Date.now() + 1800;
  let other: Paint | undefined;
  do {
    for (const el of await displayed(driver, popup)) {
      try {
        const view = await inspect(driver, el);
        if (readable(view, expected)) return view;
        other = view;
      } catch (e) {
        if (!(e instanceof Error && e.name === "StaleElementReferenceError"))
          throw e;
      }
    }
    await driver.sleep(110);
  } while (Date.now() < deadline);
  return other;
}

export async function observePaths(
  driver: WebDriver,
  base: string,
  subfolder: string,
  shot: (suffix: string) => Promise<void>,
  record: (p: PathProof) => void,
) {
  const elements = await displayed(driver, picker + " .monaco-list-row");
  if (elements.length !== 3) throw Error("目录选择器实际可见行数异常");
  const input = await driver.findElement(
    By.css(picker + " input[placeholder*='extraction folder']"),
  );
  const geometry = await driver.executeScript<number[]>(() => {
    const rect = document
      .querySelector(".quick-input-widget")!
      .getBoundingClientRect();
    return [innerWidth, innerHeight, rect.width, rect.height, devicePixelRatio];
  });
  const labels: Paint[] = [],
    details: Paint[] = [],
    actions: Reveal[] = [];
  const cells: WebElement[] = [];
  const original = async (el: WebElement, selector: string) =>
    inspect(driver, await el.findElement(By.css(selector)));
  const header = ".quick-input-list-rows > .quick-input-list-row:first-child ";
  for (const row of elements)
    labels.push(await original(row, header + ".label-name"));
  const name = await original(elements[1], header + ".label-description");
  for (const row of elements.slice(0, 2)) {
    const cell = await row.findElement(By.css(detail));
    cells.push(cell);
    details.push(await inspect(driver, cell));
  }
  record({ geometry, labels, name, details, actions });
  const focus = () =>
    driver.executeScript<number>(() =>
      Array.from(
        document.querySelectorAll(".quick-input-widget .monaco-list-row"),
      ).findIndex((n) => n.classList.contains("focused")),
    );
  const clear = async () => {
    await driver.actions().move({ origin: input, duration: 120 }).perform();
    await driver.wait(
      async () => !(await displayed(driver, popup)).length,
      2200,
      "未清除前一悬停提示",
    );
  };
  // Actions.sendKeys releases each key immediately, so keep Control held
  // explicitly for the Quick Input toggle-hover shortcut.
  const toggleHover = () =>
    driver
      .actions()
      .keyDown(Key.CONTROL)
      .sendKeys(Key.SPACE)
      .keyUp(Key.CONTROL)
      .perform();
  // The two rows share a long prefix. A previous hover must disappear and a
  // fresh popup must match this row in full, including the final segment.
  for (const [i, expected] of [
    "Extracted path: " + base,
    "Extracted path: " + base + "/" + subfolder,
  ].entries()) {
    if (readable(details[i], expected)) continue;
    const attempt = async (method: "hover" | "keyboard") => {
      const text = await prompt(driver, expected);
      const target =
        method === "hover"
          ? await driver.executeScript<boolean>(
              (e: HTMLElement) => e.matches(":hover"),
              cells[i],
            )
          : (await focus()) === i;
      const suffix = "path-" + (i ? "nested" : "current") + "-" + method;
      await shot(suffix);
      const label = clean(
        await (
          await elements[i].findElement(By.css(header + ".label-name"))
        ).getText(),
      );
      const selected = target && label === destinationLabels[i];
      actions.push({ index: i, method, selected, text, suffix });
      return selected && readable(text, expected);
    };
    await clear();
    await driver.actions().move({ origin: cells[i], duration: 200 }).perform();
    const ok = await attempt("hover");
    await clear();
    if (ok) continue;
    const current = await focus();
    if (current < 0 || current > 2) throw Error("无法核实键盘聚焦的候选项");
    for (let k = 0; k < Math.abs(current - i); k++)
      await driver
        .actions()
        .sendKeys(current < i ? Key.ARROW_DOWN : Key.ARROW_UP)
        .perform();
    await driver.wait(
      async () => (await focus()) === i,
      1500,
      "未聚焦预期的解压候选项",
    );
    await toggleHover();
    await attempt("keyboard");
    if ((await displayed(driver, popup)).length) await toggleHover();
    await clear();
  }
}
