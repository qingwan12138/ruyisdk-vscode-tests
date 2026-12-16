import { prepareIssue } from "./issue";
import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, control } from "./target";
import { select } from "./catalog";
import { category, Blocked } from "./results";
test("targets and historical isolation", () => {
  for (const version of ["latest", "0.1.7", "0.1.8-beta.1"]) {
    validate({ version });
    assert.throws(() => validate({ version }, true));
  }
  validate({ commit: control }, true);
  for (const bad of [
    { commit: "abc" },
    { version: "../abc" },
    { vsix: "a", commit: control },
    { version: "latest", vsix: "a" },
  ])
    assert.throws(() => validate(bad));
});
test("filters and classifications", () => {
  assert.deepEqual(
    select("baseline", {}).map((c) => c.id),
    ["PKG-271", "PKG-272"],
  );
  assert.ok(select("ui", { module: "packages" }).length >= 2);
  assert.equal(select("ui", { case: "PKG-271" }).length, 1);
  assert.throws(() => select("ui", { case: "x" }));
  assert.throws(() => select("ui", { module: "x" }));
  assert.equal(category(new Error("locator")), "script");
  assert.equal(category(new Blocked("precondition")), "blocked");
  assert.equal(category(new Error("TimeoutError")), "environment");
});

import { expectations } from "./ruyi";
test("dynamic oracle and missing targets", () => {
  const rows = expectations(
    JSON.stringify({
      ty: "pkglistoutput-v1",
      category: "board-util",
      name: "wlink",
      vers: [{ semver: "4" }, { semver: "1" }],
    }),
  );
  assert.deepEqual(rows.versions, ["1", "4"]);
  assert.equal(rows.qemu, undefined);
  assert.deepEqual(expectations("").versions, []);
});
test("individual cases preserve group definitions and backend constraints", () => {
  for (const backend of ["real", "fixture"]) {
    const full = select("ui", { backend });
    assert.equal(
      full.some((c) => c.id === "PKG-04"),
      backend === "real",
    );
    assert.equal(
      full.some((c) => c.id === "SDK-07"),
      backend === "fixture",
    );
    for (const c of full) {
      assert.deepEqual(select("ui", { case: c.id, backend }), [c]);
      assert.ok(select("ui", { module: c.module, backend }).includes(c));
    }
  }
});

test("isolated recovery and channel checks require the real backend", () => {
  for (const [mode, ids] of [
    ["recovery", ["PKG-RETRY", "SDK-05"]],
    ["channels", ["SDK-CHANNELS"]],
  ] as const) {
    assert.throws(() => select(mode, { backend: "fixture" }));
    const group = select(mode, { backend: "real" });
    assert.deepEqual(
      group.map((c) => c.id),
      ids,
    );
    for (const c of group)
      assert.deepEqual(select(mode, { backend: "real", case: c.id }), [c]);
  }
});

test("issue export removes only the preview note and preserves attachment order", () => {
  const url =
    "https://github.com/user-attachments/assets/12345678-abcd-1234-abcd-123456789abc";
  const body = "## 问题描述\n\n下载失败。\n\n![图](" + url + ")";
  const note =
    "> 此处仅在测试仓库预览 Issue 正文及图片。四张原图来自[测试证据归档](https://github.com/qingwan12138/ruyisdk-vscode-tests/issues/1)。\r\n\r\n";
  assert.deepEqual(prepareIssue("下载", note + body, 1), {
    title: "下载",
    body,
    links: [url],
  });
  assert.throws(() => prepareIssue("下载", body, 2));
  for (const path of [
    "C:/Users/test.png",
    "../local.png",
    "https://example.org/a.png",
    url + "?token=secret",
  ])
    assert.throws(() => prepareIssue("下载", body.replace(url, path), 1));
  assert.throws(() => prepareIssue("下载", body + "\n证据归档", 1));
  assert.throws(() => prepareIssue("下载", "extra\n" + body, 1));
  assert.equal(prepareIssue("下载", "## 问题描述\n文字", 0).links.length, 0);
});
import { searchStatus } from "./searchStatus";
test("SDK-01: a duplicate at the page boundary cannot prove absence", () => {
  const rows = new Map(
    Array.from({ length: 120 }, (_, i) => [i + 1, "publisher." + i] as const),
  );
  rows.set(51, rows.get(49)!);
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "incomplete");
  rows.set(51, "publisher.50");
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "absent");
  rows.delete(50);
  rows.set(121, "publisher.49");
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "incomplete");
  assert.equal(searchStatus(new Map(), 0, "ruyisdk.target"), "incomplete");
  rows.set(51, "ruyisdk.target-other");
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "incomplete");
  rows.set(51, "ruyisdk.target");
  assert.equal(searchStatus(rows, 120, "ruyisdk.target"), "found");
});

