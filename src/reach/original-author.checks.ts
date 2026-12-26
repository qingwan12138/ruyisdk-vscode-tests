import assert from "node:assert/strict";
import test from "node:test";
import { reviewedTickets, compileOriginal } from "./original-contract";
const tickets = reviewedTickets().filter(
  (t) => t.number === 312 || t.number === 313,
);
import { validateAuthored, fetchTicket } from "./original-author";
test("the author is bound to the exact Issue section and must preserve the independent end state", () => {
  const x = {
    id: "I313",
    sources: ["I313.B2", "I313.B4", "I313.B6"],
    hypothesis: "观察通知与包树",
    counterexample: "下载期间不允许安装",
    limitation: "只看给定工具链",
    typescript:
      "export async function I313(ui: Driver): Promise<void> {await ui.selectPackage();await ui.install();await ui.observeTransfer();await ui.capture();await ui.inspectRow();await ui.capture();await ui.waitForFinish();await ui.capture();await ui.checkState();await ui.capture();await ui.verify();}",
  };
  const rows = tickets.filter((t) => t.number === 313);
  assert.equal(
    validateAuthored({ tests: [x] }, rows).tests[0].hash,
    compileOriginal("I313", x.typescript).hash,
  );
  for (const changes of [
    { sources: ["I312.B2"] },
    { id: "I312" },
    { typescript: x.typescript.replace("await ui.checkState();", "") },
    { post: "publish" },
    { typescript: x.typescript.replace("ui.install()", "process.exit()") },
  ]) {
    assert.throws(() =>
      validateAuthored({ tests: [{ ...x, ...changes }] }, rows),
    );
  }
  assert.throws(() => validateAuthored({ tests: [x, x] }, rows));
  assert.throws(() => validateAuthored({ tests: [x] }, tickets));
});
test("one direct public fetch snapshots just the requested Issue and rejects PRs or unseen activity", async () => {
  const readPaths: string[] = [];
  const remote = {
    number: 312,
    html_url: "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/312",
    state: "open",
    updated_at: "2026-12-26T00:00:00Z",
    title: "取消",
    body: "https://invalid.example/unsafe",
    user: null,
    labels: [],
    comments: 0,
  };
  const result = await fetchTicket(312, async (p: string) => {
    readPaths.push(p);
    return remote;
  });
  assert.equal(result.number, 312);
  assert.equal(JSON.stringify(result).includes("invalid.example"), false);
  assert.deepEqual(readPaths, [
    "repos/ruyisdk/ruyisdk-vscode-extension/issues/312",
  ]);
  for (const change of [
    { number: 313 },
    { pull_request: {} },
    { html_url: remote.html_url + "/edit" },
    { comments: 10001 },
  ])
    await assert.rejects(
      fetchTicket(312, async () => ({ ...remote, ...change })),
    );
});
