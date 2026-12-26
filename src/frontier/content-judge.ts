import { isDeepStrictEqual as same } from "node:util";

const text = "document A";
export const invalidEvents = [
  ["whitespace", { selection: " \n\t", x: 24, y: 18 }],
  ["empty", { selection: "", x: 24, y: 18 }],
  ["no-selection", { x: 24, y: 18 }],
  ["not-text", { selection: 23, x: 24, y: 18 }],
  ["no-x", { selection: text, y: 18 }],
  ["no-y", { selection: text, x: 24 }],
  ["nan-x", { selection: text, x: NaN, y: 18 }],
  ["plus-infinity-y", { selection: text, x: 24, y: Infinity }],
  ["minus-infinity-x", { selection: text, x: -Infinity, y: 18 }],
] as const;

export function menuFaults(
  rows: {
    name: string;
    opened: boolean;
    visible: boolean;
    writes: number;
    transfers: number;
  }[],
) {
  const faults: string[] = [];
  if (
    !same(
      rows.map((r) => r.name),
      invalidEvents.map(([name]) => name),
    )
  )
    faults.push("无效选区样本不全");
  for (const r of rows) {
    if (!r.opened || r.visible)
      faults.push(r.name + " 先前菜单未正确打开或隐藏");
    if (r.writes !== 0 || r.transfers !== 0)
      faults.push(r.name + " 意外触发复制或助手");
  }
  return faults;
}
export function windowFaults(r: {
  before: boolean;
  after: boolean;
  copied: string[];
  helpers: string[];
}) {
  const faults: string[] = [];
  if (!r.before || !r.after || !same(r.copied, [text]))
    faults.push("无关窗口影响了当前文档的选区");
  if (!same(r.helpers, [])) faults.push("无关窗口触发了助手记录替身");
  return faults;
}
export function routeFaults(
  rows: { step: string; helpers: string[]; copied: string[] }[],
) {
  const faults: string[] = [];
  if (
    !same(
      rows.map((r) => r.step),
      ["normal", "missing", "not-text", "unknown", "copy"],
    )
  )
    faults.push("助手分流样本不全");
  for (const { step, copied, helpers } of rows) {
    if (!same(helpers, step === "normal" ? ["fixture:document"] : []))
      faults.push(step + " 助手调用次数或地址不符");
    if (!same(copied, step === "copy" ? [text] : []))
      faults.push(step + " 写入内容或次数不符");
  }
  return faults;
}
export function recoveryFaults(r: {
  locale: string;
  entry: string;
  saved: string;
  restored: string;
  writes: string[];
  errors: string[];
  firstErrors: number;
  menus: boolean[];
}) {
  const faults: string[] = [];
  const title = r.entry + " " + r.locale;
  const expected =
    r.locale === "zh-cn"
      ? "复制文本失败：EACCES fixture clipboard"
      : "Failed to copy text: EACCES fixture clipboard";
  if (!same(r.menus, [true, true]) || !same(r.writes, ["first", "second"]))
    faults.push(title + " 未按新选区重试");
  if (r.saved !== "original" || r.restored !== "second")
    faults.push(title + " 首次覆盖剪贴板或恢复失败");
  if (
    !["en", "zh-cn"].includes(r.locale) ||
    r.firstErrors !== 1 ||
    !same(r.errors, [expected])
  )
    faults.push(title + " 本地化错误或次数不符");
  return faults;
}
