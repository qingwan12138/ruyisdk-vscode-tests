import { patch } from "./repair";
import { localized, classification, localePatch } from "./locale-repair";
import fs from "node:fs";
import { join } from "node:path";
import { By, InputBox, Key } from "vscode-extension-tester";
import type { WebElement } from "selenium-webdriver";
import { browser, cfg, restartProfile, visible } from "../pages";
import { need } from "../reach/judge";
import { query } from "../news";
import {
  commands,
  inspectPalette,
  type Context,
  type Palette,
} from "./menu-judge";

export type Capture = (stage: string) => Promise<void>;
const quick = ".quick-input-widget";
export async function checkLanguage(a: any) {
  const menubar = async () => (await visible(".menubar")).getText();
  a.initialMenu = await menubar();
  if (cfg.locale === "zh-cn" && !a.initialMenu.includes("文件")) {
    await browser.driver
      .wait(
        () => {
          try {
            return Boolean(
              JSON.parse(
                fs.readFileSync(
                  join(cfg.profile, "languagepacks.json"),
                  "utf8",
                ),
              )["zh-cn"],
            );
          } catch {
            return false;
          }
        },
        32000,
        "等待中文语言包缓存",
      )
      .catch(() => false);
    await restartProfile();
  }
  a.menu = await menubar();
  need(
    cfg.locale === "zh-cn" ? a.menu.includes("文件") : /\bFile\b/.test(a.menu),
    "宿主菜单语言不符，不能作为此语言的检索证据",
  );
}

export async function closed(selector = quick) {
  await browser.driver.wait(
    async () => {
      for (const e of await browser.driver.findElements(By.css(selector)))
        if (await e.isDisplayed()) return false;
      return true;
    },
    6000,
    "交互未退出 " + selector,
  );
}
async function paletteBox() {
  await browser.driver.actions().sendKeys(Key.F1).perform();
  return InputBox.create(8000);
}

async function lookup(box: InputBox, title: string) {
  const goal = ">" + title;
  await box.setText(goal);
  let prev = "",
    since = 0;
  return browser.driver.wait(
    async () => {
      const proof = await browser.driver.executeScript<{
        query: string;
        text: string;
        complete: boolean;
        count: number;
      }>(
        (widget: HTMLElement) => {
          const top = widget.querySelector<HTMLInputElement>(
            ".monaco-inputbox input:not([type=checkbox])",
          )!.value;
          const list = widget.querySelector<HTMLElement>(".monaco-list");
          const rows = list
            ? Array.from(list.querySelectorAll<HTMLElement>(".monaco-list-row"))
            : [];
          // With fuzzy matching VS Code often keeps 3-5 related commands on screen
          // instead of its no-results message. Require the full rendered result set.
          const complete =
            !!list &&
            rows.length > 0 &&
            rows.every((row, i) => {
              const size = row.getAttribute("aria-setsize"),
                r = row.getBoundingClientRect(),
                b = list.getBoundingClientRect();
              return (
                rows.some((r) => r.dataset.index === String(i)) &&
                row.checkVisibility() &&
                r.height > 0 &&
                r.top >= b.top - 2 &&
                r.bottom <= b.bottom + 2 &&
                (size !== null
                  ? Number(size) === rows.length
                  : list.querySelector<HTMLElement>(".monaco-list-rows")!
                      .offsetHeight <=
                    list.clientHeight + 2)
              );
            });
          return {
            query: top,
            text: widget.innerText,
            complete,
            count: rows.length,
          };
        },
        await visible(quick),
      );
      const key = JSON.stringify(proof);
      if (prev !== key || proof.query !== goal) {
        prev = key;
        since = Date.now();
        return false;
      }
      return proof.text.trim() && Date.now() - since >= 550
        ? { title, ...proof }
        : false;
    },
    10000,
    "F1 命令检索尚未稳定 " + title,
    140,
  ) as Promise<{ title: string; text: string; complete: boolean }>;
}
export async function probe(k: Context, p: Palette, shot: Capture) {
  const box = await paletteBox();
  p[k] = [];
  for (const [i, title] of commands(cfg.locale).entries()) {
    const entry = await lookup(box, title);
    p[k].push(entry);
    await shot(k + "-command-" + (i + 1));
  }
  await box.cancel();
  await closed();
}

