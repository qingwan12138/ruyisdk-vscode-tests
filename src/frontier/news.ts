import assert from "node:assert/strict";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { networkInterfaces } from "node:os";
import { createConnection } from "node:net";
import { By, Key } from "vscode-extension-tester";
import { watchNewsAccess } from "./news-access";
import { verifyPasted } from "./visible-evidence";
import type { WebElement } from "selenium-webdriver";
import { browser, cfg, frame, openPackages, visible } from "../pages";
import { Blocked } from "../results";
import { openNews } from "../news";
import {
  checkClipboard,
  checkRounds,
  newsRoot,
  verifyMarkedContent,
} from "./news-judge";
import { checkFile, panelCache, type NewsRound } from "./news-setup";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
async function shot(name: string) {
  const file = name + ".png";
  fs.writeFileSync(join(cfg.out, file), await browser.driver.takeScreenshot(), {
    encoding: "base64",
    flag: "wx",
  });
  return file;
}
async function offline() {
  if (process.platform === "linux") {
    const interfaces = Object.keys(networkInterfaces());
    if (interfaces.length !== 1 || interfaces[0] !== "lo")
      throw new Blocked("新闻离线测试未隔离网络命名空间");
    return "linux-loopback-only";
  }
  // sandbox-exec must reject an outbound connection before the reserved
  // documentation network can be reached. A DNS failure or timeout proves nothing.
  const code = await new Promise<string>((resolve) => {
    const socket = createConnection({
      host: "192.0.2.1",
      port: 443,
      timeout: 1800,
    });
    const end = (s: string) => {
      socket.destroy();
      resolve(s);
    };
    socket.once("error", (e: NodeJS.ErrnoException) =>
      end(e.code ?? "unknown"),
    );
    socket.once("connect", () => end("connected"));
    socket.once("timeout", () => end("timeout"));
  });
  if (code !== "EPERM" && code !== "EACCES")
    throw new Blocked("无法证实 macOS 外联禁令 " + code);
  return "macos-" + code;
}
async function menuLabels(selector: string) {
  const result: string[] = [];
  for (const item of await browser.driver.findElements(By.css(selector))) {
    if (await item.isDisplayed()) result.push((await item.getText()).trim());
  }
  return result;
}
async function traceContext() {
  await browser.driver.executeScript(() => {
    (window as any).__newsContext = null;
    window.addEventListener(
      "contextmenu",
      (e) => {
        (window as any).__newsContext = {
          trusted: e.isTrusted,
          prevented: e.defaultPrevented,
          selection: getSelection()?.toString(),
        };
      },
      { once: true },
    );
  });
}

