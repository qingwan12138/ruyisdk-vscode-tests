import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { By, Key, Workbench } from "vscode-extension-tester";
import { browser, cfg, frame, visible } from "../pages";
import { openNews, query } from "../news";
import { Blocked, category } from "../results";
import { need } from "../reach/judge";
import { openArticle } from "./article-page";
import { normalized } from "./news-judge";
import {
  panel,
  content,
  leaveContent,
  readMenu,
  edgeGesture,
  observe,
  trace,
  wheel,
  outside,
  type Shot,
} from "./edge-page";
import {
  steps,
  pageStatus,
  chooseNews,
  indexToast,
  menuLayout,
  requireButton,
  requireCopy,
  checkStep,
  type Gesture,
  type Menu,
  type Surface,
  type Step,
} from "./edge-judge";

async function open(page: Surface, proof: any, shot: Shot) {
  const d = browser.driver;
  if (page === "news") {
    const story = (proof.story = chooseNews(query("news", "list")));
    await openNews();
    await frame(async () => {
      await visible("#cardsContainer");
      const card = await visible('.card[data-no="' + story.ord + '"]');
      const id = (await (await card.findElement(By.css(".card-id"))).getText())
        .split("•")
        .at(-1)
        ?.trim();
      need(id === story.id, "卡片与本次真实 CLI 条目不符");
      await card.click();
    });
    await d.sleep(1300);
    await frame(async () => {
      const btn = await visible('.lang-btn[data-locale="en_US"]');
      if (!(await btn.getAttribute("class"))?.split(" ").includes("active"))
        await btn.click();
      await visible('.lang-btn.active[data-locale="en_US"]');
      const body = normalized(await (await visible("#content")).getText());
      proof.matches = story.fragments.filter((s: string) => body.includes(s));
      need(
        proof.matches.length >= 2,
        "新闻正文和实际 CLI 文章不一致，或文章尚未加载",
      );
    });
    return;
  }
  const waitTab = (label: string) =>
    d.wait(
      async () =>
        (await (await visible(".tab.active")).getText()).trim() === label,
      16000,
      label,
    );
  await new Workbench().executeCommand("RuyiSDK: Show Home Page");
  await waitTab("RuyiSDK");
  await frame(async () => {
    await visible("header .subtitle");
    if (page === "board")
      await (await visible("button[onclick*=openBoardDocs]")).click();
  });
  if (page === "board") {
    await waitTab("RuyiSDK Examples");
    await frame(async () => {
      await content(page);
      await openArticle(proof, shot);
    });
  }
}

// Always return to the VS Code panel, including after a board-document action.
async function pressCopy(menu: Menu, seed: string) {
  const d = browser.driver,
    clipboard = (await import("clipboardy")).default;
  need(
    menu.clear &&
      menu.enabled &&
      menu.item === "Copy" &&
      (await clipboard.read()) === seed,
    "实际点击前按钮或剪贴板状态已改变",
  );
  const button = await visible("#copy-selection,#copySelection", 2200);
  need(
    (await button.isEnabled()) && (await button.getText()).trim() === "Copy",
    "不可操作的 Copy",
  );
  await button.click();
  await d
    .wait(async () => (await clipboard.read()) !== seed, 4800)
    .catch((e: Error) => {
      if (e.name !== "TimeoutError") throw e;
    });
  return clipboard.read();
}

