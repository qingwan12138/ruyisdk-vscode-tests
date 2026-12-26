import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import {
  checkStep,
  chooseNews,
  pageStatus,
  requireCopy,
  requireEdge,
  requireDrag,
  indexToast,
  menuLayout,
  requireButton,
  steps,
  type Gesture,
  type Menu,
  type Outcome,
  type Step,
  type Trace,
} from "./edge-judge";

const p: Gesture = {
  width: 530,
  height: 460,
  expected: "release",
  selected: "release",
  retained: "release",
  event: { trusted: true, inside: true, x: 464, y: 436, selection: "release" },
};
const menu: Menu = {
  width: 530,
  height: 460,
  theme: "Default High Contrast",
  contrasting: true,
  visible: true,
  enabled: true,
  clear: true,
  labels: ["Copy"],
  item: "Copy",
  rect: { left: 410, right: 530, top: 418, bottom: 460 },
  button: { left: 415, right: 525, top: 423, bottom: 455 },
};

test("S017 #51962891077 仅可关闭已识别的索引成功通知", () => {
  assert.equal(indexToast("Package index updated successfully."), true);
  for (const m of [
    "Package index update failed.",
    "Package index updated successfully. Error",
    "Manage Extension",
    "Turn Off Info and Warning Notifications from 'RuyiSDK'",
  ])
    assert.equal(indexToast(m), false);
});

test("S017 #51962891077 外框小数像素越界必须失败，按钮独立核对", () => {
  const board = {
    ...menu,
    width: 528,
    height: 483,
    devicePixelRatio: 5 / 6,
    rect: {
      bottom: 479.96252059936523,
      left: 453.0000305175781,
      right: 528.337532043457,
      top: 445.9875183105469,
    },
    button: {
      bottom: 474.7687759399414,
      left: 458.1937561035156,
      right: 523.1437606811523,
      top: 451.1812744140625,
    },
  };
  const hit = {
    ...p,
    width: 528,
    height: 483,
    event: { ...p.event, x: 470, y: 446 },
  };
  const l = menuLayout(board);
  assert.equal(l.outerInside, false);
  assert.equal(l.buttonInside, true);
  assert.ok(l.rightDevicePixels! > 0 && l.rightDevicePixels! < 1);
  assert.throws(() => requireCopy(board, hit), assert.AssertionError);
  requireButton(board, hit);
  assert.throws(
    () =>
      requireButton(
        { ...board, button: { ...board.button, right: 528.01 } },
        hit,
      ),
    assert.AssertionError,
  );
  assert.throws(
    () => requireButton({ ...board, clear: false }, hit),
    assert.AssertionError,
  );
});

test("S017 保留 #51961784789 自动滚动、选区延长与旧选区三类反例", () => {
  const motion = {
    startScroll: 36,
    endScroll: 36,
    events: [
      { type: "mousedown", button: 0, trusted: true, x: 444, y: 447 },
      { type: "mouseup", button: 0, trusted: true, x: 470, y: 447 },
    ],
  };
  requireDrag(motion, "now", "now", []);
  requireDrag(motion, "follow the", "follow the", ["the"]);
  assert.throws(
    () => requireDrag({ ...motion, endScroll: 83 }, "now", "now", []),
    Blocked,
  );
  assert.throws(
    () =>
      requireDrag(
        motion,
        "now",
        "now supported.\nImproved handling of “pre-release versions” again:",
        [],
      ),
    Blocked,
  );
  assert.throws(
    () => requireDrag(motion, "程序验证", "程序验证 RuyiSDK 工具链", []),
    Blocked,
  );
  assert.throws(() => requireDrag(motion, "the", "the", ["the"]), Blocked);
  assert.throws(
    () =>
      requireDrag(
        {
          ...motion,
          events: motion.events.map((e) => ({ ...e, trusted: false })),
        },
        "now",
        "now",
        [],
      ),
    Blocked,
  );
  assert.throws(
    () =>
      requireDrag(
        { ...motion, events: motion.events.slice(0, 1) },
        "now",
        "now",
        [],
      ),
    Blocked,
  );
});

test("S017 较矮的首页仍需满足原始 12% 高度及 22% 宽度限制", () => {
  const row = {
    ...p,
    width: 528,
    height: 282,
    event: { ...p.event, x: 430, y: 253 },
  };
  requireEdge(row);
  assert.throws(
    () => requireEdge({ ...row, event: { ...row.event, y: 248 } }),
    Blocked,
  );
  assert.throws(
    () => requireEdge({ ...row, event: { ...row.event, x: 411 } }),
    Blocked,
  );
});

test("S017 每页分开，开发板不强加滚动和失焦，任何前置中断或子项遗漏不得全绿", () => {
  assert.deepEqual(steps("home"), [
    "escape",
    "outside",
    "scroll",
    "blur",
    "copy",
  ]);
  assert.deepEqual(steps("news"), steps("home"));
  assert.deepEqual(steps("board"), ["escape", "outside", "copy"]);
  const rows = steps("board").map((step) => ({ step, status: "passed" }));
  assert.equal(pageStatus("board", rows), "passed");
  assert.equal(pageStatus("home", rows), "not-run");
  assert.equal(pageStatus("board", rows, "blocked"), "blocked");
  assert.equal(pageStatus("board", [rows[0], rows[0], rows[2]]), "not-run");
  rows[0].status = "failed";
  assert.equal(pageStatus("board", rows, "blocked"), "failed");
  assert.equal(pageStatus("board", rows.slice(0, 1)), "failed");
});

