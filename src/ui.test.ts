import {
  VSBrowser,
  ReleaseQuality,
  ActivityBar,
  InputBox,
  CustomTreeSection,
} from "vscode-extension-tester";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Blocked, category } from "./results";
const cfg = JSON.parse(process.env.P0!);
const browser = new VSBrowser(
  cfg.vscode,
  ReleaseQuality.Stable,
  cfg.settings,
  undefined,
  undefined,
  "en",
);
let pane: CustomTreeSection;
type State = {
  message: string;
  rows: string[];
  levels: number[];
  busy: boolean;
};
async function snapshot(): Promise<State> {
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
async function stable(accept: (s: State) => boolean) {
  let last = "",
    since = 0;
  return browser.driver.wait(
    async () => {
      const s = await snapshot();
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
async function action(label: string) {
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
async function expand(name: string) {
  const item = await pane.findItem(name);
  if (!item || !(await item.isDisplayed())) throw Error("未定位到 " + name);
  await item.expand();
  await browser.driver.wait(
    async () => await (await pane.findItem(name))?.isExpanded(),
    8000,
    "展开失败 " + name,
  );
}
describe("RuyiSDK Packages", function () {
  before(async () => {
    await browser.start(cfg.code, [cfg.workspace]);
    await browser.waitForWorkbench(45000);
    await browser.driver.manage().setTimeouts({ implicit: 0 });
  });
  after(async () => {
    await browser.quit();
  });
  for (const { id } of cfg.selected)
    it(id, async function () {
      const started = Date.now(),
        actual: any = {};
      const result: any = {
        status: "error",
        actual,
        screenshot: cfg.version + "-" + id + ".png",
      };
      const driver = browser.driver;
      try {
        if (id === "PKG-271" && !cfg.expected.qemu)
          throw new Blocked("真实 CLI 未列出 qemu");
        if (id === "PKG-272" && !cfg.expected.versions.length)
          throw new Blocked("真实 CLI 未列出 board-util/wlink");
        const control = await driver.wait(
          async () => await new ActivityBar().getViewControl("RuyiSDK"),
          20000,
        );
        const view = await control!.openView();
        pane = await view
          .getContent()
          .getSection("RuyiSDK Packages", CustomTreeSection);
        await pane.expand();
        actual.initial = await stable(
          (s) =>
            s.message !== "" ||
            (s.rows.includes("emulator") && s.rows.includes("toolchain")),
        );
        await action("Clear Package Search");
        actual.before = await stable(
          (s) =>
            !s.message &&
            s.rows.includes("emulator") &&
            s.rows.includes("toolchain"),
        );
        if (id === "PKG-272") {
          actual.unfiltered = cfg.version + "-" + id + "-before.png";
          writeFileSync(
            join(cfg.out, actual.unfiltered),
            await driver.takeScreenshot(),
            "base64",
          );
        }
        const q = id === "PKG-271" ? "qemu" : "wlink";
        await action("Search Packages");
        const box = await InputBox.create(10000);
        await box.setText(q);
        if ((await box.getText()) !== q) throw Error("输入框文本不匹配");
        await box.confirm();
        const empty = "Searching '" + q + "': No results found.";
        const searched = await stable(
          (s) =>
            s.message.includes("'" + q + "'") &&
            (s.rows.length > 0 || s.message === empty),
        );
        actual.search = searched;
        if (q === "qemu") {
          if (!searched.rows.includes("emulator")) {
            result.status = "failed";
            throw Error("搜索后缺少 emulator");
          }
          await expand("emulator");
          const final = await stable(
            (s) => s.rows.includes("emulator") && s.message.includes("'qemu'"),
          );
          actual.final = final;
          if (!final.rows.includes(cfg.expected.qemu)) {
            result.status = "failed";
            throw Error("缺少目标 qemu 包");
          }
          if (final.message === empty) result.signature = "#271";
          result.status =
            final.message === "Searching 'qemu'" ? "passed" : "failed";
        } else if (!searched.rows.includes("board-util")) {
          if (
            searched.message === empty &&
            searched.rows.length === 0 &&
            !actual.before.rows.includes("board-util")
          )
            result.signature = "#272";
          result.status = "failed";
        } else {
          await expand("board-util");
          actual.packages = await stable((s) => s.rows.includes("board-util"));
          if (!actual.packages.rows.includes("wlink")) {
            result.status = "failed";
            throw Error("分类下缺少 wlink");
          }
          await expand("wlink");
          actual.final = await stable(
            (s) => s.rows.includes("board-util") && s.rows.includes("wlink"),
          );
          actual.versions = actual.final.rows
            .filter((_: string, i: number) => actual.final.levels[i] === 3)
            .sort();
          result.status =
            actual.before.rows.includes("board-util") &&
            actual.final.message === "Searching 'wlink'" &&
            JSON.stringify(actual.versions) ===
              JSON.stringify(cfg.expected.versions)
              ? "passed"
              : "failed";
          if (result.status === "failed") result.error = "分类或版本集合不一致";
        }
        if (result.status === "failed")
          throw Error(result.signature || result.error || "结果与预期不同");
      } catch (e) {
        if (result.status === "error") result.status = category(e);
        result.error = String(e);
        console.error(e);
        throw e;
      } finally {
        try {
          writeFileSync(
            join(cfg.out, result.screenshot),
            await driver.takeScreenshot(),
            "base64",
          );
        } finally {
          result.durationMs = Date.now() - started;
          writeFileSync(
            join(cfg.out, id + ".json.result"),
            JSON.stringify(result, null, 2),
          );
        }
      }
    });
});