// Measure text in the *visible* article after a language change. Selection,
// right-click and the Copy button all use native WebDriver input.
async function copySelection(probe: string, a: any, name: string) {
  const d = browser.driver,
    clipboard = (await import("clipboardy")).default;
  const seed = randomUUID();
  await clipboard.write(seed);
  if ((await clipboard.read()) !== seed)
    throw new Blocked("无法初始化隔离剪贴板");
  const box = await d.executeScript<{
    el: WebElement;
    x: number;
    y: number;
    x2: number;
    y2: number;
    inside: number;
  } | null>((text: string) => {
    const el = [
      ...document.querySelectorAll<HTMLElement>("#content pre code"),
    ].find((n) => n.textContent?.includes(text));
    if (!el) return null;
    el.scrollIntoView({ block: "center", inline: "nearest" });
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = [...range.getClientRects()].filter(
      (x) => x.width > 2 && x.height > 2,
    );
    const first = lines[0],
      last = lines.at(-1);
    if (
      !first ||
      !last ||
      last.top <= first.top ||
      first.top < 0 ||
      last.bottom >= innerHeight
    )
      return null;
    const rect = el.getBoundingClientRect(),
      cx = Math.floor((rect.left + rect.right) / 2),
      cy = Math.floor((rect.top + rect.bottom) / 2);
    const y = Math.floor(first.top + first.height / 2),
      y2 = Math.floor(last.top + last.height / 2);
    const x = Math.ceil(first.left) + 1,
      x2 = Math.floor(last.right) - 1;
    for (const [px, py] of [
      [x, y],
      [x2, y2],
    ])
      if (!el.contains(document.elementFromPoint(px, py))) return null;
    return {
      el,
      x: x - cx,
      y: y - cy,
      x2: x2 - cx,
      y2: y2 - cy,
      inside: Math.round(first.left + first.width / 2) - cx,
    };
  }, probe);
  if (!box || !(await box.el.isDisplayed()))
    throw new Blocked("当前文章中找不到无遮挡的双行代码");
  const { el, x, y, x2, y2, inside } = box;
  await d
    .actions()
    .move({ origin: el, x, y })
    .press()
    .move({ origin: el, x: x2, y: y2, duration: 400 })
    .release()
    .perform();
  a.expected = probe;
  a.selected = await d.executeScript("return getSelection()?.toString()");
  if (typeof a.selected !== "string" || !a.selected.includes(probe))
    throw Error("未能原生选中当前语言完整的多行代码块");
  await traceContext();
  await d.actions().move({ origin: el, x: inside, y }).contextClick().perform();
  const ev = await d.executeScript<any>("return window.__newsContext");
  if (!ev?.trusted || !ev.prevented || ev.selection !== a.selected)
    throw Error("原生右键未命中当前语言正文选区");
  a.trusted = ev.trusted;
  a.screenshot = await shot(name + "-copy");
  const menus = await menuLabels("[role=menuitem]");
  assert.deepEqual(menus, ["Copy"], "新闻正文未显示唯一的复制入口");
  a.menu = menus[0];
  await (await visible("#copySelection")).click();
  await d
    .wait(async () => (await clipboard.read()) !== seed, 5000)
    .catch(() => assert.fail("复制操作后剪贴板未更新"));
  a.clipboard = await clipboard.read();
  checkClipboard(a);
}

async function pasteSelection(a: any, title: string) {
  const d = browser.driver,
    clipboard = (await import("clipboardy")).default;
  const tab = async () =>
    (await (await visible(".tab.active")).getText()).trim();
  const current = await tab();
  const ctrl = async (key: string) =>
    d.actions().keyDown(Key.CONTROL).sendKeys(key).keyUp(Key.CONTROL).perform();
  await ctrl("n");
  await d.wait(
    async () => /^Untitled-\d+$/.test((a.destination = await tab())),
    11000,
    "需要新建空白文本编辑器",
  );
  const target = ".editor-instance .monaco-editor.focused";
  await visible(target);
  a.blank = await d.executeScript<boolean>((s: string) => {
    const lines = [
      ...document.querySelectorAll<HTMLElement>(s + " .view-line"),
    ].filter((e) => e.offsetHeight > 0);
    return lines.length === 1 && !lines[0].innerText.trim();
  }, target);
  if (!a.blank) throw new Blocked("不能证实粘贴目标为空白编辑器");
  assert.equal(await clipboard.read(), a.clipboard, "粘贴前剪贴板内容发生变化");
  await ctrl("v");
  await d.wait(
    () =>
      d.executeScript<boolean>(
        (s: string) =>
          [...document.querySelectorAll<HTMLElement>(s + " .view-line")].some(
            (e) => e.offsetHeight > 0 && e.innerText.trim().length > 0,
          ),
        target,
      ),
    6000,
    "粘贴后编辑器仍为空",
  );
  a.pasteCapture = await shot(title + "-paste");
  // An unchanged copy buffer cannot prove a paste. Read the actual editor.
  const sentinel = "P3-empty-" + randomUUID();
  await clipboard.write(sentinel);
  assert.equal(await clipboard.read(), sentinel);
  await visible(target);
  await ctrl("a");
  await ctrl("c");
  await d.wait(
    async () => (await clipboard.read()) !== sentinel,
    4500,
    "未从当前空白编辑器重新拷出文本",
  );
  a.pasted = await clipboard.read();
  a.readback = "focused editor Ctrl+A Ctrl+C";
  verifyPasted(a);
  await ctrl(Key.TAB);
  await d.wait(
    async () => (await tab()) === current,
    11000,
    "未返回同一篇新闻",
  );
}

