import { isDeepStrictEqual as same } from "node:util";
import { host } from "../explore/protocol";
import { recoveryFaults } from "./content-judge";
export const languages = ["en", "zh-cn"] as const;
export const entries = ["board", "home", "news"] as const;
export type Language = (typeof languages)[number];
export type Entry = (typeof entries)[number];
export type Snapshot = {
  marker: string;
  messages: string[];
  file: string;
  sha256: string;
};
export type MarkerTrial = {
  locale: Language;
  entry: Entry;
  marker: string;
  language: string;
  version: string;
  trial: Parameters<typeof recoveryFaults>[0] & {
    proof: { panel: string; script: string };
  };
  sent: string[];
  before: Snapshot;
  after: Snapshot;
};
const panels = {
  board: "ruyiBoardDocs",
  home: "ruyiHome",
  news: "ruyiNewsReader",
};
const digest = /^[0-9a-f]{64}$/;

export function judgeNotice(row: MarkerTrial) {
  const {
    locale,
    entry,
    marker,
    language,
    version,
    trial,
    sent,
    before,
    after,
  } = row;
  const faults = recoveryFaults(trial);
  const gaps: string[] = [];
  if (
    language !== locale ||
    version !== host ||
    entry !== trial.entry ||
    locale !== trial.locale ||
    panels[entry] !== trial.proof.panel ||
    !digest.test(trial.proof.script)
  )
    gaps.push("实际宿主、语言、入口或源码记录不匹配");
  if (!same(sent, trial.errors)) gaps.push("转呈内容或次数与受控处理器不一致");
  if (
    !marker.startsWith("S018 " + locale + " " + entry) ||
    before.marker !== marker ||
    after.marker !== marker
  )
    gaps.push("截图未命中本轮宿主标记");
  if (
    before.messages.length ||
    !same(after.messages, sent) ||
    after.messages.length !== 1
  )
    gaps.push("未确认空白基线和唯一可见的原文通知");
  if (
    !digest.test(before.sha256) ||
    !digest.test(after.sha256) ||
    before.sha256 === after.sha256 ||
    before.file === after.file ||
    !before.file.endsWith(".png") ||
    !after.file.endsWith(".png")
  )
    gaps.push("前后截图无效或相同");
  return {
    status: faults.length ? "failed" : gaps.length ? "blocked" : "passed",
    faults,
    gaps,
  };
}

export function inspectBatch(rows: MarkerTrial[], failures: string[] = []) {
  const decisions = rows.map(judgeNotice);
  const gaps = [...failures];
  const required = languages
    .flatMap((lang) => entries.map((entry) => lang + "/" + entry))
    .sort();
  if (!same(required, rows.map((row) => row.locale + "/" + row.entry).sort()))
    gaps.push("每个入口和语言必须各有一条独立记录");
  const images = rows.flatMap((row) => [row.before, row.after]);
  for (const key of ["file", "sha256"] as const)
    if (new Set(images.map((x) => x[key])).size !== images.length)
      gaps.push("截图复用 " + key);
  const passed = decisions.filter((x) => x.status === "passed").length;
  const failed = decisions.filter((x) => x.status === "failed").length;
  const blocked = decisions.filter((x) => x.status === "blocked").length;
  return {
    status: failed ? "failed" : blocked || gaps.length ? "blocked" : "passed",
    counts: {
      expected: required.length,
      recorded: rows.length,
      passed,
      failed,
      blocked,
      missing: required.filter(
        (x) => !rows.some((r) => x === r.locale + "/" + r.entry),
      ).length,
    },
    gaps,
    rows: rows.map((row, i) => ({ ...row, ...decisions[i] })),
  };
}
