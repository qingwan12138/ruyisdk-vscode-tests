import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { By, InputBox, Key, Workbench } from "vscode-extension-tester";
import { browser, cfg, visible, frame, notice } from "./pages";
import { query } from "./news";
import { Blocked } from "./results";

const shot = async (name: string) =>
  fs.writeFileSync(
    join(cfg.out, name + ".png"),
    await browser.driver.takeScreenshot(),
    "base64",
  );
export async function palette(a: any) {
  const d = browser.driver;
  a.results = {};
  for (const title of ["Show Home Page", "Activate Venv", "Deactivate Venv"]) {
    await d.actions().sendKeys(Key.F1).perform();
    const box = await InputBox.create(8000);
    await box.setText(">RuyiSDK: " + title);
    let prev = "";
    const rows = await d.wait(
      async () => {
        const text = await (await visible(".quick-input-widget")).getText();
        const done =
          prev === text &&
          (text.includes(title) || /No matching|No results/i.test(text));
        prev = text;
        return done ? text : false;
      },
      8000,
      "命令面板未稳定",
      400,
    );
    a.results[title] = rows;
    await shot(title.replaceAll(" ", "-"));
    await box.cancel();
  }
  if (!a.results["Show Home Page"].includes("RuyiSDK: Show Home Page"))
    throw new Blocked("未找到对照命令");
  assert.ok(
    !["Activate Venv", "Deactivate Venv"].some((t) =>
      a.results[t].includes("RuyiSDK: " + t),
    ),
    "#308 侧栏专用命令出现在命令面板",
  );
}

export async function localRepo(a: any) {
  const dir = join(cfg.workspace, "local-index");
  const index = join(process.env.XDG_CACHE_HOME!, "ruyi/repos/ruyisdk");
  if (!fs.existsSync(index)) throw new Blocked("缺少仓库索引");
  fs.cpSync(index, dir, { recursive: true, verbatimSymlinks: true });
  const cli = (...args: string[]) =>
    execFileSync(cfg.binary, ["repo", ...args], { encoding: "utf8" });
  const repo = () => query("repo", "list").find((r) => r.id === "testlocal");
  try {
    cli("add", "testlocal", "--local", dir, "--name", "TestLocal");
    a.control = repo();
    cli("remove", "testlocal");
    if (!a.control || repo()) throw Error("仓库对照失败");
  } catch (e) {
    throw new Blocked(String(e));
  }
  await new Workbench().executeCommand("RuyiSDK: Add Repository");
  const enter = async (text: string) => {
    const box = await InputBox.create(8000);
    if (text) await box.setText(text);
    await box.confirm();
  };
  await visible(".quick-input-widget");
  await enter("testlocal");
  const prompt = async () =>
    browser.driver.executeScript<string>(() =>
      Array.from(document.querySelectorAll<HTMLElement>(".quick-input-widget"))
        .filter((el) => el.offsetWidth)
        .map((el) => el.innerText)
        .join(""),
    );
  await browser.driver.wait(
    async () => /repository URL/i.test(await prompt()),
    8000,
  );
  await shot("empty-url");
  await enter("");
  a.prompts = [];
  for (let i = 0; i < 5; i++) {
    await browser.driver.sleep(700);
    const text = await prompt();
    a.prompts.push(text);
    if (!text || /repository URL/i.test(text)) break;
    if (/local path/i.test(text)) {
      await enter(dir);
      break;
    }
    if (!/repository (name|priority|branch)/i.test(text))
      throw Error("未知仓库步骤 " + text);
    await enter(/repository name/i.test(text) ? "TestLocal" : "");
  }
  if (a.prompts.some((t: string) => /local path/i.test(t)))
    await notice(/Repository testlocal added|Failed to add repository/, a);
  a.repo = repo();
  assert.ok(
    a.repo?.local_path === dir && !a.repo.remote && a.repo.active,
    "#310 URL 留空后未能添加本地仓库",
  );
}

