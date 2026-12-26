import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { Workbench } from "vscode-extension-tester";
import { browser, cfg, expand, notice, pane, search, stable } from "../pages";
import { beta, originalHost, preview } from "../explore/protocol";
import { Blocked } from "../results";
import { maxTransferMs, TransferWatch } from "../transferWatch";
import { need } from "./judge";
import { originalChecks } from "./original-contract";
import { originalFaults } from "./original-judge";
import {
  observedTransfer,
  originalPackages,
  originalTarget,
  originalState,
  type OriginalID,
} from "./original-observations";

const now = () => Date.now() / 1000;
const proof = (name: string) => join(cfg.out, name);
type Target = ReturnType<typeof originalTarget>;
const stale = (e: unknown) =>
  e instanceof Error && e.name === "StaleElementReferenceError";

// Read directly from the same official CLI, independently of the extension's
// list calls. Preserve its complete stdout before interpreting the result.
function list(
  name: string,
  stage: "before" | "afterInstall" | "afterRefreshCli",
) {
  const raw = execFileSync(
    cfg.binary,
    ["--porcelain", "list", "--name-contains", name],
    {
      encoding: "utf8",
      maxBuffer: 16777216,
      timeout: 20000,
    },
  );
  fs.writeFileSync(proof(stage + ".jsonl"), raw, { flag: "wx" });
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((s) => JSON.parse(s));
}

async function showTarget({ name, category, version }: Target) {
  let tree = await stable((s) => s.rows.length > 0 || !!s.message);
  need(tree.rows.includes(category), "原例缺少可见的 " + category + " 分类");
  for (const [key, child] of [
    [category, name],
    [name, version],
  ]) {
    if (!tree.rows.includes(child)) {
      await expand(key);
      tree = await stable((s) => s.rows.includes(key));
    }
    need(tree.rows.includes(child), "未定位到原例的 " + child);
  }
  return tree;
}

async function versionRow({ name, category, version }: Target) {
  const row = await pane.findItem(version);
  need(row && (await row.isDisplayed()), "同一版本行不可见");
  await browser.driver.actions().move({ origin: row }).perform();
  const button = await row.getActionButton("Install Package");
  const enabled =
    !!button &&
    (await button.isDisplayed()) &&
    (await button.isEnabled()) &&
    (await button.getAttribute("aria-disabled")) !== "true";
  const html = (await row.getAttribute("outerHTML")) ?? "";
  need(
    html.includes(category + "/" + name + "@" + version) &&
      (await row.isDisplayed()),
    "未能确认当前可见行属于选中的包和版本",
  );
  const busy =
    /codicon-loading|codicon-modifier-spin|aria-busy="true"|installing/i.test(
      html,
    );
  return { button, meta: { html, enabled, busy } };
}

async function notifications() {
  const messages: string[] = [];
  for (const n of await new Workbench().getNotifications()) {
    try {
      if (await n.isDisplayed()) messages.push(await n.getMessage());
    } catch (e) {
      if (!stale(e)) throw e;
    }
  }
  return messages;
}

// Locate the actual notification button. DOM reads only test visibility,
// overlap and geometry; the action itself is always a native WebDriver click.
export async function notificationButton(
  pattern: RegExp,
  title: "Cancel" | "View Details",
  samples: any[],
) {
  const d = browser.driver;
  let previous = "",
    since = 0;
  const button = await d.wait(
    async () => {
      try {
        for (const n of await new Workbench().getNotifications()) {
          if (!(await n.isDisplayed()) || !pattern.test(await n.getMessage()))
            continue;
          for (const action of await n.getActions()) {
            if (
              (await action.getTitle()) !== title ||
              !(await action.isDisplayed()) ||
              !(await action.isEnabled())
            )
              continue;
            const sample = await d.executeScript<{
              ready: boolean;
              rect: number[];
            }>((el: HTMLElement) => {
              const r = el.getBoundingClientRect();
              return {
                rect: [r.x, r.y, r.width, r.height],
                ready:
                  document.hasFocus() &&
                  r.height > 0 &&
                  r.width > 0 &&
                  el.getAttribute("aria-disabled") !== "true" &&
                  el.contains(
                    document.elementFromPoint(
                      r.x + r.width / 2,
                      r.y + r.height / 2,
                    ),
                  ),
              };
            }, action);
            if (samples.length < 60) samples.push(sample);
            if (!sample.ready) continue;
            const key = JSON.stringify([await action.getId(), sample.rect]);
            if (key !== previous) {
              previous = key;
              since = Date.now();
            }
            return Date.now() - since >= (title === "Cancel" ? 80 : 300)
              ? action
              : false;
          }
        }
      } catch (e) {
        if (!stale(e)) throw e;
      }
      previous = "";
      return false;
    },
    10000,
    title + " 按钮未稳定显示或被遮挡",
    90,
  );
  if (!button) throw Error("未定位到 " + title);
  return button;
}

