import { browser, cfg } from "./pages";
import assert from "node:assert/strict";

// Observe the displayed walkthrough only. Never click again to satisfy a failed navigation.
export async function walkthrough(a: any, key: string) {
  const history: string[] = [];
  (a.transitions ??= []).push(history);
  let previous = "";
  const deadline = Date.now() + 18000;
  do {
    const state = await browser.driver.executeScript<{
      titles: string[][];
      steps: string[];
      tab: string;
      body: string;
    }>(() => {
      const shown = (e: HTMLElement) =>
        e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        e.offsetWidth > 0 &&
        e.offsetHeight > 0;
      const panel = Array.from(
        document.querySelectorAll<HTMLElement>(".gettingStarted.showDetails"),
      ).find(shown);
      return {
        titles: Array.from(
          panel?.querySelectorAll<HTMLElement>("h2[x-category-title-for]") ??
            [],
        )
          .filter(shown)
          .map((e) => [
            e.getAttribute("x-category-title-for") || "",
            e.innerText.trim(),
          ]),
        steps: Array.from(
          panel?.querySelectorAll<HTMLElement>("h3[x-step-title-for]") ?? [],
        )
          .filter(shown)
          .map((e) => e.innerText.trim()),
        tab:
          document.querySelector<HTMLElement>(".tab.active")?.innerText ?? "",
        body: panel?.innerText ?? "",
      };
    });
    a[key] = state;
    const fingerprint = JSON.stringify([state.tab, state.titles, state.steps]);
    if (history.at(-1) !== fingerprint) history.push(fingerprint);
    if (
      state.titles.some(
        ([id, title]) =>
          id.toLowerCase() === cfg.id + "#ruyi.welcome" &&
          /Get started with RuyiSDK/i.test(title),
      ) &&
      state.steps.includes("Install Ruyi") &&
      previous === fingerprint
    )
      return state;
    previous = fingerprint;
    await browser.driver.sleep(500);
  } while (Date.now() < deadline);
  assert.fail(
    key +
      " 未稳定显示 RuyiSDK 引导与 Install Ruyi 步骤 " +
      JSON.stringify(history),
  );
}
