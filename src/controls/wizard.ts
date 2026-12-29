import assert from "node:assert/strict";
import { Key } from "selenium-webdriver";
import fs from "node:fs";
import { join, dirname } from "node:path";
import {
  By,
  Workbench,
  InputBox,
  TextEditor,
  NotificationType,
} from "vscode-extension-tester";
import { cfg, browser, visible, notice } from "../pages";
import {
  controls,
  validateQueryFailure,
  validateSelection,
  visibleVersion,
  prompts,
} from "./contract";
import {
  checkEmpty,
  checkLifecycle,
  checkRecording,
  type Reply,
} from "./proof";
import { observeWizard, watchEmptyWorkspace } from "./observe";
import { recordPicker } from "./record";
import { checkProfiles, checkBulk, checkExits } from "./options";
const widget = ".quick-input-widget";
const language = cfg.locale === "zh-cn" ? "zh-cn" : "en";
const labels = prompts[language];
const toolPrompt = labels.tools;
async function box(prompt: string) {
  await visible(widget + " input[placeholder*='" + prompt + "']", 18000);
  return InputBox.create(8000);
}
async function pick(prompt: string, text: string) {
  const b = await box(prompt);
  await b.setText(text);
  await b.confirm();
}
async function start() {
  await new Workbench().executeCommand(labels.command);
}
async function profile() {
  await start();
  await pick(labels.profile, "generic");
}
type Tool = { name: string; checked: boolean };
async function choices() {
  const rows = await browser.driver.findElements(
    By.css(widget + " .monaco-list-row"),
  );
  const visibleTools: Tool[] = [];
  for (const row of rows) {
    if (!(await row.isDisplayed())) continue;
    const plain = (await row.getText()).replace(/\s+/g, " ");
    const cells = await row.findElements(By.css(".monaco-checkbox"));
    if (cells.length !== 1 || !(await cells[0].isDisplayed())) continue;
    const checked = await cells[0].getAttribute("aria-checked");
    if (checked !== "true" && checked !== "false")
      throw Error("看不到工具链勾选状态 " + checked);
    visibleTools.push({ name: plain, checked: checked === "true" });
  }
  return visibleTools;
}
async function stableTools() {
  await box(toolPrompt);
  let before = "";
  return browser.driver.wait(
    async () => {
      try {
        const list = await choices(),
          now = JSON.stringify(list);
        if (list.length && now === before) return list;
        before = now;
        return false;
      } catch (e) {
        if (e instanceof Error && e.name === "StaleElementReferenceError")
          return false;
        throw e;
      }
    },
    13000,
    "未取得稳定可见的工具链版本",
    350,
  ) as Promise<Tool[]>;
}
const key = (row: Tool) => visibleVersion(row.name);
const g1 = "gnu@1.0.0",
  g2 = "gnu@2.0.0",
  l7 = "llvm@7.0.0";
