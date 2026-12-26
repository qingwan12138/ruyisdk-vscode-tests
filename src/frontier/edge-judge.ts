import assert from "node:assert/strict";
import { need } from "../reach/judge";
import { checkGesture } from "./article-judge";
import { articleCandidates, normalized } from "./news-judge";

export type Surface = "home" | "news" | "board";
export type Step = "escape" | "outside" | "scroll" | "blur" | "copy";
export function steps(page: Surface): Step[] {
  return page === "board"
    ? ["escape", "outside", "copy"]
    : ["escape", "outside", "scroll", "blur", "copy"];
}

export function pageStatus(
  page: Surface,
  rows: { step: Step; status: string }[],
  interruption?: string,
) {
  for (const kind of ["failed", "script", "environment", "blocked"])
    if (interruption === kind || rows.some((row) => row.status === kind))
      return kind;
  const expected = steps(page);
  return !interruption &&
    rows.length === expected.length &&
    expected.every(
      (step, i) => rows[i].step === step && rows[i].status === "passed",
    )
    ? "passed"
    : "not-run";
}

// Prefer prose over long code blocks, links and release tables. Read only the
// real CLI article. Neither the cached Markdown nor the rendered DOM is edited.
export function chooseNews(rows: any[]) {
  const stories = articleCandidates(rows)
    .map((s) => {
      const lang = rows
        .find((r) => r.ord === s.ord)
        .langs.find((l: any) => l.lang === "en_US");
      const prose = String(lang.content ?? "")
        .replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g, "")
        .split(/\r?\n/)
        .filter((line) => /^[A-Za-z]/.test(line) && line.length >= 35)
        .map((line) => normalized(line).slice(0, 25));
      return { ...s, title: String(lang.display_title ?? "").trim(), prose };
    })
    .filter((s) => s.title && s.prose.length >= 4)
    .sort((a, b) => b.prose.length - a.prose.length);
  need(stories.length, "真实 CLI 未列出带英文长正文的新闻");
  const { prose, ...s } = stories[0];
  return { ...s, fragments: prose.slice(0, 16) };
}

export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };
export type View = { width: number; height: number };
export type Menu = View & {
  devicePixelRatio?: number;
  visible: boolean;
  enabled: boolean;
  item: string;
  labels: string[];
  clear: boolean;
  rect: Box;
  button: Box;
  theme: string;
  contrasting: boolean;
};
export type Trace = {
  type: string;
  trusted: boolean;
  focused: boolean;
  at: number;
  x?: number;
  y?: number;
  copy?: boolean;
  outside?: boolean;
};
export type Right = Point & {
  trusted: boolean;
  selection: string;
  inside: boolean;
};
export type Gesture = View & {
  event: Right;
  selected: string;
  expected: string;
  retained: string;
};

// The right click, not just the menu box, must be on selected text at the
// lower-right edge of the active Webview. All bounds are in its CSS pixels.
export function requireEdge(p: Gesture) {
  checkGesture(p);
  const { x, y } = p.event;
  need(
    p.width > 0 &&
      p.width <= 760 &&
      p.height > 0 &&
      x < p.width &&
      p.width - x <= Math.min(p.width * 0.22, 120) &&
      y < p.height &&
      p.height - y <= Math.min(p.height * 0.12, 40),
    "真实选区右键未落在窄窗右下边缘",
  );
}

export type DragTrace = {
  startScroll: number;
  endScroll: number;
  events: (Point & { trusted: boolean; type: string; button: number })[];
};
export function requireDrag(
  m: DragTrace,
  expected: string,
  selected: string,
  avoid: string[],
) {
  const [down, up] = m.events;
  need(
    m.events.length === 2 &&
      down.type === "mousedown" &&
      up.type === "mouseup" &&
      m.events.every((e) => e.trusted && e.button === 0) &&
      up.x > down.x &&
      Math.abs(up.y - down.y) <= 2,
    "未证实当前正文的真实水平左键拖选",
  );
  need(
    Math.abs(m.endScroll - m.startScroll) < 1,
    "拖选时发生自动滚动，不能确认原定选区",
  );
  need(
    expected.trim() && selected === expected && !avoid.includes(selected),
    "未证实当前鼠标拖选的精确文字",
  );
}

