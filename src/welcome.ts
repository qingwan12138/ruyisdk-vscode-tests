import { browser, cfg, visible } from "./pages";
import { Workbench, InputBox } from "vscode-extension-tester";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

export async function welcome(a: any) {
  const driver = browser.driver;
  await driver.sleep(3000);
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
  await driver.sleep(6000); // Wait for startup activation and category registration, then return from the auto-opened Home Webview.
  const tab = await driver.executeScript<
    import("selenium-webdriver").WebElement | null
  >(
    () =>
      Array.from(document.querySelectorAll<HTMLElement>(".tab")).find((el) =>
        /^(Welcome|Walkthrough:)/.test(el.innerText),
      ) ?? null,
  );
  a.startupTab = tab ? await tab.getText() : "";
  if (tab) await tab.click();
  else await new Workbench().executeCommand("Help: Welcome");
  await visible(".gettingStartedContainer");
  await driver.sleep(2000);
  if (
    await driver.executeScript(
      () => !!document.querySelector(".gettingStarted.showDetails"),
    )
  ) {
    await (await visible(".prev-button.button-link")).click();
    await driver.sleep(800);
  }
  await visible(".gettingStarted.showCategories");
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
  await driver.sleep(950);
  a.hasMore = await driver.executeScript(
    () =>
      !!document.querySelector<HTMLElement>(".see-all-walkthroughs")
        ?.offsetWidth,
  );
  if (a.hasMore) await (await visible(".see-all-walkthroughs")).click();
  else await new Workbench().executeCommand("Welcome: Open Walkthrough...");
  const box = await InputBox.create(9000);
  await box.setText("RuyiSDK");
  await driver.sleep(900);
  a.more = await (await visible(".quick-input-widget")).getText();
  writeFileSync(
    join(cfg.out, "more.png"),
    await driver.takeScreenshot(),
    "base64",
  );
  assert.match(a.more, /Get started with RuyiSDK/i);
  await box.confirm();
  await driver.sleep(2000);
  a.active = await (await visible(".tab.active")).getText();
  a.guide = await (await visible(".gettingStarted.showDetails")).getText();
  assert.match(
    await (await visible(".showDetails h2[x-category-title-for]")).getText(),
    /Get started with RuyiSDK/i,
  );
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
