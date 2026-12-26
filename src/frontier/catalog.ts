import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// This file is also read by the matrix selector before npm install.
// Only literal, reviewed identifiers can select a runner or test group.
export const schema: Record<string, string[]> = {
  S001: [""],
  S007: ["en", "zh", "base-en", "base-zh"],
  S008: [""],
  S010: [""],
  S011: [""],
  S012: [""],
  S016: [""],
  S018: [""],
  S019: ["linux", "mac"],
  S020: [""],
  S023: ["bash", "sh"],
  S024: [""],
  S025: [""],
  S037: [""],
  S048: [""],
  S049: [""],
  S050: [""],
  S051: ["en", "zh"],
  S053: [""],
  S074: [""],
  S075: [""],
  S077: [""],
  S078: [""],
  S079: [""],
  S081: [""],
};
const previewPair = ["S023-sh-preview", "S023-bash-preview"];
export const followups = [
  "S079-active",
  "S079-base-active",
  "X001",
  "S077-link",
  "S078-swap",
  "S053-real",
  "S024-shell",
  "S024-diagnostic",
  "S024-base-diagnostic",
  "S043-index",
  "S011-article",
  "S017-edge",
  "S039-finish",
  "S039-cancel",
  ...previewPair,
];
export function cliVersion(key: string) {
  if (key === "S053-real") return "0.54.0";
  return previewPair.includes(key) ? "0.56.0-beta.20261217" : "0.55.0";
}
export const variants = Object.entries(schema).flatMap(([id, parts]) =>
  parts.map((p) => (p ? id + "-" + p : id)),
);
const controls = new Set(["S010", "S011", "S012", "S018", "S024", "S053"]);
const cache = new Map<string, ReturnType<typeof parse>>();
function parse(key: string) {
  assert.ok(
    variants.includes(key) || followups.includes(key),
    "只允许预审的单项测试变体",
  );
  const id = key.slice(0, 4);
  const md = readFileSync(
    id === "X001"
      ? "docs/p3-6/frontier/continuity.md"
      : "docs/p3-2/0.1.9-beta.1/scenarios.md",
    "utf8",
  ).replaceAll("\r\n", "\n");
  const record = md
    .split("### " + id + "\n")[1]
    .split("\n### ")[0]
    .trim();
  const field = (name: string) =>
    record
      .split("\n")
      .find((l) => l.startsWith("- " + name + "　"))!
      .split("　")
      .slice(1)
      .join("　");
  const title = record.split("\n")[0].replaceAll("**", "");
  const risk = md
    .split("\n")
    .find((x) => x.startsWith("|[" + id + "]"))!
    .split("|")[3];
  const digest = createHash("sha256").update(record).digest("hex");
  return {
    key,
    id,
    title,
    risk,
    preconditions: field("前提"),
    steps: field("步骤").split(" → "),
    checks: field("预期"),
    proof: field("需采集"),
    digest,
    layer: controls.has(key) ? "source-controlled" : "ui-real",
    version: key.includes("-base-") ? "0.1.8" : "0.1.9-beta.1",
    locale: key.endsWith("-zh") ? "zh-cn" : "en",
    platform: key === "S019-mac" ? "darwin" : "linux",
    shell: key === "S023-sh" || key === "S023-sh-preview" ? "sh" : "bash",
    minimum: id === "S001",
    recordVideo: ["S016", "S017", "S049"].includes(id),
  };
}
export type Front = ReturnType<typeof parse>;
export function details(key: string) {
  if (!cache.has(key)) cache.set(key, parse(key));
  return cache.get(key)!;
}
export function selection(spec: string) {
  const keys = spec.split(",");
  assert.ok(
    keys.length === new Set(keys).size &&
      keys.length <= variants.length &&
      keys.every((k) => variants.includes(k) || followups.includes(k)),
    "只接受互不重复的定向编号",
  );
  const groups = new Map<string, string[]>();
  for (const k of keys) {
    const d = details(k);
    const group = d.layer === "source-controlled" ? "controls" : k;
    groups.set(group, [...(groups.get(group) ?? []), k]);
  }
  return [...groups].map(([name, group]) => ({
    name,
    keys: group.join(","),
    runner: name === "S019-mac" ? "macos-15" : "ubuntu-24.04",
    video: details(group[0]).recordVideo,
  }));
}
type Options = {
  case?: string;
  version?: string;
  backend: string;
  "ruyi-version"?: string;
  commit?: string;
  module?: string;
  vsix?: string;
};
export function validateUI(
  mode: string,
  o: Options,
  key: string | undefined,
  conflict: boolean,
) {
  if (key === undefined && !o.case?.startsWith("P3-FRONT-")) return;
  assert.ok(
    key && !conflict && mode === "ui" && !o.commit && !o.vsix && !o.module,
    "只允许单条真实 UI 入口",
  );
  const d = details(key);
  assert.deepEqual(
    [d.layer, o.backend, o.case, o.version, o["ruyi-version"]],
    ["ui-real", "real", "P3-FRONT-" + d.id, d.version, cliVersion(key)],
  );
  return { id: o.case!, steps: d.steps, checks: d.checks, task: d };
}
