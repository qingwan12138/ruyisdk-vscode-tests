import assert from "node:assert/strict";
import { onSelection } from "../explore/selection";
import { need } from "../reach/judge";

export const origin = "https://boards.ruyisdk.org";
export type Target = {
  title: string;
  area: string;
  kind: string;
  href: string;
  target: string;
  allowed: boolean;
  visible: boolean;
  clear: boolean;
};
const avoid =
  /助手|提问|登录|外部|聊天|copilot|assistant|chat|login|ask ai|download|subscribe|sponsor|checkout/i;

// Limit navigation to visible dated entries under Recent updates.
export function candidate(c: Target) {
  const title = c.title
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*\d{4}-\d{2}-\d{2}\s*$/, "")
    .trim();
  const parts = title.split(/\s*[·•]\s*/);
  if (
    !c.allowed ||
    !c.visible ||
    !c.clear ||
    !["", "_self"].includes(c.target) ||
    !["anchor", "link", "pointer", "button"].includes(c.kind) ||
    !/最近更新|recent updates/i.test(c.area) ||
    !/\d{4}-\d{2}-\d{2}/.test(c.area) ||
    !c.area.replace(/\s+/g, " ").includes(title) ||
    parts.length !== 2 ||
    parts.some((x) => x.length < 2 || x.length > 60) ||
    /最近更新|recent updates/i.test(title) ||
    avoid.test(title)
  )
    return undefined;
  if (c.href) {
    try {
      const url = new URL(c.href);
      if (
        url.origin !== origin ||
        url.username ||
        url.password ||
        avoid.test(decodeURIComponent(url.href)) ||
        /\.(?:zip|pdf|tar|gz|exe|vsix|sh|bin)(?:$|[?#])/i.test(url.href)
      )
        return undefined;
    } catch {
      return undefined;
    }
  } else if (c.kind === "anchor") return undefined;
  return parts[1];
}
export type Page = {
  origin: string;
  path: string;
  ready: string;
  fonts: string;
  heading: string;
  landing: boolean;
  prose: number;
  chars: number;
};
export function articleReady(p: Page, article: string) {
  if (
    p.origin !== origin ||
    p.ready !== "complete" ||
    p.fonts !== "loaded" ||
    p.landing ||
    !p.heading.trim() ||
    /404|not found|unavailable|无法加载|出错|RuyiSDK Board Docs/i.test(
      p.heading,
    ) ||
    p.prose < 1 ||
    p.chars < 24
  )
    return false;
  const normal = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return (
    normal(article).length >= 2 &&
    normal(p.path + " " + p.heading).includes(normal(article))
  );
}
type Gesture = {
  expected: string;
  selected: string;
  retained: string;
  event: { trusted: boolean; selection: string; inside: boolean } | null;
};
export function checkGesture(v: Gesture, previous?: string) {
  need(
    v.expected.trim() &&
      v.selected === v.expected &&
      previous !== v.selected &&
      v.retained === v.selected &&
      onSelection(v.event, v.selected),
    "未证实当前文章的独立选区、原生右键命中及选区保留",
  );
}
export function checkCleared(
  row: {
    before: string;
    after: string;
    collapsed: boolean;
    focused: boolean;
    trusted: boolean;
    hit: boolean;
  },
  previous: string,
) {
  need(
    !!previous &&
      (row.before === "" || row.before === previous) &&
      row.trusted &&
      row.hit &&
      row.focused &&
      row.collapsed &&
      row.after === "",
    "未确认正文获得焦点且旧选区已由用户点击清空",
  );
}
export type MenuItem = { layer: string; label: string; clickable: boolean };
export function checkMenu<T extends MenuItem>(items: T[]) {
  const matches = items.filter(
    (item) =>
      item.label === "Copy" ||
      (item.layer === "document" && item.label === "复制"),
  );
  assert.equal(
    matches.length,
    1,
    "#311 真实教程段落选区内右击，没有唯一的 Copy",
  );
  assert.ok(matches[0].clickable, "#311 Copy 被遮挡或不可用");
  return matches[0];
}
export function checkCopy(p: {
  cancelled: boolean;
  unchanged: boolean;
  first: string;
  second: string;
  firstCopied: string;
  firstPasted: string;
  firstDestination: string;
  destination: string;
  firstBlank: boolean;
  blank: boolean;
  clipboard: string;
  pasted: string;
}) {
  assert.equal(p.cancelled, true, "Esc 后菜单仍可见");
  assert.equal(p.unchanged, true, "取消操作改写了选区之外的剪贴板");
  assert.ok(
    p.first.trim() && p.second.trim() && p.first !== p.second,
    "第二次必须建立不同选区",
  );
  assert.ok(p.firstBlank && p.blank, "两次粘贴前均应有独立空白缓冲区");
  assert.match(p.firstDestination, /^Untitled-\d+$/);
  assert.match(p.destination, /^Untitled-\d+$/);
  assert.notEqual(
    p.firstDestination,
    p.destination,
    "两次粘贴不能复用同一编辑器",
  );
  assert.equal(p.firstCopied, p.first, "第一段复制不是当前选区");
  assert.equal(p.firstPasted, p.first, "第一段独立粘贴内容有误");
  assert.equal(p.clipboard, p.second, "系统剪贴板与当前选区不同");
  assert.equal(p.pasted, p.second, "粘贴到独立编辑器后内容有误");
}