async function takeAction(
  page: Surface,
  step: Step,
  s: any,
  shot: Shot,
  seed: string,
) {
  const d = browser.driver,
    clipboard = (await import("clipboardy")).default;
  const nested = page === "board" && step !== "copy";
  const panelBefore = nested ? await trace() : undefined;
  if (nested) await content(page);
  const before = await trace();
  s.before = { focused: before.focused, y: before.y };
  need((await clipboard.read()) === seed, "操作前系统剪贴板发生变化");
  let destinationFocused = false;
  if (step === "escape") await d.actions().sendKeys(Key.ESCAPE).perform();
  if (step === "outside") await outside(s.menu);
  if (step === "scroll") {
    s.delta = before.y >= 90 ? -82 : 82;
    await wheel(s.delta);
  }
  if (step === "blur") {
    need(before.focused, "失焦前 Webview 未获得焦点");
    // Opening the real workbench palette transfers focus to a different
    // document. This exercises the Webview window.blur listener, not an
    // application switch or an artificial DOM focus/blur.
    await d.actions().sendKeys(Key.F1).perform();
    await d.switchTo().defaultContent();
    await d.sleep(540);
    destinationFocused = await d.executeScript<boolean>(() => {
      const el = document.activeElement;
      return !!(
        el?.matches(".quick-input-widget input") &&
        document.hasFocus() &&
        el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      );
    });
    await panel();
  }
  if (step === "copy") s.clipboard = await pressCopy(s.menu, seed);
  await d.sleep(480);
  const after = await trace();
  if (nested) await leaveContent(page);
  const events = after.events.slice(before.events.length);
  if (panelBefore) {
    const panelAfter = await trace();
    s.layerEvents = {
      document: events,
      panel: panelAfter.events.slice(panelBefore.events.length),
    };
  }
  s.after = await readMenu();
  s.result = {
    events: [...events, ...(s.layerEvents?.panel ?? [])],
    beforeScroll: before.y,
    afterScroll: after.y,
    focused: after.focused,
    destinationFocused,
    hidden: !s.after.visible && !s.after.labels.length && !s.after.item,
    clipboardUnchanged: (await clipboard.read()) === seed,
    copied: s.clipboard,
  };
  await shot("after");
  if (step === "blur" && destinationFocused) {
    await d.switchTo().defaultContent();
    await d.actions().sendKeys(Key.ESCAPE).perform();
    await d.sleep(350);
    await panel();
    s.returned = await readMenu();
    s.result.hidden &&= !s.returned.visible;
    await shot("returned");
  }
}

// Top-level workbench toasts are invisible to elementFromPoint in the
// child document. Close only the unrelated successful startup notice via
// its own visible close control. Never alter settings or suppress errors.
async function clearStartupToast(s: any, shot: Shot) {
  const d = browser.driver;
  await d.switchTo().defaultContent();
  const overlays = () =>
    d.executeScript<string[]>(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          ".notifications-toasts .notification-list-item-message,.context-view .monaco-menu",
        ),
      )
        .filter(
          (e) =>
            e.getBoundingClientRect().height > 0 &&
            e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
        )
        .map((e) => e.innerText.trim()),
    );
  s.overlays = await overlays();
  if (s.overlays.length) {
    await shot("workbench-overlay");
    for (const note of await new Workbench().getNotifications()) {
      try {
        const message = await note.getMessage();
        if (!indexToast(message)) continue;
        await note.dismiss();
        s.dismissed = message;
      } catch (e) {
        if (!(e instanceof Error && e.name === "StaleElementReferenceError"))
          throw e;
      }
    }
    await d.wait(
      async () => !(await overlays()).length,
      8500,
      "工作台通知或上下文菜单仍遮挡下方操作区域",
    );
    await d.sleep(350);
    await shot("workbench-clear");
  }
  await panel();
}

