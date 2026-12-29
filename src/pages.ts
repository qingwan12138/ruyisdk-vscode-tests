import {
  VSBrowser,
  ReleaseQuality,
  ActivityBar,
  SideBarView,
  InputBox,
  CustomTreeSection,
} from "vscode-extension-tester";
export const cfg = JSON.parse(process.env.P0!);
export const browser = new VSBrowser(
  cfg.vscode,
  ReleaseQuality.Stable,
  cfg.settings,
  undefined,
  undefined,
  cfg.locale,
);
// VSBrowser.start erases the profile. Use the pinned 8.32 launch routine for a true restart.
export async function restartProfile() {
  await browser.quit();
  await Reflect.get(browser, "launch").call(browser, cfg.code, [cfg.workspace]);
  await browser.waitForWorkbench(45000);
  await browser.driver.manage().setTimeouts({ implicit: 0 });
}
export let pane: CustomTreeSection;
type State = {
  message: string;
  rows: string[];
  descriptions: string[];
  levels: number[];
  busy: boolean;
};
export async function snapshot(): Promise<State> {
  if (!(await pane.isDisplayed()) || !(await pane.isExpanded()))
    throw Error("软件包视图不可见或折叠");
  return browser.driver.executeScript(function (root: HTMLElement) {
    const visible = (el: HTMLElement) =>
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      el.getBoundingClientRect().height > 0;
    const rows = Array.from(
      root.querySelectorAll<HTMLElement>("[role=treeitem]"),
    ).filter(visible);
    const message = root.querySelector<HTMLElement>(
      ".tree-explorer-viewlet-tree-view > .message",
    );
    return {
      message: message && visible(message) ? message.innerText.trim() : "",
      descriptions: rows.map(r => r.querySelector<HTMLElement>(".label-description")?.innerText.trim() ?? ""),
      rows: rows.map(
        (r) =>
          r.querySelector<HTMLElement>(".label-name")?.innerText.trim() ||
          r.innerText.trim(),
      ),
      levels: rows.map((r) => Number(r.getAttribute("aria-level"))),
      busy: Array.from(
        root.querySelectorAll<HTMLElement>(
          ".monaco-progress-container.active,[aria-busy=true]",
        ),
      ).some(visible),
    };
  }, pane);
}
export async function stable(accept: (s: State) => boolean) {
  let last = "",
    since = 0;
  return browser.driver.wait(
    async () => {
      const s = await snapshot();
      if (s.message === "Failed to load packages.")
        throw Error("包索引加载失败，检查 calls.jsonl");
      const key = JSON.stringify(s);
      if (key !== last) {
        console.log(key);
        last = key;
        since = Date.now();
      }
      return !s.busy && accept(s) && Date.now() - since >= 900 ? s : false;
    },
    20000,
    "未得到稳定的可见状态",
  ) as Promise<State>;
}
export async function action(label: string) {
  await browser.driver.wait(
    async () => {
      try {
        const actions = await pane.getActions();
        const labels = await Promise.all(actions.map((a) => a.getLabel()));
        console.log("toolbar", labels);
        const button = actions.find((_, i) => labels[i] === label);
        if (!button) throw Error("缺少按钮 " + label);
        await button.click();
        return true;
      } catch (error) {
        if (
          error instanceof Error &&
          error.name === "StaleElementReferenceError"
        ) {
          console.log("Toolbar re-rendered, locating " + label);
          return false;
        }
        throw error;
      }
    },
    12000,
    "工具栏持续重绘 " + label,
  );
}
export async function expand(name: string) {
  const item = await pane.findItem(name);
  if (!item || !(await item.isDisplayed())) throw Error("未定位到 " + name);
  await item.expand();
  await browser.driver.wait(
    async () => await (await pane.findItem(name))?.isExpanded(),
    8000,
    "展开失败 " + name,
  );
}

import { By, Workbench, WebView } from "vscode-extension-tester";
export async function openPackages(title = "RuyiSDK Packages") {
  const driver = browser.driver;
  let view: SideBarView;
  if (title === "RuyiSDK 软件包") {
    // ExTester's ActivityBar assumes the English "Active View Switcher".
    // Open the visible icon, then require the translated package section.
    await (await visible(".activitybar [aria-label*='Ruyi' i]", 20000)).click();
    view = new SideBarView();
  } else {
    const control = await driver.wait(
      async () =>
        await new ActivityBar().getViewControl(
          cfg.version === "0.1.7" ? "Ruyi" : "RuyiSDK",
        ),
      20000,
    );
    view = await control!.openView();
  }
  pane = await view
    .getContent()
    .getSection(title, CustomTreeSection);
  await pane.expand();
}
export async function search(q: string) {
  await action("Search Packages");
  const box = await InputBox.create(10000);
  await box.setText(q);
  await box.confirm();
  return stable((s) => s.message.includes("Searching"));
}
export function visible(selector: string, timeout = 12000) {
  return browser.driver.wait(
    async () => {
      for (const el of await browser.driver.findElements(By.css(selector)))
        try {
          if (await el.isDisplayed()) return el;
        } catch (e) {
          if (!(e instanceof Error && e.name === "StaleElementReferenceError"))
            throw e;
        }
      return false;
    },
    timeout,
    selector,
  ) as Promise<import("selenium-webdriver").WebElement>;
}
export async function notice(
  pattern: RegExp,
  a: any,
  button?: string,
  timeout = 18000,
) {
  await browser.driver.wait(
    async () => {
      for (const n of await new Workbench().getNotifications()) {
        let msg: string;
        try {
          msg = await n.getMessage();
        } catch (e) {
          // Progress notifications are replaced by their completion toast.
          if (e instanceof Error && e.name === "StaleElementReferenceError")
            continue;
          throw e;
        }
        if (pattern.test(msg)) {
          (a.notices ??= []).push(msg);
          if (button === "View Example") a.severity = await n.getType();
          if (button) await n.takeAction(button);
          return true;
        }
      }
      return false;
    },
    timeout,
    "未定位到通知 " + pattern,
  );
}
export async function frame<T>(fn: () => Promise<T>) {
  try {
    await new WebView().switchToFrame(12000);
    return await fn();
  } finally {
    await browser.driver.switchTo().defaultContent();
  }
}
