import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { ActivityBar, CustomTreeSection } from "vscode-extension-tester";
import {
  browser,
  cfg,
  openPackages,
  pane,
  stable,
  restartProfile,
} from "../pages";
import { need } from "../reach/judge";
import {
  localDirectory,
  envManifest,
  quarantine,
  cleanupTarget,
} from "./venv-files";
import { compilerState, prepare } from "./venv-wizard";
import { matches } from "./venv-judge";
import { inactive, statusFaults, statusRoot, type Bar } from "./status-judge";

async function openTree() {
  await openPackages();
  await stable((s) => s.rows.length > 0);
  await pane.collapse();
  const view = await (await new ActivityBar().getViewControl(
    "RuyiSDK",
  ))!.openView();
  const tree = await view
    .getContent()
    .getSection("RuyiSDK Virtual Environment", CustomTreeSection);
  await tree.expand();
  return tree;
}
const now = () => Date.now() / 1000;

// Restrict the observation to the actual status bar and visible tree. A shell
// prompt, editor, notification or hover tooltip cannot satisfy these selectors.
async function observe(tree: CustomTreeSection, minimumMs: number) {
  const d = browser.driver;
  await d.actions().move({ x: 400, y: 22 }).perform();
  let previous = "",
    since = 0;
  return d.wait(
    async () => {
      const data = await d.executeScript<{
        bars: Bar[];
        build: string[];
        rows: { name: string; path: string }[];
        ready: boolean;
      }>((root: HTMLElement) => {
        const shown = (el: HTMLElement) =>
          el.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          }) &&
          el.getBoundingClientRect().height > 0 &&
          el.getBoundingClientRect().width > 0;
        const rows = Array.from(
          root.querySelectorAll<HTMLElement>("[role=treeitem]"),
        )
          .filter(shown)
          .map((el) => ({
            name:
              el.querySelector<HTMLElement>(".label-name")?.innerText.trim() ??
              "",
            path:
              el
                .querySelector<HTMLElement>(".label-description")
                ?.innerText.trim() ?? "",
          }));
        const status = Array.from(
          document.querySelectorAll<HTMLElement>(
            ".part.statusbar .statusbar-item",
          ),
        )
          .filter(shown)
          .map((el) => {
            const box = el.getBoundingClientRect();
            const aria = [
              el,
              ...Array.from(el.querySelectorAll<HTMLElement>("[aria-label]")),
            ]
              .map((e) => e.getAttribute("aria-label"))
              .filter(Boolean)
              .join(" | ");
            return {
              text: el.innerText.trim(),
              aria,
              id: el.id,
              check: !!el.querySelector(".codicon-check"),
              slash: !!el.querySelector(".codicon-circle-slash"),
              hover: el.matches(":hover"),
              hit: el.contains(
                document.elementFromPoint(
                  box.x + box.width / 2,
                  box.y + box.height / 2,
                ),
              ),
              rect: [box.x, box.y, box.width, box.height],
            };
          });
        return {
          rows,
          bars: status.filter((s) =>
            ["target", "sibling", "No Active Venv"].includes(s.text),
          ),
          build: status.filter((s) => s.text === "Build").map((s) => s.aria),
          ready:
            shown(root) &&
            !Array.from(
              root.querySelectorAll<HTMLElement>(
                ".monaco-progress-container.active,[aria-busy=true]",
              ),
            ).some(shown),
        };
      }, tree);
      const bar = data.bars[0];
      const key = JSON.stringify(data);
      if (
        !data.ready ||
        data.bars.length !== 1 ||
        bar.hover ||
        !bar.hit ||
        key !== previous
      ) {
        previous = key;
        since = Date.now();
        return false;
      }
      return Date.now() - since >= minimumMs
        ? {
            at: now(),
            active: bar.text,
            bar,
            rows: data.rows,
            build: data.build,
          }
        : false;
    },
    21000,
    "未获得独立、可见且无遮挡的活动环境状态栏",
    190,
  );
}