async function inspectToolbar(a: any) {
  const d = browser.driver;
  await traceContext();
  await d
    .actions()
    .contextClick(await visible(".lang-btn.active"))
    .perform();
  await d.sleep(350);
  a.event = await d.executeScript("return window.__newsContext");
  if (!a.event?.trusted) throw Error("未捕获语言栏原生右键");
  a.menu = await menuLabels("[role=menuitem]");
  a.shot = await shot("S016-toolbar");
  a.clipboard = await (await import("clipboardy")).default.read();
}
function readCommands(ord: number, start: number) {
  const calls = fs
    .readFileSync(cfg.calls, "utf8")
    .split(/\r?\n/)
    .slice(0, -1)
    .filter(Boolean)
    .map((row) => JSON.parse(row))
    .filter(
      (c) =>
        c.binary === cfg.binary &&
        c.exit === 0 &&
        c.outage === false &&
        c.started * 1000 >= start &&
        (process.platform === "linux"
          ? c.parent.endsWith("/code")
          : c.parent.includes("/Visual Studio Code.app/Contents/")),
    );
  const at = (args: string[]) =>
    calls.find((c) => JSON.stringify(c.args) === JSON.stringify(args))?.started;
  const list = at(["--porcelain", "news", "list"]),
    read = at(["news", "read", String(ord)]);
  return list && read && read >= list ? { list, read } : false;
}
async function readArticle(
  id: string,
  round: NewsRound,
  current: any,
  all: NewsRound[],
  home: string,
) {
  const d = browser.driver,
    start = Date.now();
  current.started = start;
  current.session = sha((await d.getSession()).getId());
  current.network = id === "S016" ? "online" : await offline();
  if (
    newsRoot(id, process.platform, home, process.env.XDG_CACHE_HOME) !==
    join(home, round.cache)
  )
    throw new Blocked("实际缓存与本轮取证目录不一致");
  for (const f of round.files) checkFile(home, f);
  const log = fs.readFileSync(join(cfg.out, round.listFile), "utf8");
  if (sha(log) !== round.listHash)
    throw new Blocked("新闻命令行初始记录不一致");
  const access =
    id === "S020" ? await watchNewsAccess(cfg, all, current) : undefined;
  let failed = false;
  try {
    await openNews();
    await frame(async () => {
      await visible("#cardsContainer");
      const sel = '.card[data-no="' + round.ord + '"]';
      const card = await visible(sel);
      current.card = (
        await (await card.findElement(By.css(".card-id"))).getText()
      )
        .split("•")
        .at(-1)
        ?.trim();
      assert.equal(current.card, round.id);
      await card.click();
    });
    await d.sleep(1300);
    current.loaded = [];
    current.body = [];
    for (const f of round.files) {
      const title = id + "-" + round.ord + "-" + f.locale;
      await frame(async () => {
        await access?.beforeLocale(f.locale);
        const btn = await visible('.lang-btn[data-locale="' + f.locale + '"]');
        if (!(await btn.getAttribute("class"))?.split(" ").includes("active"))
          await btn.click();
        await visible('.lang-btn.active[data-locale="' + f.locale + '"]');
        const text = await (await visible("#content")).getText();
        const sample: any = {
          locale: f.locale,
          renderedSha: sha(text),
          renderedLength: text.length,
          markerPresent: text.includes(f.marker),
          shot: await shot(title),
          at: Date.now(),
        };
        current.body.push(sample);
        verifyMarkedContent(text, {
          ...f,
          forbidden: all
            .flatMap((r) => r.files.map((m) => m.marker))
            .filter((v) => v !== f.marker),
        });
        current.loaded.push(f.locale);
        if (id === "S016") {
          await copySelection(f.probe, (sample.copy = {}), title);
          if (f === round.files.at(-1))
            await inspectToolbar((current.toolbar = {}));
        }
      });
      if (id === "S016") {
        if (f === round.files.at(-1))
          current.toolbar.outside = await menuLabels(
            ".context-view .action-menu-item .action-label,.context-view .monaco-menu .action-label",
          );
        await pasteSelection(current.body.at(-1).copy, title);
      }
    }
    if (id === "S016") {
      assert.notEqual(
        current.body[0].copy.destination,
        current.body[1].copy.destination,
      );
      const a = current.toolbar;
      assert.equal(a.event.prevented, true);
      assert.deepEqual(a.menu, []);
      assert.ok(!a.outside.includes("Copy"));
      assert.notEqual(
        current.body[0].copy.clipboard,
        current.body[1].copy.clipboard,
      );
      assert.equal(a.clipboard, current.body[1].copy.clipboard);
    }
    current.calls = await d
      .wait(() => readCommands(round.ord, start), 20000)
      .catch(() => {
        throw new Blocked("缺少同一浏览器会话的真实 Ruyi 新闻查询与阅读调用");
      });
    current.command = !!current.calls;
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    try {
      await access?.finish();
    } catch (e) {
      if (!failed) throw e;
      current.accessError = String(e).slice(0, 220);
    }
  }
  for (const f of round.files) checkFile(home, f);
  current.completed = Date.now();
}

