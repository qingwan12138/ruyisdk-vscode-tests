import { isDeepStrictEqual } from "node:util";
import fs from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import type { Tools } from "../target";
export const indexRevisions = {
  "before-editor": "9ed3ff5e7a05c435506d89b4ec25b4f718cbcd70",
  "editor-added": "290dcdbad3accdd8768bafa33dd40685a910bc43",
} as const;
export const profile = z.enum(["live", "editor-added", "before-editor"]);
export type Profile = z.infer<typeof profile>;

// Only the trusted launcher can select one of two public, immutable index commits.
// The live path never overrides Ruyi's normal update. No manifest is edited.
export function prepareComparison(t: Tools, mode: Profile) {
  if (mode === "live") return;
  const dir = join(t.dir, "official-index.git");
  assert.equal(process.env.P3_AUTHORED, "1");
  assert.equal(process.env.XDG_CONFIG_HOME, join(t.dir, "home", ".config"));
  const sha = indexRevisions[mode];
  t.run("git", ["init", "--bare", "--initial-branch=main", dir]);
  t.run("git", [
    "-C",
    dir,
    "fetch",
    "--no-tags",
    "https://github.com/ruyisdk/packages-index.git",
    sha + ":refs/heads/main",
  ]);
  assert.equal(
    t.run("git", ["-C", dir, "rev-parse", "HEAD"]).stdout.trim(),
    sha,
  );
  const dest = join(process.env.XDG_CONFIG_HOME!, "ruyi");
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(
    join(dest, "config.toml"),
    "[repo]\nremote = " + JSON.stringify(pathToFileURL(dir).href) + "\n",
    { flag: "wx" },
  );
}
export function comparisonIdentity(t: Tools, mode: Profile) {
  const dir = join(process.env.XDG_CACHE_HOME!, "ruyi", "repos", "ruyisdk");
  const revision = t.run("git", ["-C", dir, "rev-parse", "HEAD"]).stdout.trim();
  assert.match(revision, /^[a-f0-9]{40}$/);
  if (mode !== "live") assert.equal(revision, indexRevisions[mode]);
  return { mode, revision };
}
export function editorOnly(
  index: { name: string; category: string }[],
  s: any,
  categories: string[],
) {
  const missing = categories.filter((c) => c !== "editor").sort();
  return (
    categories.includes("editor") &&
    index.some((r) => r.category === "editor" && r.name === "ruyisdk-ide") &&
    isDeepStrictEqual(s.start.roots, missing) &&
    isDeepStrictEqual(s.restored.roots, missing)
  );
}
type Signal = {
  index: string;
  lane: string;
  status: string;
  editor: boolean;
  commit: string;
  run: string;
  revision?: string;
  passed: number;
  assertionCount: number;
};
export function controlAfter(results: Signal[]): Profile | null {
  const a = results.at(-2),
    b = results.at(-1);
  if (
    !a ||
    !b ||
    a.run === b.run ||
    a.index !== "live" ||
    a.commit !== b.commit ||
    !a.revision ||
    !b.revision ||
    ![a, b].every(
      (s) =>
        s.lane === "original" &&
        s.status === "failed" &&
        s.editor &&
        s.passed > 0 &&
        s.passed === s.assertionCount,
    )
  )
    return null;
  if (b.index === "live" && a.revision === b.revision) return "editor-added";
  if (b.index === "editor-added") return "before-editor";
  return null;
}
export function matchReports(rows: any[], editor: boolean) {
  const pattern = editor
    ? /ruyisdk-ide|\beditor\b.{0,28}(?:分类|组件|category|包管理)|(?:分类|category).{0,28}\beditor\b/i
    : /搜索|search|qemu/i;
  return [
    ...new Set<number>(
      rows
        .filter(
          (r) =>
            !r.pull_request &&
            Number.isSafeInteger(r.number) &&
            r.number > 0 &&
            pattern.test(r.title + " " + r.body),
        )
        .map((r) => r.number),
    ),
  ];
}
