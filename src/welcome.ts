import { browser, cfg, visible } from "./pages";
import { walkthrough } from "./walkthrough";
import { InputBox } from "vscode-extension-tester";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

export async function welcome(a: any) {
  const driver = browser.driver;

  const snapshot = () =>
    driver.executeScript<string>(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(".gettingStartedContainer"),
      )
        .filter((el) => el.checkVisibility() && el.offsetWidth)
        .map((el) => el.innerText)
        .join("\n"),
    );
  a.initial = await snapshot();
  a.startupTabs = [];
  const deadline = Date.now() + 20000;
  do {
    const tabs = await driver.executeScript<string[]>(() =>
      Array.from(document.querySelectorAll<HTMLElement>(".tab"), (el) =>
        el.innerText.trim(),
      ),
    );
    if (JSON.stringify(tabs) !== JSON.stringify(a.startupTabs.at(-1)))
      a.startupTabs.push(tabs);
    a.startupTab = tabs.find((t) => /^(Welcome|Walkthrough:)/.test(t));
    if (a.startupTab && tabs.includes("RuyiSDK")) break;
    await driver.sleep(250);
  } while (Date.now() < deadline);
  writeFileSync(
    join(cfg.out, "startup.png"),
    await driver.takeScreenshot(),
    "base64",
  );
  assert.ok(a.startupTab, "首次启动没有 Welcome 标签页");
  const tab = await driver.executeScript<
    import("selenium-webdriver").WebElement
  >(
    (title: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(".tab")).find(
        (el) => el.innerText.trim() === title,
      ),
    a.startupTab,
  );
  await tab.click();
  await visible(".gettingStartedContainer");
  await visible(".gettingStarted.showDetails,.gettingStarted.showCategories");
  if (
    await driver.executeScript(
      () => !!document.querySelector(".gettingStarted.showDetails"),
    )
  ) {
    await (await visible(".prev-button.button-link")).click();
    await driver.sleep(800);
  }
  await visible(".gettingStarted.showCategories");
  await visible("button.getting-started-category[x-dispatch*='ruyi.welcome']");
  a.welcome = await snapshot();
  a.cards = await driver.executeScript(() =>
    Array.from(
      document.querySelectorAll('[x-dispatch^="selectCategory:"]'),
      (el) => el.getAttribute("x-dispatch"),
    ),
  );
  writeFileSync(
    join(cfg.out, "welcome.png"),
    await driver.takeScreenshot(),
    "base64",
  );
  // Dismiss an existing card to expose VS Code's More link in a clean profile with fewer than six entries.
  const category = await visible(
    "button.getting-started-category[x-dispatch*='ruyi.welcome']",
  );
  await driver.actions().move({ origin: category }).perform();
  await (
    await visible(".hide-category-button[x-dispatch*='ruyi.welcome']")
  ).click();
  const more = await visible(".see-all-walkthroughs");
  a.hasMore = await more.isDisplayed();
  await more.click();
  const box = await InputBox.create(9000);
  await box.setText("RuyiSDK");
  await driver.wait(
    async () =>
      /Get started with RuyiSDK/i.test(
        await (await visible(".quick-input-widget")).getText(),
      ),
    9000,
  );
  a.more = await (await visible(".quick-input-widget")).getText();
  writeFileSync(
    join(cfg.out, "more.png"),
    await driver.takeScreenshot(),
    "base64",
  );
  assert.match(a.more, /Get started with RuyiSDK/i);
  await box.confirm();
  const state = await walkthrough(a, "selected");
  a.active = state.tab;
  a.guide = state.body;
  assert.match(a.guide, /Get started with RuyiSDK/i);
  assert.match(a.guide, /Install Ruyi/i);
  assert.match(a.welcome, /Get started with RuyiSDK/i);
  assert.ok(a.hasMore, "Welcome 没有 More 按钮");
  assert.ok(a.startupTab, "首次启动没有 Welcome 标签页");
  assert.ok(
    a.cards.some(
      (s: string) =>
        s.toLowerCase() === "selectcategory:" + cfg.id + "#ruyi.welcome",
    ),
  );
}