function verifyChoices(rows: Tool[], selected: string[], filtered = false) {
  assert.deepEqual(rows.map(key).sort(), filtered ? [g1, g2] : [g1, g2, l7]);
  assert.ok(rows.every((r) => r.name.includes(labels.installed)));
  assert.deepEqual(
    rows
      .filter((r) => r.checked)
      .map(key)
      .sort(),
    selected,
  );
}
async function toggle(version: string) {
  const rows = await browser.driver.findElements(
    By.css(widget + " .monaco-list-row"),
  );
  for (const row of rows) {
    if (!(await row.isDisplayed())) continue;
    const name = (await row.getText()).replace(/\s+/g, " ");
    if (key({ name, checked: false }) === version) {
      const button = await row.findElement(By.css(".monaco-checkbox"));
      assert.ok(await button.isDisplayed());
      await button.click();
      return;
    }
  }
  throw Error("缺少真实候选 " + version);
}
async function finish(path: string, kind = "Disabled") {
  await pick("Path to create", path);
  await pick("Include a sysroot", kind);
  if (kind === "Disabled") await (await box("Specifier of extra")).cancel();
}
async function closed() {
  await browser.driver.wait(
    async () => {
      for (const p of await browser.driver.findElements(By.css(widget))) {
        if (await p.isDisplayed()) return false;
      }
      return true;
    },
    6500,
    "先前的选择器仍然可见",
  );
}
async function message(pattern: RegExp, canBeDialog = false) {
  return browser.driver.wait(
    async () => {
      if (canBeDialog)
        for (const dialog of await browser.driver.findElements(
          By.css(".monaco-dialog-box"),
        )) {
          if (!(await dialog.isDisplayed())) continue;
          const text = await dialog.getText();
          if (
            text.includes("RuyiSDK: Create a New Venv") &&
            pattern.test(text)
          ) {
            const buttons = await dialog.findElements(By.css(".monaco-button"));
            return {
              text,
              buttons: await Promise.all(buttons.map((b) => b.getText())),
              modal: true,
            };
          }
        }
      for (const note of await new Workbench().getNotifications()) {
        try {
          const text = await note.getMessage();
          if (pattern.test(text))
            return {
              text,
              buttons: await Promise.all(
                (await note.getActions()).map((b) => b.getText()),
              ),
            };
        } catch (err) {
          if (!(
            err instanceof Error && err.name === "StaleElementReferenceError"
          ))
            throw err;
        }
      }
      return false;
    },
    17000,
    "没有取得可见通知 " + pattern,
  ) as Promise<{ text: string; buttons: string[] }>;
}
export async function wizardProbe(id: string, a: any) {
  assert.ok(
    Object.hasOwn(controls, id) &&
      cfg.backend === "fixture" &&
      cfg.version === "0.1.9-beta.1",
  );
  assert.equal(cfg.ruyiVersion, "0.55.0");
  const dir = dirname(cfg.ruyi),
    file = join(dir, "p3-wizard"),
    trace = join(dir, "p3-queries.jsonl");
  const mode = (k: string) => fs.writeFileSync(file, k);
  const calls = (): Reply[] =>
    fs.existsSync(trace)
      ? fs
          .readFileSync(trace, "utf8")
          .trim()
          .split(/\n/)
          .filter(Boolean)
          .map((s) => JSON.parse(s))
      : [];
  const creates = () => calls().filter((c) => c.args.includes("venv"));
  a.steps = [];
  const shot = async (stage: string, data: unknown) => {
    const image = id + "-" + stage + ".png";
    fs.writeFileSync(
      join(cfg.out, image),
      await browser.driver.takeScreenshot(),
      "base64",
    );
    a.steps.push({ stage, data, image, at: Date.now() });
  };
  const candidates = async (
    stage: string,
    expected: string[],
    filtered = false,
  ) => {
    const rows = await stableTools();
    await shot(stage, rows);
    verifyChoices(rows, expected, filtered);
  };
  const chooseProfile = async (name: "generic" | "standard") => {
    await start();
    await box(labels.profile);
    const options = await browser.driver.wait(
      async () => {
        const visibleRows = [];
        for (const el of await browser.driver.findElements(
          By.css(widget + " .monaco-list-row"),
        )) {
          if (await el.isDisplayed())
            visibleRows.push({ el, text: await el.getText() });
        }
        return visibleRows.length === 2 ? visibleRows : false;
      },
      9000,
      "没有同时显示两份配置",
    );
    assert.ok(options);
    const rows = options.map((o) => o.text);
    await shot(name, { selected: name, rows });
    const matching = options.filter((o) => o.text.startsWith(name));
    assert.equal(matching.length, 1);
    await matching[0].el.click();
  };
  const finishObserving = async () => {
    await closed();
    await browser.driver.wait(
      () =>
        browser.driver.executeScript(
          () => window.p3WizardFrames?.rows.at(-1)?.prompt === "",
        ),
      3000,
      "最后一帧仍在显示选择器",
    );
    a.frames = await stopObserver!();
    stopObserver = undefined;
  };
  const selectOne = async () => {
    await candidates("available", []);
    await toggle(g2);
    await candidates("selected", [g2]);
    await (await box(toolPrompt)).confirm();
  };
  const failure =
    /P3_QUERY_|Failed to create venv|No toolchains|Failed to get toolchains|resulted in an error|Error running command/i;
  let stopRecording: Awaited<ReturnType<typeof recordPicker>> | undefined;
  let stopObserver: Awaited<ReturnType<typeof observeWizard>> | undefined;
  let stopWatching: ReturnType<typeof watchEmptyWorkspace> | undefined;
  let readTree: (() => Promise<unknown>) | undefined;
  try {
    mode(id);
    if (id === "S073") {
      const { openTree, view } = await import("../frontier/venv.js");
      const tree = await openTree();
      readTree = () => view(tree);
      a.lifecycle = { before: await readTree() };
      await shot("before-create", a.lifecycle.before);
      stopObserver = await observeWizard();
    }
    if (id === "S065") {
      stopWatching = watchEmptyWorkspace(cfg.workspace);
      stopObserver = await observeWizard();
    }
    if (id === "S067") stopRecording = await recordPicker(cfg.out);
    if (id === "S066") {
      stopObserver = await observeWizard();
      await chooseProfile("generic");
      const note = await message(
        /No toolchains|Failed to create venv|工具链|创建虚拟环境失败/,
      );
      await shot("mismatch", note);
      assert.equal(note.text, labels.mismatch);
      await closed();
      assert.equal(creates().length, 0);
      for (const n of await new Workbench().getNotifications())
        if ((await n.getMessage()) === note.text) await n.dismiss();
      await chooseProfile("standard");
      await candidates("available", []);
      await (await box(toolPrompt)).cancel();
      await finishObserving();
      a.profiles = checkProfiles(language, a.steps, calls(), a.frames);
      return;
    }
    if (id === "S068") stopObserver = await observeWizard();
    if (id === "S065") {
      for (const sample of ["empty", "foreign"]) {
        mode(sample);
        await profile();
        const note = await message(
          /No toolchains|Failed to create venv|工具链|创建虚拟环境失败/,
        );
        await shot(sample, note);
        assert.equal(note.text, labels.none);
        await closed();
        const current = calls().filter((row) => row.kind === sample);
        assert.ok(current.some((row) => row.args.includes("toolchain")));
        assert.equal(creates().length, 0);
        for (const n of await new Workbench().getNotifications())
          if ((await n.getMessage()) === note.text) await n.dismiss();
      }
      mode("recovered");
    }
    if (id === "S069") await start();
    else await profile();
    if (["S064", "S065"].includes(id)) {
      await candidates("available", []);
      await (await box(toolPrompt)).cancel();
      await closed();
      assert.equal(creates().length, 0);
      if (id === "S065") {
        a.frames = await stopObserver!();
        stopObserver = undefined;
        a.workspace = stopWatching!();
        stopWatching = undefined;
        checkEmpty(language, a.frames, calls(), a.workspace);
      }
      return;
    }
    if (id === "S067") {
      await candidates("before", []);
      await toggle(g1);
      await candidates("first", [g1]);
      await toggle(l7);
      await candidates("two", [g1, l7]);
      await toggle(g2);
      await candidates("upgrade", [g2, l7]);
      const picker = await box(toolPrompt);
      await picker.setText("gnu");
      await candidates("filter", [g2], true);
      await toggle(g1);
      await candidates("switch-back", [g1], true);
      await picker.setText("");
      await candidates("restore", [g1, l7]);
      await picker.confirm();
      await pick("Include an emulator", "No");
      await finish("./p3-venv");
      await notice(/Venv created successfully/, a);
      assert.equal(creates().length, 1);
      validateSelection(creates()[0].args);
      const finishVideo = stopRecording!;
      stopRecording = undefined;
      a.video = await finishVideo();
      checkRecording(a.video, a.steps);
      return;
    }
    if (id === "S068") {
      const unselected = async (stage: string) => {
        const rows = await stableTools();
        await shot(stage, rows);
        assert.deepEqual(
          rows.filter((r) => r.checked),
          [],
        );
        assert.deepEqual(rows.map(key).sort(), ["clang@9.0.0", g1, g2, l7]);
      };
      const selectAll = () =>
        visible(widget + " .quick-input-header > .monaco-checkbox");
      await unselected("before");
      await (await selectAll()).click();
      const mouse = await stableTools();
      await shot("mouse", mouse);
      checkBulk(mouse);
      await (await box(toolPrompt)).cancel();
      await closed();
      await profile();
      await unselected("reopen");
      await (await selectAll()).sendKeys(Key.SPACE);
      a.bulkKeys = await browser.driver.executeScript(
        () => window.p3WizardFrames?.bulkKeys,
      );
      const keyboard = await stableTools();
      await shot("keyboard", keyboard);
      for (const version of checkBulk(keyboard)) await toggle(version);
      await unselected("cleared");
      await (await box(toolPrompt)).confirm();
      await closed();
      assert.equal(creates().length, 0);
      await profile();
      await unselected("final");
      await (await box(toolPrompt)).cancel();
      await finishObserving();
      a.exits = checkExits(a.steps, calls(), a.frames, a.bulkKeys);
      return;
    }
    if (["S071", "S072", "S073"].includes(id)) {
      await selectOne();
      await pick("Include an emulator", id === "S071" ? "Yes" : "No");
      if (id === "S072") await finish("./p3-first", "Select a Package");
      if (id === "S073") {
        await finish("./p3-first");
        const pending = await message(/Creating venv/);
        await shot("pending", pending);
      }
    }
    a.errorNotice = await message(failure, id === "S070");
    await shot("error", a.errorNotice);
    if (a.errorNotice.modal) {
      assert.deepEqual(a.errorNotice.buttons, ["OK"]);
      await (await visible(".monaco-dialog-box .monaco-button")).click();
    }
    await closed();
    const errors = calls().filter((c) => c.code !== 0);
    assert.equal(errors.length, 1);
    assert.equal(creates().length, id === "S073" ? 1 : 0);
    const openDetails = async () => {
      if (id === "S073") {
        const center = await new Workbench().openNotificationsCenter();
        const entries = await center.getNotifications(NotificationType.Any);
        const messages = await Promise.all(entries.map((x) => x.getMessage()));
        await shot("center", messages);
        const matching = entries.filter(
          (_, i) => messages[i] === "Failed to create venv",
        );
        assert.equal(matching.length, 1, "重试后应仍能查看原来的失败通知");
        assert.ok(messages.some((x) => x === "Venv created successfully."));
        a.lifecycle.selectStart = Date.now();
        await matching[0].takeAction("View Details");
        a.lifecycle.selectEnd = Date.now();
        a.lifecycle.selectedAt = await browser.driver.executeScript(
          () => window.p3WizardFrames?.selectedAt ?? null,
        );
      } else await notice(/Failed to create venv/, a, "View Details");
      a.detail = await browser.driver.wait(
        async () => {
          try {
            const text = await new TextEditor().getText();
            if (text.trim()) return text;
          } catch (e) {
            if (!(
              e instanceof Error && /StaleElement|NoSuchElement/.test(e.name)
            ))
              throw e;
          }
          return false;
        },
        10000,
        "详情不可见",
      );
      await shot("details", a.detail);
    };
    if (id !== "S073" && a.errorNotice.buttons.includes("View Details"))
      await openDetails();
    // Re-enter with the same HOME, workbench and extension process.
    mode(["S072", "S073"].includes(id) ? "retry-create" : "recovered");
    if (id === "S073") {
      a.lifecycle.afterFailure = await readTree!();
      await shot("after-failure", a.lifecycle.afterFailure);
      const shown = await new Workbench().getNotifications();
      const texts = await Promise.all(shown.map((n) => n.getMessage()));
      assert.ok(creates()[0].args.includes("./p3-first"));
      a.beforeRetry = texts;
      assert.ok(
        texts.every((v) => !/Venv created successfully|Creating venv/.test(v)),
      );
      // A disappearing toast can also mean auto-hide. Check the center before
      // doing anything that starts another progress notification.
      const center = await new Workbench().openNotificationsCenter();
      const entries = await center.getNotifications(NotificationType.Any);
      const inbox = await Promise.all(entries.map((n) => n.getMessage()));
      a.lifecycle.inbox = inbox;
      await shot("unhandled", inbox);
      await center.close();
      a.lifecycle.retryAt = Date.now();
    }
    await profile();
    await candidates("retry", []);
    if (id === "S071" || id === "S072" || id === "S073") {
      await toggle(g2);
      await (await box(toolPrompt)).confirm();
      await pick("Include an emulator", id === "S071" ? "Yes" : "No");
      if (id === "S071") {
        const picker = await box("Select an emulator");
        a.emulators = await (await visible(widget)).getText();
        await shot("retry-emulator", a.emulators);
        assert.match(a.emulators, /qemu/);
        await picker.cancel();
      } else if (id === "S072") {
        await pick("Path to create", "./new");
        await pick("Include a sysroot", "Disabled");
        const extra = await box("Specifier of extra");
        await extra.cancel();
        await notice(/Venv created successfully/, a);
        const last = creates().at(-1)!;
        assert.ok(
          last.args.includes("./new") &&
            last.args.includes("--without-sysroot"),
        );
        assert.equal(creates().length, 1);
      } else {
        await finish("./p3-next");
        await notice(/Venv created successfully/, a);
        assert.equal(creates().length, 2);
        assert.ok(creates()[1].args.includes("./p3-next"));
        await openDetails();
        assert.ok(!a.detail.includes("p3-next"));
        a.frames = await stopObserver!();
        stopObserver = undefined;
        a.timing = checkLifecycle(a.frames, calls(), a.lifecycle);
      }
    } else await (await box(toolPrompt)).cancel();
    await closed();
    validateQueryFailure(id, a.errorNotice.text, a.detail ?? "");
  } finally {
    if (stopWatching) a.workspace = stopWatching();
    if (stopObserver) a.frames = await stopObserver().catch(String);
    if (stopRecording) a.video = await stopRecording().catch(String);
    a.trace = calls();
    fs.rmSync(file, { force: true });
    const log = fs.readFileSync(cfg.calls, "utf8");
    a.unexpected = log
      .split(/\n/)
      .filter((s) => s && JSON.parse(s).args.includes("install"));
    if (a.unexpected.length) assert.fail("受控创建操作意外请求安装依赖");
  }
}