async function choice(accept: (label: string) => boolean, mode?: string) {
  return browser.driver.wait(
    async () => {
      try {
        for (const row of await browser.driver.findElements(
          By.css(quick + " .monaco-list-row"),
        )) {
          if (!(await row.isDisplayed())) continue;
          if (mode === "readLabelName") {
            const primary = (await row.findElements(By.css(".label-name")))[0];
            if (
              primary &&
              (await primary.isDisplayed()) &&
              accept((await primary.getText()).trim())
            )
              return row;
          } else if (mode === "readAccessibleRepo") {
            const label = await row.getAttribute("aria-label");
            if (label && accept(label.split(",")[0].trim())) return row;
          } else if (
            !mode &&
            accept((await row.getText()).split("\n")[0].trim())
          )
            return row;
        }
      } catch (e) {
        if (!(e instanceof Error && e.name === "StaleElementReferenceError"))
          throw e;
      }
      return false;
    },
    14000,
    "未定位到对应仓库或操作",
  ) as Promise<WebElement>;
}
export async function selectRepo(
  id: string,
  stage: string,
  obs: any,
  shot: Capture,
) {
  const box = await paletteBox();
  const hit = await lookup(box, commands(cfg.locale)[6]);
  obs.manage = hit;
  need(
    inspectPalette(hit.title, hit.text) === true,
    "无法从命令面板进入仓库管理",
  );
  await box.confirm();
  const title =
    cfg.locale === "zh-cn"
      ? "选择要管理的存储库"
      : "Select a repository to manage";
  await visible(quick + " input[placeholder='" + title + "']", 18000);
  const [observer] =
    cfg.frontier.id === "X001"
      ? ["readLabelName"]
      : patch(cfg.frontier.id, obs);
  const repo = await choice(
    (label) =>
      label.endsWith("(" + id + ")") || label.includes("(" + id + ") "),
    observer,
  );
  obs.selected = await repo.getText();
  await shot(stage + "-picker");
  await repo.click();
  const list = await visible(quick + " .monaco-list");
  const actions =
    cfg.locale === "zh-cn"
      ? ["移除", "设置优先级", "禁用", "启用"]
      : ["Remove", "Set Priority", "Disable", "Enable"];
  await browser.driver.wait(
    async () =>
      (await list.getText())
        .split("\n")
        .some((s) => actions.includes(s.trim())),
    8000,
    "选择仓库后未见操作列表",
  );
  obs.choices = [];
  for (const row of await list.findElements(By.css(".monaco-list-row"))) {
    if (
      (await row.isDisplayed()) &&
      (await row.isEnabled()) &&
      (await row.getAttribute("aria-disabled")) !== "true"
    )
      obs.choices.push((await row.getText()).trim());
  }
  await shot(stage + "-actions");
}
export async function cancelChoice() {
  await browser.driver.actions().sendKeys(Key.ESCAPE).perform();
  await closed();
}
export async function cancelPriority(stage: string, obs: any, shot: Capture) {
  // Never confirm Remove / Enable / Disable: they commit immediately.
  if (!obs.choices.includes("Set Priority")) {
    await cancelChoice();
    return false;
  }
  const priority = await choice((t) => t === "Set Priority");
  await priority.click();
  const msg = await visible(quick + " .quick-input-message");
  obs.prompt = await msg.getText();
  await shot(stage + "-priority");
  await cancelChoice();
  return obs.prompt.includes("Enter the new priority for the repository");
}

const sidebar = ".part.sidebar [role=treeitem]";
async function row(name: string) {
  return browser.driver.wait(
    async () => {
      try {
        for (const el of await browser.driver.findElements(By.css(sidebar))) {
          for (const label of await el.findElements(By.css(".label-name")))
            if (
              (await label.isDisplayed()) &&
              (await label.getText()).trim() === localized(name, cfg.locale)
            )
              return el;
        }
      } catch (e) {
        if (!(e instanceof Error && e.name === "StaleElementReferenceError"))
          throw e;
      }
      return false;
    },
    20000,
    "未见软件包或虚拟环境 " + name,
  ) as Promise<WebElement>;
}
async function expand(name: string) {
  const node = await row(name);
  if ((await node.getAttribute("aria-expanded")) !== "true")
    await (await node.findElement(By.css(".monaco-tl-twistie"))).click();
}
async function select(name: string) {
  const node = await row(name);
  await (await node.findElement(By.css(".label-name"))).click();
  await browser.driver.wait(
    async () =>
      (await node.getAttribute("aria-selected")) === "true" ||
      /\bselected\b/.test((await node.getAttribute("class")) ?? ""),
    5000,
    "无法确认节点选中 " + name,
  );
  return node;
}
export async function openSide(a: any) {
  if (cfg.locale === "zh-cn")
    need(localePatch(cfg.frontier.id, a), "未启用二轮语言核实");
  await (await visible(".activitybar [aria-label*='Ruyi' i]", 20000)).click();
  const category = await row("emulator");
  a.categoryLabel = (
    await (await category.findElement(By.css(".label-name"))).getText()
  ).trim();
  need(
    classification(a.categoryLabel, cfg.locale) === "emulator",
    "分类键与固定语言资源不一致",
  );
}
export async function chooseSeed(a: any) {
  const node = await select("seed");
  a.seedSelected = await node.getText();
  return node;
}
export async function chooseVersion(a: any) {
  const name = cfg.expected.qemu;
  need(
    typeof name === "string" && /^qemu-[\w.-]+$/.test(name),
    "真实索引缺少模拟器测试包",
  );
  const records = query(
    "list",
    "--category-is",
    "emulator",
    "--name-contains",
    name,
  ).filter(
    (p) =>
      p.ty === "pkglistoutput-v1" &&
      p.category === "emulator" &&
      p.name === name,
  );
  need(
    records.length === 1 && records[0].vers.length > 0,
    "目标包没有唯一的真实 CLI 对照",
  );
  const version = records[0].vers[0].semver;
  need(typeof version === "string" && version.length > 0, "目标包无可见版本");
  a.pkg = "emulator/" + name;
  a.version = version;
  a.versions = records[0].vers.map((v: any) => v.semver);
  await expand("emulator");
  await expand(name);
  const selected = await select(version);
  const branch = await browser.driver.executeScript<string[]>(
    (el: HTMLElement) => {
      const previous = Array.from(
        el.parentElement!.querySelectorAll<HTMLElement>("[role=treeitem]"),
      )
        .filter((r) => Number(r.dataset.index) < Number(el.dataset.index))
        .sort((l, r) => Number(r.dataset.index) - Number(l.dataset.index));
      return [1, 2].map(
        (level) =>
          previous
            .find((r) => Number(r.getAttribute("aria-level")) === level)
            ?.querySelector<HTMLElement>(".label-name")
            ?.innerText.trim() || "",
      );
    },
    selected,
  );
  a.rawBranch = [...branch];
  const category = classification(branch[0], cfg.locale);
  need(category, "可见分类路径与 CLI 目标不符");
  branch[0] = category;
  a.branch = branch;
  need(
    branch.join("/") === a.pkg &&
      (await selected.getAttribute("aria-level")) === "3",
    "选中版本并非当前 CLI 对照包的版本节点",
  );
  return selected;
}
