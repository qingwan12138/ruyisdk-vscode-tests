import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import {
  ActivityBar,
  By,
  InputBox,
  Key,
  TextEditor,
  Workbench,
} from "vscode-extension-tester";
import { browser, cfg, notice, openPackages, stable, visible } from "../pages";
import { query } from "../news";
import { Blocked } from "../results";
import { cjkCoverage, observePaths } from "./extract-visible";
import {
  destinationLabels,
  manifestDelta,
  verifyCancellation,
  verifyDenial,
  verifyDestinations,
  verifyExtraction,
  verifyReadablePaths,
  type Destination,
  type Manifest,
} from "./extract-judge";

const pkg = "ruyisdk-demo",
  failed = "RuyiSDK failed to extract the source package";
const quick = ".quick-input-widget",
  items = quick + " .monaco-list-row";
const escape = (s: string) => s.replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&");
const stale = (e: unknown) =>
  e instanceof Error && e.name === "StaleElementReferenceError";

function snapshot(root: string) {
  const files: Manifest = Object.create(null);
  function walk(dir: string) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, item.name),
        key = relative(root, file);
      if (item.isDirectory()) {
        files[key + "/"] = "directory";
        walk(file);
      } else if (item.isFile())
        files[key] = createHash("sha256")
          .update(fs.readFileSync(file))
          .digest("hex");
      else if (item.isSymbolicLink())
        files[key] = "link:" + fs.readlinkSync(file);
      else throw new Blocked("隔离目录中出现不支持的文件类型");
    }
  }
  walk(root);
  return files;
}

function reference(a: any) {
  const rows = query("list", "--name-contains", pkg).filter(
    (p) =>
      p.ty === "pkglistoutput-v1" && p.category === "source" && p.name === pkg,
  );
  if (rows.length !== 1) throw new Blocked("真实索引缺少唯一的示例源码包");
  const v = rows[0].vers.find(
    (v: any) =>
      v.remarks?.includes("latest") && !v.remarks?.includes("prerelease"),
  );
  if (!v || !/^[\d][a-zA-Z0-9.+-]*$/.test(v.semver))
    throw new Blocked("示例源码没有可定位的正式版本");
  a.version = v.semver;
  a.source = pkg + " (" + v.semver + ")";
  a.spec = pkg + "(" + v.semver + ")";
  a.subfolder = pkg + "-" + v.semver;
  // Download into the real cache and establish an independent byte-for-byte
  // reference outside the observed workspace. No plugin call goes here.
  const dest = fs.mkdtempSync(join(dirname(cfg.workspace), "cli-source-"));
  const args = ["extract", "-d", dest, "--extract-without-subdir", a.spec];
  const op = spawnSync(cfg.binary, args, {
    encoding: "utf8",
    cwd: dest,
    timeout: 120000,
    maxBuffer: 8388608,
  });
  a.reference = {
    args,
    status: op.status,
    stderr: op.stderr?.slice(-1300),
    error: op.error?.message,
  };
  if (op.status !== 0) throw new Blocked("示例源码真实 CLI 预取失败");
  a.files = snapshot(dest);
  if (
    !a.files["rvv-autovec/test.c"] ||
    !fs.statSync(join(dest, "rvv-autovec/test.c")).size
  )
    throw new Blocked("真实示例源码已变化，无法核对解压结果");
}

async function shot(r: any, suffix: string) {
  const file = r.label + "-" + suffix + ".png";
  fs.writeFileSync(join(cfg.out, file), await browser.driver.takeScreenshot(), {
    flag: "wx",
    encoding: "base64",
  });
  (r.screens ??= []).push({ file, at: Date.now() });
}
function calls() {
  return fs
    .readFileSync(cfg.calls, "utf8")
    .split("\n")
    .slice(0, -1)
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((c) => c.args.includes("extract"));
}
async function notices() {
  const list: string[] = [];
  for (const n of await new Workbench().getNotifications())
    try {
      if (await n.isDisplayed()) list.push(await n.getMessage());
    } catch (e) {
      if (!stale(e)) throw e;
    }
  return list;
}
async function waitClosed() {
  await browser.driver.wait(
    async () => {
      for (const row of await browser.driver.findElements(By.css(quick)))
        try {
          if (await row.isDisplayed()) return false;
        } catch (e) {
          if (!stale(e)) throw e;
        }
      return true;
    },
    7500,
    "目录选择器未关闭",
  );
}

