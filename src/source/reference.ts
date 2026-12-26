import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { sha } from "../planner/input";
import { judgeRelease, i18nDefects } from "./contracts";

// Do not execute arbitrary checkouts, tags, Issue attachments or model-selected paths.
export const revisions = {
  base: "637f0c13f4f08d450726d5787195c47f818fcb01",
  target: "b4c2e41986f11ec2824f10dd62154e07a3a31f66",
};
export const blobs: Record<string, string> = {};
const cache = new Map<string, string>();
const pinnedFiles = [
  "package.json",
  "package-lock.json",
  "CONTRIBUTING.md",
  "CONTRIBUTING.zh.md",
  "esbuild.js",
  "eslint.config.mjs",
  "tools/sync-l10n.js",
  "l10n/bundle.l10n.json",
  "l10n/bundle.l10n.zh-cn.json",
  "src/common/helpers.ts",
  "src/common/format.helper.ts",
  "src/common/curl.helper.ts",
  "src/news/news.helper.ts",
  "src/news/news.service.ts",
  "src/news/news-webview.provider.ts",
  "src/news/news-reader.view.ts",
  "src/board-docs/board-docs-webview.provider.ts",
  "src/home/home-webview.provider.ts",
  "src/build/build.service.ts",
  "src/ruyi/index.ts",
  "src/setup/manage.service.ts",
  "src/setup/manage.command.ts",
  "src/setup/setup.command.ts",
  "src/setup/setup.helper.ts",
  "src/common/notification.helper.ts",
  "src/venv/create.command.ts",
  "src/venv/venv.service.ts",
  "src/venv/clean.command.ts",
  "src/venv/venv.helper.ts",
  "src/venv/profile.helper.ts",
  "src/venv/emulator.helper.ts",
  "src/venv/sysroot.helper.ts",
  "src/packages/install.command.ts",
  "src/packages/package-tree.provider.ts",
  "src/packages/package.service.ts",
  "src/packages/extract.command.ts",
  "src/packages/refresh.command.ts",
];
export function source(
  filename: string,
  revision: keyof typeof revisions = "target",
) {
  if (!pinnedFiles.includes(filename)) throw Error("文件未经审核");
  const ref = revisions[revision] + ":" + filename;
  if (!cache.has(ref)) {
    const s = execFileSync(
      "git",
      [
        "--no-replace-objects",
        "-C",
        resolve(__dirname, "../../.cache/p3-upstream.git"),
        "cat-file",
        "blob",
        ref,
      ],
      {
        windowsHide: true,
        encoding: "utf8",
        maxBuffer: 4 * 1024 * 1024,
        timeout: 15000,
        // The desktop host can drop an empty GIT_CONFIG_VALUE_n without dropping
        // its count. A read of pinned local blobs needs no user Git settings.
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
          GIT_CONFIG_COUNT: "0",
          GIT_TERMINAL_PROMPT: "0",
          GIT_NO_LAZY_FETCH: "1",
        },
      },
    );
    cache.set(ref, s);
    blobs[ref] = sha(s);
  }
  return cache.get(ref)!;
}
export function release(a: Record<string, unknown>) {
  const pkg = JSON.parse(source("package.json")),
    lock = JSON.parse(source("package-lock.json"));
  a.before = JSON.parse(source("package.json", "base")).version;
  a.after = pkg.version;
  a.engines = pkg.engines;
  a.locked = lock.packages["node_modules/@vscode/test-electron"].version;
  assert.equal(a.before, "0.1.8");
  judgeRelease(pkg, lock);
  const bundle = source("esbuild.js");
  for (const rule of [/format: 'cjs'/, /platform: 'node'/, /target: 'node18'/])
    assert.match(bundle, rule);
  const docs = ["CONTRIBUTING.md", "CONTRIBUTING.zh.md"];
  for (const file of docs) {
    const s = source(file);
    for (const term of [
      ">= 22.12.0",
      ">= 1.88.0",
      "@vscode/test-electron",
      "CommonJS",
      "tools/",
      "tools/sync-l10n.js",
      "Node18",
      "ESLint",
      "out/test/",
    ])
      assert.ok(s.includes(term), file + " 缺 " + term);
    assert.match(
      s,
      /Node\.js [^\n]*(?:development|开发)[^\n]*(?:1\.88\.0)[^\n]*Node 18/,
    );
  }
  a.docs = docs;
}
export function lint(a: Record<string, unknown>) {
  const file = "eslint.config.mjs";
  const old = source(file, "base"),
    updated = source(file);
  const pattern =
    /  \{\n    files: \['tools\/\*\.js'\],\n    languageOptions: \{ globals: globals\.node \},\n    rules: \{ '@typescript-eslint\/no-require-imports': 'off' \},\n  \},\n/g;
  a.exceptions = updated.match(pattern);
  assert.match(updated, /import globals from 'globals'/);
  assert.equal(updated.match(pattern)?.length, 1);
  assert.equal(
    updated.replace(pattern, ""),
    old,
    "删除工具专属段后配置须与基线一致",
  );
  const script = source("tools/sync-l10n.js");
  for (const term of [
    "#!/usr/bin/env node",
    "require('node:fs')",
    "__dirname",
    "process.",
  ])
    assert.ok(script.includes(term));
}
export function translations(a: Record<string, unknown>) {
  const read = (lang: string, rev: "base" | "target") =>
    JSON.parse(source("l10n/bundle.l10n" + lang + ".json", rev)) as Record<
      string,
      string
    >;
  const en = read("", "target"),
    zh = read(".zh-cn", "target");
  const diff = (
    before: Record<string, string>,
    after: Record<string, string>,
  ) => ({
    added: Object.keys(after)
      .filter((k) => !(k in before))
      .sort(),
    removed: Object.keys(before)
      .filter((k) => !(k in after))
      .sort(),
    updated: Object.keys(before)
      .filter((k) => k in after && before[k] !== after[k])
      .sort(),
  });
  const english = diff(read("", "base"), en),
    chinese = diff(read(".zh-cn", "base"), zh);
  a.total = Object.keys(en).length;
  a.english = english;
  a.chinese = chinese;
  const defects = i18nDefects(en, zh);
  a.defects = defects;
  a.toReview = Object.fromEntries(
    [
      ...new Set([...english.added, ...english.updated, ...chinese.updated]),
    ].map((k) => [k, zh[k]]),
  );
  assert.deepEqual(defects, []);
  assert.deepEqual(english.added, chinese.added);
  assert.deepEqual(english.removed, chinese.removed);
  for (const [prefix, expected] of [
    [
      "No toolchains provide required quirks",
      /当前主机.*工具链.*\{0\}.*quirks/,
    ],
    [
      "Cannot remove {0} as a virtual environment",
      /\{0}.*工作区内.*不得包含工作区文件夹.*bin\/ruyi-activate.*文件/,
    ],
    ["Failed to {1} Ruyi using {0}", /使用 \{0}.*Ruyi.*\{1}.*均失败.*\n\{2}/],
    ["Search results for", /搜索 "\{0}" 的结果/],
  ] as const) {
    const keys = Object.keys(en).filter((k) => k.startsWith(prefix));
    assert.equal(keys.length, 1, prefix);
    assert.match(zh[keys[0]], expected);
  }
}