test("SDK-07 curl history cannot enter ordinary UI regression", () => {
  assert.deepEqual(
    select("curl", {}).map((c) => c.id),
    ["SDK-07-CURL"],
  );
  assert.throws(() => select("ui", { case: "SDK-07-CURL" }));
  assert.deepEqual(
    select("ui", { module: "sdk", backend: "fixture" })
      .filter((c) => c.id.startsWith("SDK-07"))
      .map((c) => c.id),
    ["SDK-07"],
  );
});

import { upgradeStatus } from "./upgradeHistory";
test("SDK-13: only the exact transient Windows #231 signature is historical", () => {
  const zh = {
    sidebar: "RUYISDK 虚拟环境\n找不到虚拟环境。",
    command: "Ruyi: 管理仓库",
  };
  const mixed = {
    sidebar:
      "RUYISDK 虚拟环境\nNo virtual environments found.\nCreate Virtual Environment",
    command: "没有匹配的命令",
  };
  const sample = { before: zh, live: mixed, restarted: zh, route: "toast" };
  const check = (
    overrides: Partial<typeof sample> = {},
    platform = "win32",
    from = "0.1.5",
    to = "0.1.6-beta.1",
  ) => upgradeStatus({ ...sample, ...overrides }, platform, from, to);
  assert.equal(check(), "known-limit");
  assert.equal(check({ route: "banner" }), "known-limit");
  assert.equal(check({ live: zh }), "passed");
  for (const change of [
    { route: undefined },
    { before: mixed },
    { restarted: mixed },
    { live: { ...mixed, command: "" } },
    { live: { ...mixed, sidebar: "RUYISDK 虚拟环境" } },
  ])
    assert.throws(() => check(change), assert.AssertionError);
  assert.throws(() => check({}, "linux"), assert.AssertionError);
  assert.throws(
    () => check({}, "win32", "0.1.5", "0.1.8"),
    assert.AssertionError,
  );
  assert.throws(() => check({}, "win32", "0.1.4"), assert.AssertionError);
});

import { guideStable } from "./guide";
test("SDK-14 waits for both title and article without accepting a generic page", () => {
  const page = {
    url: "https://ruyisdk.org/en/docs/Package-Manager/installation",
    title: "Installation | RuyiSDK",
    article: "Installation instructions",
    ready: "complete",
  };
  assert.ok(!guideStable(undefined, page, page.url));
  for (const patch of [
    { title: "RuyiSDK" },
    { article: "" },
    { article: "Installation loading" },
    { url: "https://ruyisdk.org/" },
    { ready: "loading" },
  ]) {
    const other = { ...page, ...patch };
    assert.ok(!guideStable(other, page, page.url));
    if (patch.article !== "Installation loading")
      assert.ok(!guideStable(other, other, page.url));
  }
  assert.ok(guideStable(page, page, page.url));
  const canonical = { ...page, url: page.url + "/" };
  assert.ok(guideStable(canonical, canonical, page.url));
  const redirected = { ...page, url: page.url + "/other" };
  assert.ok(!guideStable(redirected, redirected, page.url));
});