export async function newsUI(id: string, a: any) {
  if (
    !["S016", "S019", "S020"].includes(id) ||
    cfg.backend !== "real" ||
    cfg.ruyiVersion !== "0.55.0" ||
    cfg.version !== "0.1.9-beta.1"
  )
    throw new Blocked("新闻专项仅限真实原版 VSIX 和 Ruyi 0.55.0");
  const dir = dirname(cfg.workspace),
    home = join(dir, "home");
  const setup = cfg.newsSetup;
  if (
    !setup?.emptyAtStartup ||
    !Array.isArray(setup.rounds) ||
    setup.rounds.length !== (id === "S020" ? 2 : 1) ||
    process.env.HOME !== home ||
    cfg.profile !== join(dir, "settings")
  )
    throw new Blocked("缺少新闻专项启动前的缓存证明");
  const rounds: NewsRound[] = setup.rounds;
  a.observation =
    "真实 CLI 缓存副本附加独立标记" + (id === "S016" ? "与受控双行代码块" : "");
  a.emptyAtStartup = setup.emptyAtStartup;
  a.rounds = [];
  for (const [i, r] of rounds.entries()) {
    const current: any = { ...r, isolated: i === 0 && setup.emptyAtStartup };
    a.rounds.push(current);
    if (i === 1) {
      const marker = join(cfg.profile, "User", "p3-first-profile-witness");
      if (
        fs.realpathSync(dirname(marker)) !== dirname(marker) ||
        !fs.existsSync(panelCache(cfg.profile))
      )
        throw new Blocked("首轮扩展存储未在隔离目录生成");
      fs.writeFileSync(marker, randomUUID(), { flag: "wx" });
      await browser.quit();
      a.quit = Date.now();
      process.env.XDG_CACHE_HOME = join(home, "news-B");
      // ExTester start intentionally creates a clean user data directory.
      await browser.start(cfg.code, [cfg.workspace]);
      await browser.waitForWorkbench(45000);
      await browser.driver.manage().setTimeouts({ implicit: 0 });
      if (fs.existsSync(marker) || fs.existsSync(panelCache(cfg.profile)))
        throw new Blocked("第二个宿主仍保留首轮扩展存储");
      current.isolated = true;
      await openPackages();
    }
    await readArticle(id, r, current, rounds, home);
  }
  checkRounds(id, a.rounds);
}