test("S017 只用 CLI 返回的无歧义长新闻，代码块和短文不能作为长正文", () => {
  const row = (n: number, content: string) => ({
    ty: "newsitem-v1",
    id: "article-" + n,
    ord: n,
    langs: [
      { lang: "en_US", display_title: "Story " + n, content },
      { lang: "zh_CN" },
    ],
  });
  const body = Array.from(
    { length: 8 },
    (_, n) =>
      "Article " +
      n +
      " in English with a complete sentence in the original article.",
  ).join("\n");
  const code = "\x60\x60\x60\n" + body + "\n\x60\x60\x60";
  assert.equal(chooseNews([row(1, body), row(2, code)]).ord, 1);
  assert.throws(() => chooseNews([row(1, code), row(2, "Hi")]), Blocked);
  assert.throws(() => chooseNews([row(1, body), row(1, body)]), Blocked);
});

test("S017 无可信右键、选区丢失、非边缘或主题不符均为前置不足", () => {
  requireEdge(p);
  for (const change of [
    { x: 300 },
    { y: 250 },
    { x: 530 },
    { y: 460 },
    { trusted: false },
    { inside: false },
    { selection: "old" },
  ])
    assert.throws(
      () => requireEdge({ ...p, event: { ...p.event, ...change } }),
      Blocked,
    );
  assert.throws(() => requireEdge({ ...p, retained: "" }), Blocked);
  assert.throws(
    () => requireEdge({ ...p, width: 1100, event: { ...p.event, x: 1090 } }),
    Blocked,
  );
  assert.throws(() => requireCopy({ ...menu, contrasting: false }, p), Blocked);
  assert.throws(() => requireCopy({ ...menu, height: 444 }, p), Blocked);
});

test("S017 已确认选区时，菜单缺失、按钮受遮挡或越界保留断言失败", () => {
  requireCopy(menu, p);
  for (const change of [
    { visible: false },
    { clear: false },
    { enabled: false },
    { item: "Paste" },
    { labels: [] },
    { labels: ["Copy", "Copy"] },
    { rect: { ...menu.rect, right: 531 } },
    { button: { ...menu.button, bottom: 461 } },
  ])
    assert.throws(
      () => requireCopy({ ...menu, ...change }, p),
      assert.AssertionError,
    );
});

const event = (type: string, extra: Partial<Trace> = {}): Trace => ({
  type,
  at: 123,
  trusted: true,
  focused: true,
  ...extra,
});
function check(
  step: Step,
  e: Trace,
  extra: Partial<Outcome> = {},
  prior = ["previous"],
) {
  checkStep(
    step,
    {
      events: [e],
      beforeScroll: 130,
      afterScroll: 30,
      focused: false,
      destinationFocused: true,
      hidden: true,
      clipboardUnchanged: step !== "copy",
      copied: p.selected,
      ...extra,
    },
    menu,
    p,
    prior,
  );
}

test("S017 真实 Esc 和菜单外点击可独立判定，残留和剪贴板改写均失败", () => {
  const esc = event("Escape"),
    click = event("click", { outside: true, x: 120, y: 130 });
  check("escape", esc);
  check("outside", click);
  assert.throws(() => check("escape", { ...esc, focused: false }), Blocked);
  assert.throws(() => check("outside", { ...click, x: 467, y: 433 }), Blocked);
  assert.throws(() => check("outside", { ...click, trusted: false }), Blocked);
  assert.throws(
    () => check("escape", esc, { hidden: false }),
    assert.AssertionError,
  );
  assert.throws(
    () => check("outside", click, { clipboardUnchanged: false }),
    assert.AssertionError,
  );
});

test("S017 真实滚动需正文位移，工作台接收焦点和 Webview 失焦缺一不可", () => {
  check("scroll", event("scroll"));
  check("blur", event("blur"));
  assert.throws(() => check("scroll", event("wheel")), Blocked);
  assert.throws(
    () => check("scroll", event("scroll"), { afterScroll: 130 }),
    Blocked,
  );
  assert.throws(() => check("blur", event("blur"), { focused: true }), Blocked);
  assert.throws(
    () => check("blur", event("blur"), { destinationFocused: false }),
    Blocked,
  );
  assert.throws(() => check("blur", event("focus")), Blocked);
  assert.throws(
    () => check("blur", event("blur"), { hidden: false }),
    assert.AssertionError,
  );
});

test("S017 复制只认当前新选区、可信点击与实际剪贴板", () => {
  const click = event("click", { copy: true, x: 451, y: 436 });
  check("copy", click);
  assert.throws(
    () => check("copy", click, {}, ["previous", p.selected]),
    Blocked,
  );
  assert.throws(() => check("copy", { ...click, copy: false }), Blocked);
  assert.throws(() => check("copy", { ...click, x: 411 }), Blocked);
  assert.throws(
    () => check("copy", click, { copied: "previous" }),
    assert.AssertionError,
  );
  assert.throws(
    () => check("copy", click, { hidden: false }),
    assert.AssertionError,
  );
});
