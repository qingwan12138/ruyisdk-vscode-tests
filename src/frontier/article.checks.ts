import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import {
  articleReady,
  candidate,
  checkCleared,
  checkCopy,
  checkGesture,
  checkMenu,
  origin,
  type Target,
} from "./article-judge";

const entry: Target = {
  title: "SpacemiT K3 Pico-ITX · arcface",
  area: "最近更新\nSpacemiT K3 Pico-ITX · arcface\n2026-12-04",
  kind: "anchor",
  href: origin + "/examples/arcface",
  target: "",
  allowed: true,
  visible: true,
  clear: true,
};
test("S011-article 只使用官方首页真实可见的站内教程入口", () => {
  assert.equal(candidate(entry), "arcface");
  assert.equal(
    candidate({
      ...entry,
      title: "Milk-V Jupiter2 · tiny-AES-c\n2026-12-12",
      area: "最近更新\nMilk-V Jupiter2 · tiny-AES-c\n2026-12-12",
      kind: "pointer",
      href: "",
    }),
    "tiny-AES-c",
  );
  for (const change of [
    { href: "https://example.org/article" },
    { href: origin + "/chat" },
    { target: "_blank" },
    { visible: false },
    { clear: false },
    { allowed: false },
    { title: "RuyiSDK · RISC-V 开发板教程与示例文档" },
    { title: "SpacemiT K3 Pico-ITX · Copilot" },
    { area: "课程" },
    { href: "", kind: "anchor" },
  ])
    assert.equal(candidate({ ...entry, ...change }), undefined);
});

test("S011-article 首页、空白、文档未就绪或错误站点不能冒充文章", () => {
  const page = {
    origin,
    path: "/arcface",
    ready: "complete",
    fonts: "loaded",
    heading: "arcface",
    landing: false,
    prose: 3,
    chars: 180,
  };
  assert.equal(articleReady(page, "arcface"), true);
  for (const p of [
    { origin: "about:blank" },
    { landing: true },
    { prose: 0 },
    { heading: "" },
    { heading: "404 Not Found" },
    { path: "/", heading: "RuyiSDK Board Docs" },
    { fonts: "loading" },
    { ready: "interactive" },
  ]) {
    assert.equal(articleReady({ ...page, ...p }, "arcface"), false);
  }
});
test("S011-article 未命中真实选区要阻塞，已确认手势但缺菜单必须保留失败", () => {
  const v = {
    expected: "视觉任务",
    selected: "视觉任务",
    retained: "视觉任务",
    event: { selection: "视觉任务", inside: true, trusted: true },
  };
  checkGesture(v);
  for (const e of [
    { inside: false },
    { trusted: false },
    { selection: "旧内容" },
  ])
    assert.throws(
      () => checkGesture({ ...v, event: { ...v.event, ...e } }),
      Blocked,
    );
  assert.throws(() => checkGesture({ ...v, retained: "" }), Blocked);
  assert.throws(() => checkGesture(v, "视觉任务"), Blocked);
  const only = { layer: "panel", label: "Copy", clickable: true };
  assert.deepEqual(checkMenu([only]), only);
  for (const entries of [
    [],
    [{ ...only, label: "Copy Link" }],
    [{ ...only, clickable: false }],
    [only, only],
  ])
    assert.throws(() => checkMenu(entries), assert.AssertionError);
});
test("S011-article #51960063102 旧选区必须由真实点击清除，不能把重新获得焦点当作清除", () => {
  const before = "可直接在开发板上进行编译";
  const row = {
    before,
    after: "",
    collapsed: true,
    focused: true,
    trusted: true,
    hit: true,
  };
  checkCleared(row, before);
  checkCleared({ ...row, before: "" }, before);
  for (const change of [
    { after: before },
    { collapsed: false },
    { focused: false },
    { trusted: false },
    { hit: false },
    { before: "意外选区" },
  ]) {
    assert.throws(() => checkCleared({ ...row, ...change }, before), Blocked);
  }
});
test("S011-article 取消不能写入，两次复制均需独立空白编辑器粘贴与读回", () => {
  const p = {
    cancelled: true,
    unchanged: true,
    first: "第一段落",
    second: "第二段落",
    firstCopied: "第一段落",
    firstPasted: "第一段落",
    firstDestination: "Untitled-1",
    destination: "Untitled-2",
    firstBlank: true,
    blank: true,
    clipboard: "第二段落",
    pasted: "第二段落",
  };
  checkCopy(p);
  for (const bad of [
    { cancelled: false },
    { unchanged: false },
    { second: p.first },
    { firstCopied: p.second },
    { firstPasted: p.second },
    { firstPasted: "" },
    { firstDestination: "workspace.ts" },
    { destination: p.firstDestination },
    { firstBlank: false },
    { blank: false },
    { clipboard: p.first },
    { pasted: p.first },
    { pasted: "" },
  ])
    assert.throws(() => checkCopy({ ...p, ...bad }), assert.AssertionError);
});
