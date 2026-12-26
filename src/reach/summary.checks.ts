import test from "node:test";
import assert from "node:assert/strict";
import { summary } from "./summary";

const run = "51899850750",
  meta = {
    run,
    commit: "f".repeat(40),
    id: "S038",
    version: "0.1.9-beta.1",
    ruyi: "0.55.0",
  };
const row = {
  id: "P3-VERIFY-S038",
  status: "blocked",
  error: "Bearer otter\n<script>evil</script>",
  actual: {
    unpaused: true,
    starts: 2,
    repeatAvailable: true,
    busy: false,
    afterInstall: { installed: false },
  },
};
const raw = {
  revision: meta.commit,
  run,
  attempt: 1,
  version: meta.version,
  mode: "ui",
  backend: "real",
  ruyi: { version: meta.ruyi },
  cases: [row],
};
test("original Issue reports keep the original CLI and never transfer a related scenario result", () => {
  const header = { ...meta, id: "I312", ruyi: "0.56.0-beta.20261217" };
  const original = {
    ...raw,
    ruyi: { version: header.ruyi },
    vscode: "1.134.0",
    cases: [
      {
        id: "P3-ISSUE-312",
        status: "failed",
        actual: {
          cancelNotice: "Failed to install package <bad>",
          details: "Command cancelled",
          afterRefreshCli: { installed: false },
        },
      },
    ],
  };
  const out = summary(header, original);
  assert.match(out, /取消/);
  assert.match(out, /断言失败/);
  assert.match(out, /1\.134\.0/);
  assert.doesNotMatch(out, /S035|bad|重复安装/);
  assert.throws(() => summary(header, { ...original, vscode: "1.149.0" }));
  assert.throws(() => summary(header, raw));
});
test("scoped Actions summary retains blocked status and only shows safe observations", () => {
  const md = summary(meta, raw);
  assert.match(md, /阻塞/);
  assert.match(md, /启动.*2/);
  assert.match(md, /自然/);
  assert.doesNotMatch(md, /otter|evil|script>|已确认回归|通过/);
  assert.match(summary(meta), /缺少/);
  assert.match(
    summary(meta, { ...raw, cases: [{ ...row, status: "failed" }] }),
    /断言失败/,
  );
});
test("summaries never mix versions, cases, commits or backend types", () => {
  for (const modified of [
    { run: "11111111111" },
    { version: "0.1.8" },
    { backend: "fixture" },
    { revision: "b".repeat(40) },
    { cases: [row, row] },
    { cases: [{ ...row, id: "S035" }] },
  ])
    assert.throws(() => summary(meta, { ...raw, ...modified }));
  assert.throws(() => summary({ ...meta, id: "<unexpected>" }));
});
test("S035 distinguishes launcher and binary, S061 preserves menu order without raw HTML", () => {
  const make = (id: string, ruyi: string, actual: unknown) =>
    summary(
      { ...meta, id, ruyi },
      {
        ...raw,
        ruyi: { version: ruyi },
        cases: [{ ...row, id: "P3-VERIFY-" + id, actual, status: "failed" }],
      },
    );
  const cancel = make("S035", "0.55.0", {
    lateLaunch: 1,
    binaryBeforeRetry: 0,
    retry: true,
  });
  assert.match(cancel, /启动器.*1/);
  assert.match(cancel, /二进制.*0/);
  const menu = make("S061", "0.54.0", {
    initial: { offer: true },
    newer: { offer: false },
    late: { offer: true },
    final: { offer: false },
  });
  assert.match(menu, /有 → 无 → 有 → 无/);
});