function inspectLayout(s: any, menu: Menu, gesture: Gesture) {
  s.layout = menuLayout(menu);
  // Keep the original strict failure. If the button itself is fully inside
  // and unobstructed, collect independent action results despite a clipped
  // outer frame. Neither successful actions nor pixel rounding can erase it.
  try {
    requireCopy(menu, gesture);
  } catch (e) {
    if (!(e instanceof assert.AssertionError)) throw e;
    s.layoutError = String(e);
    requireButton(menu, gesture);
  }
}
async function openMenu(
  page: Surface,
  proof: any,
  step: Step,
  s: any,
  shot: Shot,
  earlier: string[],
) {
  const d = browser.driver;
  await clearStartupToast(s, shot);
  await content(page);
  await edgeGesture(
    page,
    (s.gesture = {}),
    shot,
    step === "copy" ? earlier : [],
    proof.article?.path ?? "",
  );
  await leaveContent(page);
  s.samples = [];
  for (let i = 0; i < 7; i++) {
    const menu = await readMenu();
    s.samples.push(menu);
    if (i >= 2 && menu.visible) break;
    await d.sleep(320);
  }
  s.menu = s.samples.at(-1);
  await shot("menu");
  if (!s.menu.visible) {
    // Do not report that the user lacks Copy if another layer supplies it.
    const other = () =>
      d.executeScript<string[]>(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            '.context-view .action-label,[role="menuitem"],[role="menu"] button',
          ),
        )
          .filter(
            (el) =>
              el.checkVisibility({
                checkOpacity: true,
                checkVisibilityCSS: true,
              }) && el.getBoundingClientRect().height > 0,
          )
          .map((el) => el.innerText.trim())
          .filter(Boolean),
      );
    if (page === "board") {
      await content(page);
      s.documentMenus = await other();
      await leaveContent(page);
    }
    await d.switchTo().defaultContent();
    s.workbenchMenus = await other();
    await panel();
    need(
      ![...s.workbenchMenus, ...(s.documentMenus ?? [])].some((x) =>
        /^(Copy|复制)(\s|$)/.test(x),
      ),
      "另一层提供了复制入口，需要复核当前交互",
    );
  }
  inspectLayout(s, s.menu, s.gesture);
}

function failure(e: unknown) {
  return e instanceof assert.AssertionError
    ? "failed"
    : e instanceof Error &&
        [
          "TimeoutError",
          "NoSuchFrameError",
          "StaleElementReferenceError",
          "MoveTargetOutOfBoundsError",
          "ElementClickInterceptedError",
          "ElementNotInteractableError",
        ].includes(e.name)
      ? "blocked"
      : category(e);
}

async function exercise(page: Surface, proof: any, shot: Shot) {
  const d = browser.driver,
    clipboard = (await import("clipboardy")).default;
  const seed = "S017-" + randomUUID();
  await clipboard.write(seed);
  need((await clipboard.read()) === seed, "隔离剪贴板不可用");
  proof.stage = "open";
  await open(page, proof, shot);
  proof.stage = "resize";
  // Navigate using the ordinary full-size layout first. The tested gesture
  // and every assessment of the menu happen after the actual window resizes.
  // The first card's long line is near the top of the document. A shorter
  // real window lets the wheel align it with the bottom edge without editing
  // the content or changing the edge criterion.
  proof.window = await browser.setSize(730, page === "home" ? 312 : 480);
  proof.workbench = await d.executeScript(() => ({
    high: !!document.querySelector(".monaco-workbench.hc-black"),
    width: outerWidth,
    height: outerHeight,
  }));
  need(
    proof.window.width <= 900 &&
      proof.workbench.width <= 900 &&
      proof.workbench.high,
    "未能确认真实窄窗口与高对比度主题",
  );
  await panel();
  await observe();
  await content(page);
  if (page === "board") {
    await observe();
    await leaveContent(page);
  }
  proof.before = await readMenu();
  need(
    proof.before.contrasting &&
      !proof.before.visible &&
      proof.before.width <= 760,
    "Webview 主题、宽度或初始菜单状态异常",
  );
  await shot("narrow");
  const earlier: string[] = [];
  let previous: { step: Step; gesture: Gesture; menu: Menu } | undefined;
  for (const s of proof.steps) {
    const step: Step = s.step;
    proof.stage = step;
    const snap = (label: string) => shot(step + "-" + label);
    try {
      const current = await readMenu();
      if (current.visible && previous) {
        requireButton(current, previous.gesture);
        if (step === "outside" && previous.step === "escape") {
          // Keep the failed Esc verdict. A still-open menu is a valid target
          // for an independent outside click, even across the board iframe.
          s.menu = current;
          s.gesture = previous.gesture;
          s.retainedFrom = previous.step;
          inspectLayout(s, current, previous.gesture);
          await snap("retained");
        } else {
          // A real visible Copy click may clear a stuck menu. It cannot turn a
          // failed close into a pass, or be counted as the new selection.
          s.recovery = {
            from: previous.step,
            copied: await pressCopy(current, seed),
          };
          await snap("cleanup");
          need(!(await readMenu()).visible, "实际点击 Copy 后仍未清除旧菜单");
          await clipboard.write(seed);
          need((await clipboard.read()) === seed, "无法为下一步重新隔离剪贴板");
        }
      }
      if (!s.retainedFrom) {
        need(!(await readMenu()).visible, "建立新选区前仍有菜单");
        await openMenu(page, proof, step, s, snap, earlier);
      }
      if (step !== "copy") earlier.push(s.gesture.selected);
      previous = s;
      await takeAction(page, step, s, snap, seed);
      checkStep(step, s.result, s.menu, s.gesture, earlier);
      s.interactionStatus = "passed";
      s.status = s.layoutError ? "failed" : "passed";
      if (s.layoutError) s.error = s.layoutError;
    } catch (e) {
      s.interactionStatus = s.result ? failure(e) : "not-run";
      s.status = s.layoutError ? "failed" : failure(e);
      s.error = [...new Set([s.layoutError, String(e)].filter(Boolean))].join(
        " | ",
      );
      await snap("stop").catch(() => {});
      // Only a confirmed close failure with a known menu and unchanged
      // clipboard may continue. Never assume missing prerequisites succeeded.
      if (!s.result || !s.result.clipboardUnchanged || step === "copy") break;
      await panel();
    }
  }
}

