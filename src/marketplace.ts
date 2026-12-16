import { searchStatus } from "./searchStatus";
import {
  Key,
  ActivityBar,
  ExtensionsViewSection,
} from "vscode-extension-tester";
import { browser, cfg, visible } from "./pages";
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
    const attempts = [];
    const deadline = Date.now() + (q === "package manager" ? 210000 : 25000);
    for (let attempt = 1; attempt <= 3; attempt++) {
      const section = await content.getSection(
        () => true,
        ExtensionsViewSection,
      );
      // Page Down moves keyboard focus to the result list. Restore the Monaco search editor before ExTester clears it.
      if (a.results.length || attempt > 1)
        await (
          await visible(".part.sidebar .monaco-editor .view-lines")
        ).click();
      await section.findItem(q);
      const market = await content.getSection(
        "Marketplace",
        ExtensionsViewSection,
      );
      const result: any = { q, seen: [], found: false };
      attempts.push(result);
      // Monaco recycles DOM rows. Count loaded positions, including duplicate IDs, never placeholders.
      const positions = new Map<number, string>();
      let stall = 0,
        up = false;
      while (Date.now() < deadline) {
        const page = await browser.driver.executeScript<{
          items: [number, string][];
          rendered: number;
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
          return {
            items,
            total,
            rendered: root.querySelectorAll(".monaco-list-row").length,
          };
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
        if (result.total && positions.has(result.total) && !up) {
          up = true;
          stall = 0;
        }
        if (up && page.items.some(([pos]) => pos === 1) && stall > 8) break;
        if (!up && stall > 55) break;
        if (
          (page.items.length > 0 && page.items.length === page.rendered) ||
          stall > 20
        ) {
          await browser.driver.executeScript(function (root: HTMLElement) {
            root.querySelector<HTMLElement>(".monaco-list")?.focus();
          }, market);
          await browser.driver
            .actions()
            .sendKeys(up ? Key.PAGE_UP : Key.PAGE_DOWN)
            .perform();
        }
        await browser.driver.sleep(145);
      }
      result.missing = Array.from(
        { length: result.total || 0 },
        (_, i) => i + 1,
      ).filter((p) => !positions.has(p) && !result.found);
      result.status = searchStatus(positions, result.total, cfg.id);
      result.seen = [...new Set(positions.values())];
      result.loaded = positions.size;
      result.duplicates = result.loaded - result.seen.length;
      result.positions = Object.fromEntries(positions);
      result.last = Math.max(0, ...positions.keys());
      const retry =
        result.status === "incomplete" && attempt < 3 && Date.now() < deadline;
      result.screenshot =
        "market-" +
        q.replaceAll(" ", "-") +
        (retry ? "-" + attempt : "") +
        ".png";
      writeFileSync(
        join(cfg.out, result.screenshot),
        await browser.driver.takeScreenshot(),
        "base64",
      );
      console.log(
        "SDK-01",
        q,
        attempt,
        result.status,
        result.rank,
        result.loaded,
        result.total,
        result.duplicates,
      );
      // Never combine partial lists or retry a complete negative search.
      if (!retry) {
        a.results.push({
          ...result,
          order: result.positions,
          previousAttempts: attempts.slice(0, -1),
        });
        break;
      }
    }
  }
  const absent = a.results.filter((r: any) => r.status === "absent");
  assert.equal(
    absent.length,
    0,
    "完整搜索结果未命中 " + absent.map((r: any) => r.q).join(", "),
  );
  const unresolved = a.results.filter((r: any) => r.status === "incomplete");
  if (unresolved.length)
    throw new Blocked(
      "未遍历完整搜索结果 " + unresolved.map((r: any) => r.q).join(", "),
    );
  assert.equal(a.results.length, 5);
  assert.ok(a.results.every((r: any) => r.found));
}
