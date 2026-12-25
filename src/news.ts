import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join, dirname, relative, isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { EditorView, Key, By, InputBox } from "vscode-extension-tester";
import { browser, cfg, frame, visible } from "./pages";
import { Blocked } from "./results";
export function query(...args: string[]) {
  return execFileSync(cfg.binary, ["--porcelain", ...args], {
    encoding: "utf8",
    maxBuffer: 16777216,
    timeout: 20000,
  })
    .split(/\r?\n/)
    .filter(Boolean)
    .map((s) => JSON.parse(s));
}
type Card = {
  no: number;
  title: string;
  id: string;
  date: string;
  unread: boolean;
};
async function cards() {
  await visible("#cardsContainer");
  return browser.driver.executeScript<Card[]>(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".card"), (c) => ({
      no: Number(c.dataset.no),
      title: c.querySelector<HTMLElement>(".card-title")!.innerText,
      id: c
        .querySelector<HTMLElement>(".card-id")!
        .innerText.split("•")
        .at(-1)!
        .trim(),
      date: c.querySelector<HTMLElement>(".card-date")?.innerText ?? "",
      unread: c.classList.contains("unread"),
    })),
  );
}
async function open() {
  const item = await browser.driver.findElement(
    By.xpath(
      "//*[contains(@class,'statusbar-item')]//*[contains(.,'Read RuyiNews')]",
    ),
  );
  await item.click();
}
const click = async (s: string) => (await visible(s)).click();
const numbers = (rows: Card[]) => rows.map((r) => r.no).sort((a, b) => a - b);
async function rendered() {
  // Changing webview.html replaces the inner document.
  await browser.driver.sleep(1000);
  return frame(cards);
}
export async function news(id: string, a: any) {
  const cli = () => query("news", "list").filter((r) => r.ty === "newsitem-v1");
  let rows = cli();
  if (id === "NEWS-07" && rows.length > 1 && rows.every((r) => !r.is_read)) {
    execFileSync(cfg.binary, ["news", "read", String(rows[0].ord)], {
      timeout: 20000,
    });
    rows = cli();
  }
  if (!rows.length) throw new Blocked("CLI 没有新闻");
  await open();
  const initial = await rendered();
  a.cards = initial;
  assert.deepEqual(
    numbers(initial),
    rows.map((r) => r.ord).sort((x, y) => x - y),
  );
  for (const r of rows)
    assert.equal(initial.find((c) => c.no === r.ord)?.id, r.id);
  if (id === "NEWS-01") {
    const item = rows.find((r) => !r.is_read);
    if (!item) throw new Blocked("没有未读文章");
    a.ord = item.ord;
    assert.equal(initial.find((c) => c.no === a.ord)?.unread, true);
    execFileSync(cfg.binary, ["news", "read", String(a.ord)], {
      timeout: 20000,
    });
    assert.equal(cli().find((r) => r.ord === a.ord).is_read, true);
    await open();
    a.after = (await rendered()).find((c) => c.no === a.ord);
    assert.equal(a.after.unread, false);
    execFileSync(cfg.binary, ["self", "clean", "--news-read-status"], {
      timeout: 20000,
    });
    const reset = cli();
    assert.equal(reset.length, rows.length);
    assert.ok(reset.every((r) => !r.is_read));
    await open();
    a.afterClean = await rendered();
    assert.deepEqual(numbers(a.afterClean), numbers(initial));
    assert.ok(a.afterClean.every((c: Card) => c.unread));
    return;
  }
  if (id === "NEWS-03") {
    a.search = [];
    const first = initial[0];
    for (const q of [
      first.title.slice(0, 8).toUpperCase(),
      first.date,
      first.id,
      "zz-not-in-news-4451",
    ]) {
      if (!q) throw new Blocked("没有可用日期或标题");
      await frame(() => click("#searchBtn"));
      const box = await InputBox.create(8000);
      await box.setText(q);
      await box.confirm();
      const actual = numbers(await rendered());
      const expected = numbers(
        initial.filter((c) =>
          [c.title, c.date, c.id].some((t) =>
            t.toLowerCase().includes(q.toLowerCase()),
          ),
        ),
      );
      a.search.push({ q, actual, expected });
      assert.deepEqual(actual, expected);
      await frame(() => click("#clearSearchBtn"));
      assert.deepEqual(numbers(await rendered()), numbers(initial));
    }
    return;
  }
  if (id === "NEWS-07") {
    a.expected = rows
      .filter((r) => !r.is_read)
      .map((r) => r.ord)
      .sort((x, y) => x - y);
    if (!a.expected.length || a.expected.length === initial.length)
      throw new Blocked("需要同时包含已读与未读");
    await frame(() => click("#toggleFilter"));
    try {
      const filtered = await rendered();
      a.filtered = numbers(filtered);
      assert.deepEqual(a.filtered, a.expected);
      assert.ok(filtered.every((c) => c.unread));
    } finally {
      await frame(() => click("#toggleFilter"));
    }
    assert.deepEqual(numbers(await rendered()), numbers(initial));
    return;
  }
  const target = rows.find(
    (r) =>
      !r.is_read &&
      ["en_US", "zh_CN"].every((l) => r.langs.some((v: any) => v.lang === l)),
  );
  if (!target) throw new Blocked("缺少未读双语文章");
  a.ord = target.ord;
  // Mark only the temporary index copy. A network fallback cannot know this nonce.
  if (id === "NEWS-06" || (process.platform === "darwin" && id === "NEWS-02")) {
    const home = join(dirname(cfg.workspace), "home");
    const base =
      process.platform === "darwin"
        ? join(home, "Library", "Caches")
        : join(home, "isolated-news-cache");
    const folder = join(base, "ruyi", "repos", "ruyisdk", "news");
    if (!fs.existsSync(folder))
      throw new Blocked("隔离缓存缺少新闻目录 " + folder);
    assert.match(target.id, /^[a-zA-Z0-9_.-]+$/);
    a.cacheProbe = { path: relative(home, folder), markers: {} };
    for (const locale of ["zh_CN", "en_US"]) {
      const file = join(folder, target.id + "." + locale + ".md");
      if (!fs.existsSync(file)) throw new Blocked("缺少缓存原文 " + locale);
      const rel = relative(fs.realpathSync(home), fs.realpathSync(file));
      assert.ok(
        !rel.startsWith("..") &&
          !isAbsolute(rel) &&
          fs.statSync(file).nlink === 1,
      );
      const marker = randomUUID().replaceAll("-", "");
      a.cacheProbe.markers[locale] = marker;
      fs.appendFileSync(file, "\n\n" + marker + "\n");
    }
  }
  await frame(async () => {
    const sel = '.card[data-no="' + target.ord + '"]';
    // Observe the synchronous post-click state before VS Code changes editors.
    a.loading = await browser.driver.executeAsyncScript(function (
      selector: string,
      done: (s: unknown) => void,
    ) {
      const card = document.querySelector<HTMLElement>(selector)!;
      card.addEventListener(
        "click",
        () =>
          done({
            busy: card.classList.contains("loading"),
            animation: getComputedStyle(card, "::after").animationName,
            locked: Array.from(
              document.querySelectorAll<HTMLElement>(".card"),
            ).every((el) => getComputedStyle(el).pointerEvents === "none"),
          }),
        { once: true },
      );
      card.click();
    }, sel);
  });
  await browser.driver.sleep(1500);
  await frame(async () => {
    for (const locale of ["zh_CN", "en_US"]) {
      await click('.lang-btn[data-locale="' + locale + '"]');
      await visible('.lang-btn.active[data-locale="' + locale + '"]');
      a[locale] = await (await visible("#content")).getText();
      const marker = a.cacheProbe?.markers[locale];
      if (marker)
        assert.ok(
          a[locale].includes(marker),
          "#294 未读到隔离缓存中的 " + locale + " 原文",
        );
      assert.ok(a[locale].replace(marker ?? "", "").trim().length > 20);
    }
    assert.notEqual(
      a.zh_CN.replace(a.cacheProbe?.markers.zh_CN ?? "", "").trim(),
      a.en_US.replace(a.cacheProbe?.markers.en_US ?? "", "").trim(),
    );
    assert.match(a.zh_CN, /[\u4e00-\u9fff]/);
  });
  a.read = cli().find((r) => r.ord === target.ord)?.is_read;
  assert.equal(a.read, true);
  for (let i = 0; i < 2; i++) {
    if (process.platform === "darwin") {
      const editors = new EditorView();
      const tab = await editors.getActiveTab();
      assert.ok(tab, "没有活动新闻标签页");
      const title = await tab.getTitle();
      (a.closedTabs ??= []).push(title);
      await editors.closeEditor(title);
    } else {
      await browser.driver
        .actions()
        .keyDown(Key.CONTROL)
        .sendKeys("w")
        .keyUp(Key.CONTROL)
        .perform();
    }
    if (i === 0) await frame(cards);
  }
  await open();
  a.reopened = (await rendered()).find((c) => c.no === target.ord);
  assert.equal(a.reopened.unread, false);
  assert.deepEqual(a.loading, {
    busy: true,
    locked: true,
    animation: "ruyi-spin",
  });
}