async function fromExplorer(base: string, r: any) {
  const explorer = await new ActivityBar().getViewControl("Explorer");
  if (!explorer) throw Error("找不到文件资源管理器");
  await explorer.openView();
  const row = await browser.driver.wait(
    async () => {
      const list = await browser.driver.findElements(
        By.css(".explorer-folders-view .monaco-list-row .label-name"),
      );
      for (const item of list)
        try {
          if (
            (await item.isDisplayed()) &&
            (await item.getText()) === basename(base)
          )
            return item;
        } catch (e) {
          if (!stale(e)) throw e;
        }
      return false;
    },
    12000,
    "未找到隔离解压目录",
  );
  if (!row) throw Error("缺少目录");
  await browser.driver.actions().move({ origin: row }).contextClick().perform();
  const menu = await visible(".context-view .monaco-menu");
  r.context = await menu.getText();
  if (!r.context.startsWith("Extract RuyiSDK Package"))
    throw new Blocked("缺少文件夹右键解压入口或菜单顺序有变化");
  await browser.driver.sleep(600);
  await browser.driver
    .actions()
    .sendKeys(Key.HOME)
    .sendKeys(Key.ENTER)
    .perform();
}

async function picker(a: any, r: any, base: string) {
  r.started = Date.now();
  r.base = base;
  if (base === cfg.workspace)
    await new Workbench().executeCommand("RuyiSDK: Extract RuyiSDK Package");
  else await fromExplorer(base, r);
  await visible(
    quick + " input[placeholder*='package version to extract']",
    20000,
  );
  const box = await InputBox.create(5000);
  await box.setText(pkg);
  const entry = await browser.driver.wait(
    async () => {
      for (const row of await browser.driver.findElements(By.css(items)))
        try {
          if (
            (await row.isDisplayed()) &&
            (await row.getText()).trim() === a.source
          )
            return row;
        } catch (e) {
          if (!stale(e)) throw e;
        }
      return false;
    },
    9000,
    "列表未出现与真实索引一致的源码版本",
  );
  if (!entry) throw Error("未找到对应包版本");
  r.choice = await entry.getText();
  await entry.click();
  await visible(quick + " input[placeholder*='extraction folder']");
  await browser.driver.wait(
    async () => {
      const rows = await browser.driver.executeScript<Destination[]>(() => {
        return Array.from(
          document.querySelectorAll<HTMLElement>(
            ".quick-input-widget .monaco-list-row",
          ),
        )
          .filter(
            (x) =>
              x.checkVisibility({
                checkOpacity: true,
                checkVisibilityCSS: true,
              }) && x.getBoundingClientRect().height > 0,
          )
          .map((x) => ({
            label:
              x.querySelector<HTMLElement>(".label-name")?.innerText.trim() ??
              "",
            description:
              x
                .querySelector<HTMLElement>(".label-description")
                ?.innerText.trim() ?? "",
            text:
              x.innerText
                .replaceAll("\u00a0", " ")
                .split("\n")
                .find((s) => s.startsWith("Extracted path: ")) ?? "",
          }));
      });
      r.destinations = rows;
      return rows.length === 3;
    },
    6000,
    "解压目标选择器未显示三个可见目标",
  );
  await shot(r, "picker");
}
async function choose(index: number) {
  for (const row of await browser.driver.findElements(By.css(items))) {
    if (!(await row.isDisplayed())) continue;
    if ((await row.getText()).trim().startsWith(destinationLabels[index])) {
      await row.click();
      return;
    }
  }
  throw Error("缺少指定目标选项 " + destinationLabels[index]);
}
async function manual(r: any, target?: string) {
  await choose(2);
  const button = await visible(quick + " .monaco-button", 12000);
  const dialog = await InputBox.create(10000);
  r.button = await button.getText();
  if (!["OK", "Select Extraction Folder"].includes(r.button))
    throw Error("无法确认手动目录选择器");
  if (!target) {
    await shot(r, "manual");
    await dialog.cancel();
    return;
  }
  const value = target + "/";
  await dialog.setText(value);
  await browser.driver.sleep(900);
  r.manualPath = await dialog.getText();
  if (r.manualPath !== value) throw Error("手动选择器未录入目标路径");
  await shot(r, "manual");
  for (let i = 0; i < 3; i++) {
    const state = await browser.driver.executeScript<{
      path?: string;
      button?: string;
      open: boolean;
    }>(() => {
      const b = document.querySelector<HTMLElement>(
        ".quick-input-widget .monaco-button",
      );
      return {
        path: document.querySelector<HTMLInputElement>(
          ".quick-input-widget input",
        )?.value,
        button: b?.innerText,
        open: !!b?.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }),
      };
    });
    if (!state.open || state.path !== value || state.button !== r.button) break;
    await (await visible(quick + " .monaco-button")).click();
    await browser.driver.sleep(750);
  }
  await waitClosed();
}
function check(a: any, fn: () => void) {
  try {
    fn();
  } catch (e) {
    if (!(e instanceof assert.AssertionError)) throw e;
    a.faults.push(e.message.slice(0, 700));
  }
}
function next(a: any, label: string) {
  const row: any = { label };
  a.steps.push(row);
  return row;
}
async function cancel(a: any, name: string, dialog = false) {
  const r = next(a, name);
  const before = snapshot(cfg.workspace),
    count = calls().length;
  await picker(a, r, cfg.workspace);
  if (dialog) await manual(r);
  else await (await InputBox.create(5000)).cancel();
  await waitClosed();
  r.notices = [];
  const deadline = Date.now() + 1600;
  do {
    r.notices.push(...(await notices()));
    await browser.driver.sleep(140);
  } while (Date.now() < deadline);
  r.finished = Date.now();
  r.before = before;
  r.change = manifestDelta(before, snapshot(cfg.workspace));
  r.extracts = calls().length - count;
  await shot(r, "cancelled");
  check(a, () => verifyCancellation(r.change, r.extracts, r.notices));
}