async function trustedClick(
  button: Awaited<ReturnType<typeof notificationButton>>,
  before: () => void,
) {
  const d = browser.driver;
  await d.executeScript((el: HTMLElement) => {
    (window as any).__detailsClick = false;
    el.addEventListener(
      "click",
      (e) => {
        (window as any).__detailsClick = e.isTrusted;
      },
      { capture: true, once: true },
    );
  }, button);
  try {
    before();
    await button.click();
    return await d.executeScript<boolean>(() => (window as any).__detailsClick);
  } finally {
    await d.executeScript(() => {
      delete (window as any).__detailsClick;
    });
  }
}

async function readDetails(a: any) {
  if (!/^Failed to install package/.test(a.cancelNotice ?? "")) return;
  const d = browser.driver;
  const button = await notificationButton(
    /^Failed to install package/,
    "View Details",
    (a.detailsTarget = []),
  );
  a.detailsClicked = await trustedClick(button, () => {});
  need(a.detailsClicked, "View Details 未收到原生点击");
  let previous = "";
  await d.wait(
    async () => {
      a.details = await d.executeScript<string>(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            ".editor-instance .monaco-editor .view-lines",
          ),
        )
          .filter(
            (el) =>
              el.checkVisibility({
                checkOpacity: true,
                checkVisibilityCSS: true,
              }) && el.getBoundingClientRect().height > 0,
          )
          .map((el) => el.innerText)
          .join("\n")
          .replaceAll("\u00a0", " ")
          .trim(),
      );
      if (a.details && a.details === previous) return true;
      previous = a.details;
      return false;
    },
    8000,
    "未获得稳定的可见详情正文",
    500,
  );
  a.detailsAt = now();
  a.text = a.details;
}

