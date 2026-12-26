import { createHash } from "node:crypto";
import fs from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { key } from "../p3";
import { tag } from "../target";

export const sha = (data: string) =>
  createHash("sha256").update(data).digest("hex");
const commit = z.string().regex(/^[0-9a-f]{40}$/);
const identity = z.string().regex(/^[0-9a-f]{64}$/);
const version = z.string().regex(tag).max(80);
const change = z.object({
  id: z.string().regex(/^C[1-9]\d*$/),
  path: z.string().min(1).max(400),
  patch: z.string().min(1),
  binary: z.boolean(),
  truncated: z.literal(false),
});
const format = z.object({
  schemaVersion: z.literal(1),
  repo: z.literal("ruyisdk/ruyisdk-vscode-extension"),
  id: identity,
  version,
  baseline: version,
  cli: version,
  notes: z.string().trim().min(1),
  complete: z.literal(true),
  warnings: z.array(z.unknown()).length(0),
  assets: z
    .array(
      z.object({
        name: z.string().endsWith(".vsix"),
        digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
      }),
    )
    .length(1),
  diff: z.object({
    base: commit,
    target: commit,
    changes: z.array(change).min(1),
  }),
  previous: version.optional(),
  incremental: z.object({ base: commit }).optional(),
});

export function readJson(file: string) {
  if (fs.statSync(file).size > 16 * 1024 * 1024)
    throw Error("输入文件超过 16 MiB");
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch {
    throw Error("输入不是有效的 JSON");
  }
}
export function fromCursor(from: string, to: string, cli: string) {
  if (![from, to, cli].every((s) => version.safeParse(s).success))
    throw Error("输入版本不合法");
  const cursor = z
    .object({
      from: z.literal(from),
      cli: z.literal(cli),
      completed: z.record(z.string(), identity),
    })
    .parse(
      readJson(join("reports", "p3", "cursor-" + from + "-" + cli + ".json")),
    );
  const id = cursor.completed[to];
  if (!id) throw Error("未发现指定版本，请先执行 p3:discover");
  return join("reports", "p3", id, "changes.json");
}

// Block common accidental credentials. Only public release data is in scope.
export function checkText(text: string) {
  if (
    /(?:gh[pousr]_|github_pat_|sk-(?:proj-|svcacct-)?)[A-Za-z0-9_-]{20,}|-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|Bearer\s+[\w.-]{12,}|(?:AKIA|ASIA)[A-Z0-9]{16}|(?<![\w./-])\/(?:Users|home)\/[^\\/\s"]+\/|[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"]+[\\/]/i.test(
      text,
    )
  )
    throw Error("检测到疑似敏感内容，停止处理");
}
export function releaseInput(raw: unknown) {
  const s = format.safeParse(raw);
  if (!s.success)
    throw Error("输入不是完整的公开插件变更清单，请检查来源、截断和下载摘要");
  const {
    repo,
    baseline,
    version,
    cli,
    assets,
    diff,
    notes,
    id,
    incremental,
    previous,
  } = s.data;
  const { base, target, changes } = diff,
    vsix = assets[0].digest;
  if (
    key(base, target, vsix, cli, "v2", incremental?.base) !== id ||
    !!incremental !== !!previous ||
    base === target ||
    baseline === version
  )
    throw Error("来源标识与提交、资产或版本不一致，请重新采集");
  const files = new Set<string>();
  for (const [i, c] of changes.entries()) {
    if (
      c.id !== "C" + (i + 1) ||
      files.has(c.path) ||
      /^(?:[a-z]:|\/)|\\|(?:^|\/)\.\.?(?:\/|$)|[\x00-\x1f]/i.test(c.path)
    )
      throw Error("差异编号或路径有误");
    files.add(c.path);
  }
  // No arbitrary metadata, pull request comments, local working tree or test data.
  const data = {
    repo,
    baseline,
    version,
    cli,
    base,
    target,
    vsix,
    notes,
    changes: changes
      .filter((c) => !c.binary)
      .map(({ id, path, patch }) => ({ id, path, patch })),
  };
  if (!data.changes.length) throw Error("没有可规划的文本差异");
  checkText(JSON.stringify(data));
  return {
    id,
    data,
    omitted: changes
      .filter((c) => c.binary)
      .map(({ id, path }) => ({ id, path })),
  };
}
export type ReleaseInput = ReturnType<typeof releaseInput>;