export function inside(r: Box, p: Point) {
  return p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom;
}
export function indexToast(text: string) {
  return /^Package index updated successfully\.?$/.test(text.trim());
}
export function menuLayout(menu: Menu) {
  const within = (r: Box) =>
    r.left >= 0 &&
    r.top >= 0 &&
    r.right > r.left &&
    r.bottom > r.top &&
    r.right <= menu.width &&
    r.bottom <= menu.height;
  const rightOverflow = Math.max(0, menu.rect.right - menu.width);
  const bottomOverflow = Math.max(0, menu.rect.bottom - menu.height);
  return {
    outerInside: within(menu.rect),
    buttonInside: within(menu.button),
    buttonClear: menu.clear,
    enabled: menu.enabled,
    rightOverflow,
    bottomOverflow,
    // Physical pixels are diagnostic only. CSS bounds are never rounded.
    rightDevicePixels: menu.devicePixelRatio
      ? rightOverflow * menu.devicePixelRatio
      : null,
    bottomDevicePixels: menu.devicePixelRatio
      ? bottomOverflow * menu.devicePixelRatio
      : null,
  };
}
export function requireButton(menu: Menu, p: Gesture) {
  requireEdge(p);
  need(
    menu.contrasting &&
      Math.abs(menu.width - p.width) <= 1 &&
      Math.abs(menu.height - p.height) <= 1,
    "高对比度或选区与菜单的坐标系未确认",
  );
  assert.ok(menu.visible, "已确认边缘选区和右键，未见可见的扩展菜单");
  assert.deepEqual(menu.labels, ["Copy"], "边缘菜单没有唯一的 Copy");
  assert.equal(menu.item, "Copy", "可见按钮不是复制入口");
  assert.ok(menuLayout(menu).buttonInside, "Copy 超出可见页面");
  assert.ok(menu.clear && menu.enabled, "Copy 被遮挡或不可操作");
}
export function requireCopy(menu: Menu, p: Gesture) {
  requireButton(menu, p);
  assert.ok(menuLayout(menu).outerInside, "菜单外框超出可见页面");
}

export type Outcome = {
  events: Trace[];
  beforeScroll: number;
  afterScroll: number;
  focused: boolean;
  destinationFocused?: boolean;
  hidden: boolean;
  clipboardUnchanged: boolean;
  copied?: string;
};

export function checkStep(
  step: Step,
  r: Outcome,
  menu: Menu,
  p: Gesture,
  earlier: string[],
) {
  const events = r.events.filter((e) => e.trusted);
  const clicked = (e: Trace): e is Trace & Point =>
    e.type === "click" && e.x !== undefined && e.y !== undefined;
  switch (step) {
    case "escape":
      need(
        events.some((e) => e.type === "Escape" && e.focused),
        "未见当前页面可信 Esc",
      );
      break;
    case "outside":
      need(
        events.some((e) => clicked(e) && e.outside && !inside(menu.rect, e)),
        "未证实菜单外的真实点击",
      );
      break;
    case "blur":
      need(
        events.some((e) => e.type === "blur") &&
          !r.focused &&
          r.destinationFocused,
        "未同时确认 Webview 窗口失焦与工作台接收焦点",
      );
      break;
    case "scroll":
      need(
        events.some((e) => e.type === "scroll") &&
          Math.abs(r.afterScroll - r.beforeScroll) > 1,
        "未观察到当前正文真实滚动",
      );
      break;
    case "copy":
      need(
        earlier.length > 0 && !earlier.includes(p.selected),
        "复制前尚未建立与各次取消不同的新选区",
      );
      need(
        events.some((e) => clicked(e) && e.copy && inside(menu.button, e)),
        "未证实实际点击当前可见的 Copy",
      );
      assert.equal(r.copied, p.selected, "系统剪贴板不是本次新选区");
      break;
  }
  if (step !== "copy")
    assert.ok(r.clipboardUnchanged, "取消操作意外改写剪贴板");
  assert.ok(r.hidden, "操作后复制菜单或按钮仍然可见");
}
