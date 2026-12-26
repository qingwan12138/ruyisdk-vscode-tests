import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { sessionPatch } from "./session-repair";
import { patch } from "./repair";
import { By, InputBox } from "vscode-extension-tester";
import { cfg, browser, visible } from "../pages";
import { need } from "../reach/judge";
import { exerciseProgram } from "./author";
import { verifyVersions } from "./versions-judge";
import { checkLanguage, openSide } from "./menu-controls";

function setting() {
  const s = fs.readFileSync(join(cfg.profile, "User", "settings.json"), "utf8");
  return JSON.parse(s)["ruyi.ruyiPath"] ?? "";
}
function calls() {
  return fs
    .readFileSync(cfg.calls, "utf8")
    .split("\n")
    .slice(0, -1)
    .filter((l) => {
      const r = JSON.parse(l);
      return (
        r.args.includes("--version") &&
        r.binary === cfg.binary &&
        r.exit === 0 &&
        r.parent?.endsWith("/code")
      );
    }).length;
}
const widget = ".quick-input-widget";
async function picker(ops: string[]) {
  const driver = browser.driver;
  const bar = await driver.wait(
    async () => {
      for (const el of await driver.findElements(
        By.css(".part.statusbar .statusbar-item"),
      )) {
        if (
          (await el.isDisplayed()) &&
          /\bruyi\b/i.test(await el.getText()) &&
          (await el
            .findElements(By.css(".codicon-tools"))
            .then((rows) => rows.length > 0))
        )
          return el;
      }
      return false;
    },
    40000,
    "找不到真实 Ruyi 状态栏",
  );
  if (!bar) throw Error("缺少状态栏入口");
  const status = (await bar.getText()).trim();
  await bar.click();
  const box = await visible(widget + " input", 65000);
  const placeholder = await box.getAttribute("placeholder");
  const list = await visible(widget + " .monaco-list", 10000);
  const text = await list.getText();
  const labels: string[] = [],
    details: string[] = [],
    descriptions: string[] = [],
    rows: string[] = [];
  for (const el of await list.findElements(By.css(".monaco-list-row"))) {
    if (!(await el.isDisplayed())) continue;
    const row = (await el.getText()).trim();
    rows.push(row);
    if (!row.includes(dirname(cfg.ruyi))) continue;
    const fields = async (selector: string) => {
      const strings: string[] = [];
      for (const x of await el.findElements(By.css(selector)))
        if (await x.isDisplayed()) strings.push((await x.getText()).trim());
      return strings;
    };
    const names = await fields(".label-name");
    const desc = await fields(".label-description");
    labels.push(names[0] ?? "");
    descriptions.push(...desc);
    // Keep every visible line, including unexpected extra detail or output.
    const detail = ops.includes("readVisibleLines")
      ? row.split(/\r?\n/).slice(1)
      : await fields(".quick-input-list-entry-detail .label-name");
    details.push(...detail);
  }
  return { status, placeholder, text, rows, labels, details, descriptions };
}
async function close() {
  await (await InputBox.create(5000)).cancel();
  await browser.driver.wait(
    async () =>
      !(
        await Promise.all(
          (await browser.driver.findElements(By.css(widget))).map((el) =>
            el.isDisplayed(),
          ),
        )
      ).some(Boolean),
    8000,
    "关闭安装管理列表",
  );
}
export async function versionsUI(a: any) {
  const zh = cfg.locale === "zh-cn";
  await checkLanguage(a);
  if (zh) need(sessionPatch(a).includes("currentSession"), "未授权切换会话");
  const d = browser.driver;
  const shot = async (label: string) =>
    fs.writeFileSync(
      join(cfg.out, "S051-" + label + ".png"),
      await d.takeScreenshot(),
      "base64",
    );
  const ops = patch("S051", a);
  need(ops.includes("openByProduct"), "未授权视觉入口");
  await openSide(a);
  a.initial = setting();
  a.path = cfg.ruyi;
  a.raw = execFileSync(cfg.binary, ["--version"], {
    encoding: "utf8",
    timeout: 30000,
  });
  need(a.raw.trim().split(/\s+/).includes("0.55.0"), "真实版本不符");
  await d.wait(() => calls() > 0, 36000, "自动查找未命中指定真实安装");
  await exerciseProgram(
    "S051",
    a,
    {
      autoDetect: async () => {
        a.auto = await picker(ops);
        a.calls = [calls()];
        await shot("auto");
      },
      cancelBeforeManual: async () => {
        await close();
        a.cancelled = setting();
      },
      manual: async () => {
        if (a.cancelled !== undefined) a.reopened = await picker(ops);
        else a.cancelled = setting();
        const manual = zh ? "手动输入" : "Manual Input";
        const candidates = [];
        for (const row of await d.findElements(
          By.css(widget + " .monaco-list-row"),
        )) {
          if (
            (await row.isDisplayed()) &&
            (await row.getText()).trim().startsWith(manual)
          )
            candidates.push(row);
        }
        if (candidates.length !== 1)
          throw Error("手动输入选项数量异常 " + candidates.length);
        await candidates[0].click();
        const button = await visible(widget + " .monaco-button", 15000);
        const input = await InputBox.create(10000);
        a.button = (await button.getText()).trim();
        if (
          ![
            "OK",
            "确定",
            "选择 Ruyi 安装位置",
            "Select Ruyi installation",
          ].includes(a.button)
        )
          throw Error("未确认文件对话框");
        await input.setText(cfg.ruyi);
        await d.wait(
          async () => (await input.getText()) === cfg.ruyi,
          7000,
          "未准确输入当前 CLI 路径",
        );
        a.entered = await input.getText();
        await shot("file");
        await button.click();
        await d.wait(() => setting() !== "", 30000, "未见手动路径写入设置");
        a.manual = setting();
      },
      reread: async () => {
        a.recheck = await picker(ops);
        await shot("manual");
        a.calls.push(calls());
      },
      verify: async () => {
        await close();
        verifyVersions(a, zh);
      },
    },
    (stage, n) => shot(n + "-" + stage),
  );
}