async function perform(
  a: any,
  label: string,
  base: string,
  index: number,
  dest: string,
  deny = false,
) {
  const r = next(a, label),
    before = snapshot(cfg.workspace),
    count = calls().length;
  r.path = dest;
  r.relative = relative(cfg.workspace, dest);
  r.created = !fs.existsSync(dest);
  r.source = a.source;
  await picker(a, r, base);
  if (a.s048Fonts) {
    try {
      await observePaths(
        browser.driver,
        base,
        a.subfolder,
        (suffix) => shot(r, suffix),
        (proof) => {
          r.visibility = proof;
        },
      );
    } catch (e) {
      // Keep the initial shot and every probe. Finish all three extractions
      // before classifying a missing observation as a harness error.
      r.observationError = String(e).slice(0, 500);
    }
  }
  check(a, () => verifyDestinations(r.destinations, base, a.subfolder));
  if (index === 2) await manual(r, dest);
  else await choose(index);
  await notice(
    new RegExp(
      "^Successfully extracted .* to " + escape(dest) + "$|^" + failed + "$",
    ),
    r,
    undefined,
    60000,
  );
  r.notice = r.notices.at(-1);
  await shot(r, "terminal");
  const extracted = calls().slice(count);
  r.calls = extracted;
  if (
    extracted.length !== 1 ||
    extracted[0].binary !== cfg.binary ||
    !extracted[0].parent.endsWith("/code")
  )
    throw new Blocked("缺少唯一来自插件的实际解压进程");
  const op = extracted[0];
  r.exit = op.exit;
  r.finished = Date.now();
  r.change = manifestDelta(before, snapshot(cfg.workspace));
  check(a, () =>
    assert.deepEqual(
      op.args,
      ["extract", "-d", dest, "--extract-without-subdir", a.spec],
      "提取命令与所选软件包或目标目录不符",
    ),
  );
  if (!deny) {
    check(a, () => verifyExtraction({ ...r, files: a.files }));
    return;
  }
  const stderr = join(cfg.out, "extract.stderr");
  if (!fs.existsSync(stderr)) throw new Blocked("缺少真实解压错误日志");
  fs.copyFileSync(
    stderr,
    join(cfg.out, "S050-failure.stderr"),
    fs.constants.COPYFILE_EXCL,
  );
  r.stderr = fs.readFileSync(stderr, "utf8").trim();
  r.details = "";
  if (r.notice === failed) {
    await notice(new RegExp("^" + failed + "$"), r, "View Details");
    await visible(".editor-instance .monaco-editor .view-lines");
    r.details = (await new TextEditor().getText()).trim();
    await shot(r, "details");
  }
  r.remaining = await notices();
  check(a, () => verifyDenial(r));
}

