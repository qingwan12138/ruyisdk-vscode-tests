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
    // Monaco recycles DOM rows. Count loaded positions, including duplicate IDs, never placeholders.
    const positions = new Map<number, string>();
    const deadline = Date.now() + (q === "package manager" ? 210000 : 25000);
    let stall = 0;
    while (Date.now() < deadline) {
      const page = await browser.driver.executeScript<{
        items: [number, string][];
        total: number;
      }>(function (root: HTMLElement) {
        const items: [number, string][] = [];
        let total = 0;
        for (const row of root.querySelectorAll<HTMLElement>(
          ".monaco-list-row",
        )) {
          const id = (
            row.dataset.extensionId ||
            row.querySelector<HTMLElement>("[data-extension-id]")?.dataset
              .extensionId
          )?.toLowerCase();
          const pos = Number(row.dataset.index) + 1;
          if (id && pos > 0) items.push([pos, id]);
          total = Math.max(
            total,
            Number(row.getAttribute("aria-setsize") || 0),
          );
        }
        return { items, total };
      }, market);
      result.total = page.total || result.total;
      const size = positions.size;
      for (const [pos, id] of page.items) positions.set(pos, id);
      const hit = page.items.find(([, id]) => id === cfg.id);
      if (hit) {
        result.found = true;
        result.rank = hit[0];
        break;
      }
      if (result.total && positions.size >= result.total) break;
      if (positions.size === size) stall++;
      else stall = 0;
      if (stall > 55) break;
      if (page.items.length >= 9 || stall > 12) {
        await browser.driver.executeScript(function (root: HTMLElement) {
          const row = root.querySelector(".monaco-list-row");
          row?.dispatchEvent(
            new WheelEvent("wheel", {
              deltaY: 540,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, market);
      }
      await browser.driver.sleep(145);
    }
    result.seen = [...new Set(positions.values())];
    result.loaded = positions.size;
    result.last = Math.max(0, ...positions.keys());
    writeFileSync(
      join(cfg.out, "market-" + q.replaceAll(" ", "-") + ".png"),
      await browser.driver.takeScreenshot(),
      "base64",
    );
  }
  const unresolved = a.results.filter(
    (r: any) => !r.found && (!r.total || r.loaded < r.total),
  );
  if (unresolved.length)
    throw new Blocked(
      "未遍历完整搜索结果 " + unresolved.map((r: any) => r.q).join(", "),
    );
  assert.ok(a.results.every((r: any) => r.found));
}