export async function originalUI(id: OriginalID, ops: string[], a: any) {
  if (
    (id !== "I312" && id !== "I313") ||
    cfg.mode !== "ui" ||
    cfg.backend !== "real" ||
    cfg.vscode !== originalHost ||
    cfg.ruyiVersion !== preview ||
    cfg.version !== beta ||
    process.platform !== "linux" ||
    process.arch !== "x64"
  )
    throw Error("原例复验必须使用指定的真实 VSIX、CLI 和 VS Code 环境");
  const cancel = id === "I312";
  const { name } = originalPackages[id];
  const d = browser.driver;
  const running = new RegExp("^Installing " + name + "\\b", "i");
  const end = new RegExp(
    'Failed to install package "' +
      name +
      '"|Successfully installed ' +
      name +
      (cancel ? "|cancell?ed" : ""),
    "i",
  );
  const stderr = proof("install.stderr");
  const watch = new TransferWatch();
  let target: Target,
    started = 0,
    stage = "";
  a.notices = [];
  a.actions = [];
  a.screens = [];
  a.errors = [];
  const errors: unknown[] = [];
  // Once a terminal notice is expected, do not lose independent UI and CLI
  // evidence just because an earlier read failed. Never turn an error into a pass.
  async function record(step: string, read: () => Promise<void>) {
    try {
      await read();
    } catch (e) {
      a.errors.push({ stage: step, at: now(), message: String(e) });
      errors.push(e);
    }
  }
  function active() {
    watch.poll(stderr, performance.now() - started);
    if (watch.total && watch.bytes >= watch.total)
      throw new Blocked("传输已结束，无法验证原例的下载中窗口");
    if (!watch.bytes) return;
    const log = fs.readFileSync(stderr, "utf8");
    return observedTransfer(log, target.bytes, now());
  }
  function resample() {
    a.activeTransfer = active();
    need(
      a.activeTransfer &&
        a.activeTransfer.req_id === a.transfer.req_id &&
        a.activeTransfer.bytes >= a.transfer.bytes,
      "原例动作与真实传输不在同一有效窗口",
    );
  }
  const handlers: Record<string, () => Promise<void>> = {
    selectPackage: async () => {
      const rows = list(name, "before");
      target = originalTarget(id, rows);
      a.package = originalPackages[id];
      a.version = target.version;
      a.indexBytes = target.bytes;
      a.before = originalState(rows, target);
      need(
        !a.before.installed && !a.before.downloaded && !fs.existsSync(stderr),
        "需要全新的安装目录和未缓存的原例包",
      );
      a.search = await search(name);
      a.rowBefore = await showTarget(target);
      a.original = (await versionRow(target)).meta;
      need(a.original.enabled && !a.original.busy, "没有可用的初始安装入口");
    },
    install: async () => {
      const { button, meta } = await versionRow(target);
      need(button && meta.enabled && !meta.busy, "安装按钮已消失或禁用");
      await button.click();
      const prompt = "Install " + name + " " + target.version + "?";
      await notice(
        new RegExp("^" + prompt.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&") + "$"),
        a,
        "Install",
      );
      started = performance.now();
    },
    observeTransfer: async () => {
      await notice(running, a, undefined, 18000);
      a.transfer = await d.wait(
        () => active() ?? false,
        180000,
        "未获得两个增长的真实下载字节样本",
        100,
      );
      a.activeBytes = [a.transfer.bytes, a.transfer.total];
    },
    cancel: async () => {
      const button = await notificationButton(
        running,
        "Cancel",
        (a.cancelTarget = []),
      );
      a.cancelClicked = await trustedClick(button, () => {
        resample();
        a.cancelClickAt = now();
      });
      a.cancelAt = now();
    },
    readNotice: async () =>
      record("readNotice", async () => {
        await notice(end, a, undefined, 18000);
        a.cancelNotice = a.notices.at(-1);
        a.noticeAt = now();
      }),
    readDetails: async () => record("readDetails", () => readDetails(a)),
    inspectRow: async () => {
      a.during = (await versionRow(target)).meta;
      a.rowAt = now();
      a.busy = !a.during.enabled || a.during.busy;
      a.duringNotices = await notifications();
      a.stillRunning = a.duringNotices.some((s: string) => running.test(s));
      resample();
    },
    waitForFinish: async () =>
      record("waitForFinish", async () => {
        a.finishNotice = await d.wait(
          async () => {
            const message = (await notifications()).find((s) => end.test(s));
            if (message) return message;
            watch.poll(stderr, performance.now() - started);
            return false;
          },
          maxTransferMs + 5000,
          "等待原例工具链安装完成",
          200,
        );
        a.notices.push(a.finishNotice);
        a.noticeAt = now();
      }),
    checkState: async () => {
      await d.sleep(1250);
      await record("afterInstall", async () => {
        a.afterInstall = originalState(list(name, "afterInstall"), target);
      });
      // Inspect the extension's automatic refresh. An explicit index update
      // could hide the stale row which this reproduction is meant to detect.
      await record("afterRefresh", async () => {
        const tree = await showTarget(target);
        const { meta } = await versionRow(target);
        const pkg = await pane.findItem(name);
        need(pkg && (await pkg.isDisplayed()), "终态软件包标签不可见");
        const label = await pkg.getText();
        const installed =
          /\b1\/\d+ installed/.test(label) || /codicon-check\b/.test(meta.html);
        a.afterRefresh = { tree, meta, label, installed };
        a.finalBusy = meta.busy;
      });
      await record("afterRefreshCli", async () => {
        a.afterRefreshCli = originalState(
          list(name, "afterRefreshCli"),
          target,
        );
      });
      await record("terminal", async () => {
        a.terminal = await notifications();
        a.stopped = !a.terminal.some((s: string) => running.test(s));
      });
    },
    capture: async () =>
      record("capture-" + stage, async () => {
        const file = id + "-" + (a.screens.length + 1) + "-" + stage + ".png";
        fs.writeFileSync(proof(file), await d.takeScreenshot(), {
          encoding: "base64",
          flag: "wx",
        });
        a.screens.push({ stage, file, at: now() });
      }),
    verify: async () => {
      if (errors.length) throw errors[0];
      a.faults = originalFaults(id, a);
      assert.deepEqual(a.faults, [], a.faults.join("；"));
    },
  };
  const { actions: required, mandatory } = originalChecks[id];
  if (
    ops.at(-1) !== "verify" ||
    mandatory.some((op) => ops[ops.indexOf(op) + 1] !== "capture") ||
    ops.some((op, i) => op === "capture" && (!i || ops[i - 1] === op)) ||
    JSON.stringify(ops.filter((op) => op !== "capture")) !==
      JSON.stringify(required)
  )
    throw Error("原例动作序列与审核结果不符");
  for (const op of ops) {
    if (op !== "capture") stage = op;
    a.actions.push({ op, at: now() });
    await handlers[op]();
  }
}