export async function conflict(a: any) {
  const names = ["gnu-upstream", "gnu-milkv-milkv-duo-bin"];
  const cmd = (args: string[]) =>
    spawnSync(cfg.binary, args, { encoding: "utf8", timeout: 300000 });
  if (cfg.setupError) throw new Blocked(cfg.setupError);
  const trial = cmd([
    "venv",
    "--without-sysroot",
    "-t",
    names[0],
    "-t",
    names[1],
    "generic",
    join(cfg.workspace, "conflict"),
  ]);
  a.control = trial.stderr + trial.stdout;
  if (
    !trial.status ||
    !(
      /riscv64-unknown-linux-gnu/.test(a.control) &&
      /covered|tuple|conflict/i.test(a.control)
    )
  )
    throw new Blocked("CLI 未证实目标元组冲突 " + a.control);
  await new Workbench().executeCommand("RuyiSDK: Create a New Venv");
  const box = await InputBox.create(10000);
  await box.setText("generic");
  await box.confirm();
  await visible(".quick-input-widget input[placeholder*='toolchains']");
  const tools = await InputBox.create(12000);
  a.choices = [];
  for (const n of names) {
    await tools.setText(n);
    const row = await browser.driver.wait(async () => {
      const r = await visible(".quick-input-widget .monaco-list-row");
      const t = await r.getText();
      return t.includes(n) && t.includes("Installed") ? r : false;
    }, 10000);
    if (!row) throw new Blocked("缺少工具链行");
    a.choices.push(await row.getText());
    await row.findElement(By.css(".monaco-checkbox")).then((el) => el.click());
    await browser.driver.sleep(500);
  }
  a.selection = await (await visible(".quick-input-widget")).getText();
  await shot("selected");
  await tools.confirm();
  await browser.driver.sleep(1300);
  a.after = await (await visible(".quick-input-widget")).getText();
  a.prompt = await (
    await visible(".quick-input-widget input")
  ).getAttribute("placeholder");
  if (/emulator/i.test(a.prompt) && !/2 Selected/i.test(a.selection))
    throw Error("未确认两条工具链均被选中");
  assert.ok(
    !/emulator/i.test(a.prompt) &&
      (/conflict|same target|target tuple/i.test(a.after) ||
        /1 Selected/i.test(a.selection)),
    "#309 同目标工具链未在选择阶段拦截",
  );
}

export async function board(a: any) {
  const d = browser.driver;
  await new Workbench().executeCommand("RuyiSDK: Show Home Page");
  await visible(".tab.active");
  await frame(async () => {
    await (await visible("button[onclick*=openBoardDocs]")).click();
  });
  await d.wait(
    async () =>
      /RuyiSDK Examples/.test(await (await visible(".tab.active")).getText()),
    15000,
  );
  await frame(async () => {
    const iframe = await visible("#board-docs-iframe");
    await d.switchTo().frame(iframe);
    try {
      a.text = await d.wait(
        async () =>
          d.executeScript<string>(() => document.body?.innerText?.trim() || ""),
        25000,
      );
    } catch {
      throw new Blocked("Board Docs 外部页面不可用");
    }
    if (
      !/RISC-V|RuyiSDK|开发板/i.test(a.text) ||
      /ERR_|Bad Gateway/.test(a.text)
    )
      throw new Blocked("未加载开发板文档");
    const target = await d.executeScript<any>(() => {
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
      );
      let n: Node | null;
      while ((n = walker.nextNode())) {
        const el = n.parentElement!;
        if (
          !el.offsetWidth ||
          !el.offsetHeight ||
          !n.textContent?.trim().match(/RuyiSDK Board Docs|RISC-V|Milk-V/)
        )
          continue;
        el.scrollIntoView({ block: "center" });
        const range = document.createRange();
        range.selectNodeContents(n);
        const rect = range.getClientRects()[0];
        if (!rect || rect.width < 10) continue;
        const s = getSelection()!;
        s.removeAllRanges();
        s.addRange(range);
        const box = el.getBoundingClientRect();
        return {
          el,
          text: s.toString(),
          x: Math.round(
            rect.left + rect.width / 2 - (box.left + box.width / 2),
          ),
          y: Math.round(
            rect.top + rect.height / 2 - (box.top + box.height / 2),
          ),
        };
      }
      return null;
    });
    if (!target?.text) throw new Blocked("未找到文档正文");
    a.selected = target.text;
    await d
      .actions()
      .move({ origin: target.el, x: target.x, y: target.y })
      .contextClick()
      .perform();
    a.retained = await d.executeScript("return getSelection().toString()");
    if (a.retained !== a.selected) throw new Blocked("右击后选区丢失");
  });
  await d.sleep(1000);
  await shot("board-menu");
  const items = await d.findElements(By.css(".context-view .action-label"));
  for (const el of items)
    if ((await el.getText()).trim() === "Copy") {
      await el.click();
      a.copy = true;
      break;
    }
  assert.ok(a.copy, "#311 开发板正文右键无 Copy");
  await d
    .actions()
    .keyDown(Key.CONTROL)
    .sendKeys("f")
    .keyUp(Key.CONTROL)
    .perform();
  const field = await visible(
    ".find-widget input,.webview-find-widget input,.simple-find-part input",
  );
  await field.sendKeys(
    Key.chord(Key.CONTROL, "a"),
    Key.chord(Key.CONTROL, "v"),
  );
  a.pasted = await field.getAttribute("value");
  assert.equal(a.pasted.trim(), a.selected.trim());
}