export async function extractUI(id: string, a: any) {
  const root = cfg.workspace;
  if (
    !["S048", "S049", "S050"].includes(id) ||
    process.platform !== "linux" ||
    !process.getuid?.() ||
    cfg.backend !== "real" ||
    cfg.version !== "0.1.9-beta.1" ||
    cfg.ruyiVersion !== "0.55.0"
  )
    throw new Blocked(
      "解压用例需要 Linux 普通账户与目标插件和真实 Ruyi 0.55.0",
    );
  if (
    fs.realpathSync(root) !== root ||
    !/^\/tmp\/p0-[\w-]+$/.test(dirname(root)) ||
    process.env.HOME !== join(dirname(root), "home")
  )
    throw new Blocked("解压工作区必须在独立临时环境内");
  if (!cfg.settings["files.simpleDialog.enable"])
    throw new Blocked("需要可操作的 VS Code 目录选择器");
  a.steps = [];
  a.faults = [];
  reference(a);
  const guard = join(root, "保留 文件.txt");
  fs.writeFileSync(guard, "existing file", { flag: "wx" });
  const manualPath = join(root, "手动 目标");
  fs.mkdirSync(manualPath);
  const folders = ["p3-current", "p3-nested", "p3-select"].map((s) =>
    join(root, s),
  );
  if (id === "S048") {
    if (
      root.length < 48 ||
      !root.includes(" ") ||
      !/[\u4e00-\u9fff]/.test(root)
    )
      throw new Blocked("要求包含中文和空格的较长工作区路径");
    a.s048Fonts = cjkCoverage(root);
    for (const dir of folders) fs.mkdirSync(dir);
  }
  await openPackages();
  await stable((s) => s.rows.length > 0);
  if (id === "S048") {
    await perform(a, "current", folders[0], 0, folders[0]);
    await perform(a, "nested", folders[1], 1, join(folders[1], a.subfolder));
    await perform(a, "manual", folders[2], 2, manualPath);
  } else if (id === "S049") {
    await cancel(a, "cancel-target");
    await cancel(a, "cancel-manual", true);
    await cancel(a, "reopen-target");
    check(a, () =>
      verifyDestinations(a.steps[2].destinations, root, a.subfolder),
    );
    a.allCalls = calls();
    check(a, () => assert.deepEqual(a.allCalls, []));
  } else {
    const dir = join(root, "denied");
    fs.mkdirSync(dir);
    fs.writeFileSync(join(dir, "保留 文件.txt"), "keep", { flag: "wx" });
    const mode = fs.statSync(dir).mode & 0o777;
    try {
      fs.chmodSync(dir, 0o555);
      a.permissions = fs.statSync(dir).mode & 0o777;
      try {
        fs.accessSync(dir, fs.constants.W_OK);
        throw new Blocked("当前账户仍可写入受限目录");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EACCES") throw e;
      }
      await perform(a, "denied", root, 2, dir, true);
    } finally {
      fs.chmodSync(dir, mode);
    }
    await perform(a, "recovery", root, 0, root);
    a.protected = fs.readFileSync(join(dir, "保留 文件.txt"), "utf8");
    check(a, () => assert.equal(a.protected, "keep"));
  }
  a.guard = fs.readFileSync(guard, "utf8");
  assert.equal(a.guard, "existing file");
  if (id === "S048") {
    assert.deepEqual(
      a.steps.map((s: any) => s.label),
      ["current", "nested", "manual"],
    );
    const fonts = a.s048Fonts as ReturnType<typeof cjkCoverage>;
    const missing =
      !fonts.length || fonts.some((f) => f.exit !== 0 || !f.family);
    const errors: string[] = [];
    for (const step of a.steps) {
      if (step.observationError || !step.visibility)
        errors.push(
          step.label + " " + (step.observationError ?? "缺少初始可见性记录"),
        );
      else if (!missing)
        check(a, () =>
          verifyReadablePaths(
            step.visibility,
            step.base,
            a.subfolder,
            step.label,
            step.screens,
          ),
        );
    }
    // A fault in extraction or an independently verified unreadable path
    // takes precedence over any other incomplete observation.
    if (!a.faults.length) {
      if (missing)
        throw new Blocked(
          "无法确认工作区中文字符的字体覆盖，不能由详情文本推断可读",
        );
      if (errors.length) throw Error(errors.join("；"));
    }
  }
  assert.deepEqual(a.faults, [], a.faults.join("；"));
}