export async function statusUI(a: any) {
  const root = statusRoot(cfg, process.env.TEST_RESOURCES, process.env.HOME);
  need(
    process.platform === "linux" &&
      process.arch === "x64" &&
      process.getuid?.() !== 0,
    "只适用于普通 Linux x86_64 账号",
  );
  localDirectory(root);
  const ws = localDirectory(cfg.workspace);
  need(!fs.readdirSync(ws).length, "独立复验要求全新空工作区");
  a.test = cfg.frontier.key;
  a.scope =
    "独立复验：激活后外移、点击 Detect Venvs、延时复查并在同一配置下重开。没有执行删除或清理命令。";
  a.prepared = [];
  a.initial = compilerState("toolchain-initial");
  need(!a.initial.installed && !a.initial.downloaded, "工具链已预装或存在缓存");
  await prepare(a, ["install", "toolchain/" + a.initial.name]);
  a.compiler = compilerState("toolchain-installed");
  need(
    a.compiler.installed && a.compiler.version === a.initial.version,
    "真实 CLI 未安装选定版本",
  );
  for (const folder of ["target", "sibling"])
    await prepare(a, [
      "venv",
      "--without-sysroot",
      "-t",
      a.compiler.name,
      "generic",
      folder,
    ]);
  const dir = cleanupTarget(ws),
    sibling = localDirectory(join(ws, "sibling"));
  fs.writeFileSync(
    join(sibling, "protected.txt"),
    "independent adjacent environment",
    { flag: "wx" },
  );
  a.targetBefore = envManifest(dir);
  let tree = await openTree();
  const digest = (path: string) =>
    fs.existsSync(join(path, "bin/ruyi-activate")) ? envManifest(path) : null;
  const capture = async (stage: string, minimum = 1350) => {
    const point = await observe(tree, minimum);
    need(point, "没有取得状态栏读数");
    a[stage] = {
      ...point,
      targetExists: !!fs.lstatSync(dir, { throwIfNoEntry: false }),
      sibling: digest(sibling),
      archived: a.backup ? digest(a.backup) : null,
    };
    const file = cfg.frontier.key + "-" + stage + ".png";
    fs.writeFileSync(
      join(cfg.out, file),
      await browser.driver.takeScreenshot(),
      { flag: "wx", encoding: "base64" },
    );
    (a.screens ??= []).push({ stage, file, at: now() });
  };
  await capture("before");
  need(
    matches(a.before, ["target", "sibling"]) && a.before.active === inactive,
    "没有观察到两个未激活的独立环境",
  );
  const row = await tree.findItem("target");
  need(row && (await row.isDisplayed()), "目标行不可见");
  const button = await row.getActionButton("Activate Venv");
  need(
    button && (await button.isDisplayed()) && (await button.isEnabled()),
    "目标激活按钮不可用",
  );
  a.activationAt = now();
  await button.click();
  await capture("activated");
  need(
    a.activated.active === "target" && a.activated.bar.check,
    "没有观察到已激活的目标，不能测试外移",
  );
  a.backup = quarantine(ws);
  a.movedAt = now();
  await capture("moved");
  const buttons = await tree.getActions();
  a.toolbar = await Promise.all(buttons.map((b) => b.getLabel()));
  const refresh = buttons[a.toolbar.indexOf("Detect Venvs")];
  need(
    refresh && (await refresh.isDisplayed()) && (await refresh.isEnabled()),
    "Detect Venvs 按钮不可用",
  );
  a.refreshAt = now();
  await refresh.click();
  await capture("refreshed");
  await capture("settled", 5500);
  a.reopenAt = now();
  await restartProfile();
  tree = await openTree();
  await capture("reopened");
  a.faults = statusFaults(a);
  assert.deepEqual(a.faults, [], a.faults.join("；"));
}
