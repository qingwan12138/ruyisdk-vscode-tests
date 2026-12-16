import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { Builder, error } from "selenium-webdriver";
import { Options, ServiceBuilder } from "selenium-webdriver/chrome";
import { Blocked } from "./results";

type Snapshot = { url: string; title: string; article: string; ready: string };
export function guideStable(
  previous: Snapshot | undefined,
  current: Snapshot,
  expected: string,
) {
  return (
    current.ready === "complete" &&
    (current.url === expected || current.url === expected + "/") &&
    current.title.includes("Installation | RuyiSDK") &&
    current.article.includes("Installation") &&
    previous?.ready === "complete" &&
    previous.url === current.url &&
    previous.title === current.title &&
    previous.article === current.article
  );
}
export async function checkGuide(actual: any, out: string) {
  const which = (name: string) =>
    execFileSync("which", [name], { encoding: "utf8" }).trim();
  const options = new Options();
  options.setChromeBinaryPath(which("google-chrome"));
  options.addArguments("--headless=new", "--disable-dev-shm-usage");
  const chrome = await new Builder()
    .forBrowser("chrome")
    .setChromeService(new ServiceBuilder(which("chromedriver")))
    .setChromeOptions(options)
    .build();
  try {
    await chrome.manage().setTimeouts({ pageLoad: 30000 });
    actual.guideSamples = [];
    await chrome.get(actual.url);
    let previous: Snapshot | undefined;
    await chrome.wait(
      async () => {
        const current = await chrome.executeScript<Snapshot>(() => ({
          url: location.href,
          title: document.title,
          ready: document.readyState,
          article:
            document
              .querySelector("article")
              ?.innerText.trim()
              .slice(0, 1200) ?? "",
        }));
        actual.guideSamples.push({
          url: current.url,
          title: current.title,
          ready: current.ready,
          length: current.article.length,
        });
        actual.title = current.title;
        actual.article = current.article;
        actual.finalUrl = current.url;
        const stable = guideStable(previous, current, actual.url);
        previous = current;
        return stable;
      },
      30000,
      "等待官方指南标题和正文稳定",
      500,
    );
    assert.ok(
      actual.finalUrl === actual.url || actual.finalUrl === actual.url + "/",
    );
    assert.ok(actual.title.includes("Installation | RuyiSDK"));
    assert.match(actual.article, /Installation/);
  } catch (e) {
    if (e instanceof error.TimeoutError) {
      if (actual.title?.includes("Installation | RuyiSDK"))
        assert.match(actual.article, /Installation/);
      throw new Blocked(
        "官方指南未稳定或内容不符，查看 guideSamples 和 guide.png",
      );
    }
    throw e;
  } finally {
    try {
      writeFileSync(
        join(out, "guide.png"),
        await chrome.takeScreenshot(),
        "base64",
      );
    } finally {
      await chrome.quit();
    }
  }
}