export async function edgeUI(a: any) {
  need(
    cfg.frontier?.key === "S017-edge" &&
      cfg.backend === "real" &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.locale === "en" &&
      cfg.settings["chat.disableAIFeatures"] === true &&
      cfg.settings["workbench.colorTheme"] === "Default High Contrast" &&
      process.platform === "linux" &&
      process.arch === "x64" &&
      process.env.GITHUB_ACTIONS === "true",
    "需要隔离 Linux Actions、指定真实版本、禁用聊天与高对比度主题",
  );
  const d = browser.driver;
  a.scope =
    "原版三页。Esc、菜单外点击和新选区复制。首页、新闻另验滚动和 Webview 窗口失焦到工作台，不代表切换外部应用。";
  a.original = await browser.getSize();
  a.pages = [];
  for (const page of ["home", "news", "board"] as const) {
    const proof: any = {
      page,
      steps: steps(page).map((step) => ({ step, status: "not-run" })),
      images: [],
    };
    a.pages.push(proof);
    const shot: Shot = async (label) => {
      const file = "S017-edge-" + page + "-" + label + ".png";
      fs.writeFileSync(join(cfg.out, file), await d.takeScreenshot(), {
        encoding: "base64",
        flag: "wx",
      });
      proof.images.push({ label, file, at: Date.now() });
    };
    try {
      if (page !== "home")
        await browser.setSize(a.original.width, a.original.height);
      await exercise(page, proof, shot);
    } catch (e) {
      proof.error = String(e);
      proof.interruption = failure(e);
      await shot("stop").catch(() => {});
    } finally {
      await d.switchTo().defaultContent();
    }
    proof.status = pageStatus(page, proof.steps, proof.interruption);
  }
  const unfinished = a.pages.filter((p: any) => p.status !== "passed");
  if (!unfinished.length) return;
  const summary = unfinished
    .map(
      (p: any) =>
        p.page +
        " " +
        p.status +
        " " +
        (p.error ??
          p.steps
            .filter((s: any) => s.error)
            .map((s: any) => s.step + " " + s.error)
            .join(", ")),
    )
    .join(" | ");
  if (unfinished.some((p: any) => p.status === "failed")) assert.fail(summary);
  if (unfinished.some((p: any) => ["script", "environment"].includes(p.status)))
    throw Error(summary);
  throw new Blocked(summary);
}
