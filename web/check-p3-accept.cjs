const assert = require("node:assert/strict");
const fs = require("node:fs");
const { resolve, join, relative, isAbsolute } = require("node:path");
const { pathToFileURL, fileURLToPath } = require("node:url");
const { chromium } = require("playwright-core");
const folder = resolve(process.argv[2] || "reports/p3-final");
const data = JSON.parse(fs.readFileSync(join(folder, "report.json"), "utf8"));
(async () => {
  const browser = await chromium.launch(
    process.env.CHROME_BIN
      ? { executablePath: process.env.CHROME_BIN }
      : { channel: process.platform === "win32" ? "msedge" : "chrome" },
  );
  try {
    for (const width of [1340, 820, 390, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (e) => {
        if (e.type() === "error") errors.push(e.text());
      });
      page.on("request", (r) => {
        if (!r.url().startsWith("file:"))
          errors.push("unrequested network access");
      });
      await page.goto(pathToFileURL(join(folder, "index.html")).href);
      const count = () => page.locator("#list details").count();
      const fit = async () =>
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
          "页面出现水平滚动 " + width,
        );
      const checkLinks = async () => {
        const hrefs = await page
          .locator("a")
          .evaluateAll((list) => list.map((x) => x.href));
        for (const target of hrefs) {
          if (target.startsWith("file:")) {
            const local = fileURLToPath(target),
              path = relative(resolve("."), local);
            assert.ok(
              !isAbsolute(path) &&
                !path.startsWith("..") &&
                fs.existsSync(local),
              path,
            );
          } else assert.equal(new URL(target).origin, "https://github.com");
        }
      };
      assert.equal(await count(), data.scenarios.length);
      await fit();
      if (process.env.P3_SCREEN_DIR)
        await page.screenshot({
          path: join(process.env.P3_SCREEN_DIR, "overview-" + width + ".png"),
        });
      await page.locator("#filter").fill("S042");
      assert.equal(await count(), 1);
      await page.locator("summary").first().focus();
      await page.keyboard.press("Enter");
      await page.locator("details[open] .panel").waitFor();
      assert.match(await page.locator("details[open]").innerText(), /editor/);
      await fit();
      await page.locator("#reset").click();
      await page.locator("#status").selectOption("gap");
      assert.equal(await count(), data.counts.gap);
      await page.locator("#risk").selectOption("high");
      assert.equal(
        await count(),
        data.scenarios.filter((s) => s.risk === "high" && s.status === "gap")
          .length,
      );
      await page.locator("#reset").click();
      await page.locator("#kind").selectOption("tool");
      assert.equal(await count(), 2);
      await page.locator("#filter").fill("S005");
      assert.equal(await count(), 1);
      await page.locator("summary").first().click();
      await page.locator("details[open] .panel").waitFor();
      assert.equal(
        await page.locator("details[open] tbody tr").count(),
        4 * data.batches.filter((t) => t.group === "core").length,
      );
      await checkLinks();
      await fit();
      await page.locator("#reset").click();
      if (data.wizards.length) {
        await page.locator("#kind").selectOption("ui-fixture");
        assert.equal(await count(), 10 + (data.index.length ? 1 : 0));
        await page.locator("#filter").fill("S070");
        assert.equal(await count(), 1);
        await page.locator("summary").first().click();
        await page.locator("details[open] .panel").waitFor();
        assert.ok(
          (await page
            .locator("details[open] a[href$='report.json']")
            .count()) === data.wizards.length,
        );
        await checkLinks();
        await fit();
        await page.locator("#reset").click();
      }
      await page.locator("#filter").fill("<untrusted>");
      assert.equal(await count(), 0);
      await page.locator("#reset").click();
      if (width === 1340) {
        await page
          .locator("#list details")
          .evaluateAll((nodes) => nodes.forEach((item) => (item.open = true)));
        await page.waitForFunction(
          (n) => document.querySelectorAll("details .panel").length === n,
          data.scenarios.length,
        );
        await checkLinks();
      }
      for (const id of ["matrix", "events", "author", "cases"]) {
        await page.locator("button[data-panel=" + id + "]").click();
        assert.ok(await page.locator("#" + id).isVisible());
        assert.equal(await page.locator("section:visible").count(), 1);
        await fit();
      }
      assert.equal(await page.locator("#author tbody tr").count(), 6);
      assert.match(await page.locator("#matrix").textContent(), /950/);
      if (data.mac.length) {
        await page.locator("button[data-panel=matrix]").click();
        await page.locator("#matrix summary").click();
        assert.equal(
          await page.locator("#matrix details tbody tr").count(),
          52,
        );
        await fit();
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        "Verified " +
          width +
          " px, navigation, evidence, filters and boundaries",
      );
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
