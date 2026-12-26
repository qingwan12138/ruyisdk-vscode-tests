import assert from "node:assert/strict";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { InputBox } from "vscode-extension-tester";
import { cfg, action, browser, expand, snapshot, stable } from "../pages";
import { judgeIndex } from "./contract";

async function search() {
  await action("Search Packages");
  const box = await InputBox.create(10000);
  await box.setText("Forge");
  if ((await box.getText()) !== "Forge") throw Error("搜索词输入失败");
  await box.confirm();
}
// A loading error is a business result in this scenario. Observe both outcomes
// without changing the ordinary regression's rule for an unavailable index.
async function observed() {
  let last = "",
    since = 0;
  return (await browser.driver.wait(
    async () => {
      const state = await snapshot();
      const value = JSON.stringify(state);
      if (value !== last) {
        last = value;
        since = Date.now();
      }
      return !state.busy && state.message && Date.now() - since >= 1100
        ? state
        : false;
    },
    20000,
    "未得到稳定搜索消息",
  )) as Awaited<ReturnType<typeof snapshot>>;
}
export async function indexProbe(a: Record<string, any>) {
  assert.equal(cfg.backend, "fixture");
  assert.equal(cfg.version, "0.1.9-beta.1");
  assert.equal(cfg.ruyiVersion, "0.55.0");
  const dir = dirname(cfg.ruyi),
    file = join(dir, "p3-index"),
    trace = join(dir, "p3-index.jsonl");
  const rows = () =>
    fs.existsSync(trace)
      ? fs
          .readFileSync(trace, "utf8")
          .trim()
          .split("\n")
          .map((s) => JSON.parse(s))
      : [];
  a.steps = [];
  const snap = async (stage: string, data: unknown) => {
    const image = "S043-" + stage + ".png";
    fs.writeFileSync(
      join(cfg.out, image),
      await browser.driver.takeScreenshot(),
      "base64",
    );
    a.steps.push({ stage, data, image });
  };
  const refresh = async (mode: "cached" | "unavailable" | "recovered") => {
    const start = rows().length;
    fs.writeFileSync(file, mode);
    await action("Update Package Manager Index");
    await browser.driver.wait(
      () =>
        rows()
          .slice(start)
          .some((r) => r.mode === mode && r.args.includes("list")),
      20000,
      "未记录 " + mode + " index list",
    );
    a.cli = rows();
  };
  try {
    await refresh("cached");
    const initial = await stable((s) => !s.message && s.rows.length === 1);
    await snap("initial", initial);
    assert.deepEqual(initial.rows, ["toolchain"]);
    await expand("toolchain");
    const cached = await stable((s) => s.rows.length >= 2);
    await snap("cached", cached);
    assert.deepEqual(cached.rows, ["toolchain", "cedar-mill-24"]);
    await search();
    const empty = await observed();
    await snap("empty", empty);
    await action("Clear Package Search");
    await stable((s) => !s.message && s.rows.includes("toolchain"));
    await refresh("unavailable");
    await search();
    const failed = await observed();
    await snap("failed", failed);
    await refresh("recovered");
    const after = await observed();
    await snap("recovered", after);
    if (
      after.rows.includes("toolchain") &&
      !after.rows.includes("raven-forge-17")
    )
      await expand("toolchain");
    const final = await observed();
    await snap("final", final);
    a.cli = rows();
    a.observed = {
      empty: empty.message,
      failed: failed.message,
      recovered: final.message,
      rows: final.rows,
    };
    assert.deepEqual(empty.rows, []);
    assert.deepEqual(
      [...new Set(a.cli.map((r: any) => r.mode))],
      ["cached", "unavailable", "recovered"],
    );
    judgeIndex(a.observed);
  } finally {
    fs.rmSync(file, { force: true });
  }
}
