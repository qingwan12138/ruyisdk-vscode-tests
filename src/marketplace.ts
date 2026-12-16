import { ActivityBar, ExtensionsViewSection } from "vscode-extension-tester";
import { browser, cfg } from "./pages";
import { Blocked } from "./results";
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync } from "node:fs";

// Only inspect the live Marketplace, without installing a search result.
export async function marketplace(a: any) {
  const bar = await new ActivityBar().getViewControl("Extensions");
  const content = (await bar!.openView()).getContent();
  a.results = [];
  for (const q of [
    "riscv",
    "risc-v",
    "toolchain",
    "package manager",
    "virtual environment",
  ]) {
    const section = await content.getSection(() => true, ExtensionsViewSection);
    await section.findItem(q);
    const market = await content.getSection(
      "Marketplace",
      ExtensionsViewSection,
    );
    const result: any = { q, seen: [], found: false };
    a.results.push(result);
    for (let i = 0; i < 38; i++) {
      const page = await browser.driver.executeScript<{
        ids: string[];
        total: number;
      }>(function (root: HTMLElement) {
        const rows = Array.from(
          root.querySelectorAll<HTMLElement>("[data-extension-id]"),
        );
        const last = rows.at(-1);
        const ids = rows.map((r) => r.dataset.extensionId!.toLowerCase());
        const total = Number(
          last?.closest("[aria-setsize]")?.getAttribute("aria-setsize"),
        );
        return { ids, total };
      }, market);
      result.seen = [...new Set([...result.seen, ...page.ids])];
      result.total = page.total;
      if (page.ids.includes(cfg.id)) {
        result.found = true;
        break;
      }
      if (
        !page.ids.length ||
        (result.total > 0 && result.seen.length >= result.total)
      )
        break;
      // selenium-webdriver ships wheel input ahead of its DefinitelyTyped declarations.
      const actions = browser.driver.actions();
      const wheel = actions as typeof actions & {
        scroll(
          x: number,
          y: number,
          dx: number,
          dy: number,
          origin: typeof market,
          duration: number,
        ): typeof actions;
      };
      await wheel.scroll(0, 0, 0, 620, market, 80).perform();
      await browser.driver.sleep(250);
    }
    writeFileSync(
      join(cfg.out, "market-" + q.replaceAll(" ", "-") + ".png"),
      await browser.driver.takeScreenshot(),
      "base64",
    );
  }
  const unresolved = a.results.filter(
    (r: any) => !r.found && (!r.total || r.seen.length < r.total),
  );
  if (unresolved.length)
    throw new Blocked(
      "未遍历完整搜索结果 " + unresolved.map((r: any) => r.q).join(", "),
    );
  assert.ok(a.results.every((r: any) => r.found));
}
