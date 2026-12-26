import assert from "node:assert/strict";
import test from "node:test";
import { Blocked } from "../results";
import {
  stableTarget,
  checkAccess,
  offer,
  verifyDeferred,
} from "./defer-judge";

const stable = {
  draft: false,
  prerelease: false,
  tag_name: "0.55.0",
  html_url: "https://github.com/ruyisdk/ruyi/releases/tag/0.55.0",
};
test("S053-real 独立发行信息只接受较新的官方稳定版", () => {
  assert.equal(stableTarget(stable), stable.tag_name);
  for (const patch of [
    { draft: true },
    { prerelease: true },
    { html_url: "https://example.invalid" },
    { tag_name: "0.54.0", html_url: stable.html_url.replace("55", "54") },
    {
      tag_name: "0.56.0-beta.1",
      html_url: stable.html_url.replace("0.55.0", "0.56.0-beta.1"),
    },
  ])
    assert.throws(() => stableTarget({ ...stable, ...patch }), Blocked);
});
test("S053-real 插件限流、静默复查证据缺失都不计为通过", () => {
  const ok = "Fetched 30 releases from GitHub";
  assert.equal(checkAccess([ok, ok, ok], 3), 3);
  assert.throws(() => checkAccess([ok], 3), Blocked);
  assert.throws(
    () =>
      checkAccess(
        [ok, ok, ok, "Failed to fetch GitHub releases: rate limit exceeded"],
        3,
      ),
    Blocked,
  );
});
test("S053-real 只允许点击唯一的可见稳定版建议，旧版安装必须仍在", () => {
  const old = "ruyi (0.54.0)",
    update = "Update Ruyi to 0.55.0";
  assert.equal(offer([old, update, "Manual Input"], "0.55.0"), 1);
  for (const labels of [
    [old],
    [update],
    [old, update, update],
    [old, "Update Ruyi to 0.56.0-beta.1"],
    [old, update, "Update Ruyi to 0.57.0"],
  ]) {
    assert.throws(() => offer(labels, "0.55.0"), assert.AssertionError);
  }
});
test("S053-real 取消后重复通知、安装开始或配置及二进制变化均为失败", () => {
  const text = "A new version of Ruyi is available: 0.55.0 (current: 0.54.0)";
  const state = { path: "/tmp/trace/ruyi", binary: "abcdef", profile: "123" };
  const proof = {
    expected: "0.55.0",
    first: text,
    methods: ["pip", "pipx"],
    before: state,
    atMethods: state,
    after: state,
    extra: [],
  };
  verifyDeferred(proof);
  for (const override of [
    { first: text.replace("55", "56") },
    { extra: [text] },
    { extra: ["Updating Ruyi via pipx..."] },
    { methods: ["pip"] },
    { atMethods: { ...state, path: "__update__" } },
    { after: { ...state, binary: "def" } },
    { after: { ...state, profile: "456" } },
  ]) {
    assert.throws(
      () => verifyDeferred({ ...proof, ...override }),
      assert.AssertionError,
    );
  }
});
