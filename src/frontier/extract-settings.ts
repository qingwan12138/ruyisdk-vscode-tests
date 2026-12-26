import { createHash } from "node:crypto";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { parseTree, type ParseError } from "jsonc-parser";
import { need } from "../reach/judge";

const key = "workbench.hover.delay";
export const linuxHoverDelay = 500;

// Extract only the applicable scalar. Keep no raw settings, paths, tokens or
// other configuration in the report. Reject duplicate or nested alternatives.
export function hoverFile(bytes?: Buffer) {
  if (!bytes) return { exists: false, value: null, sha256: null };
  const errors: ParseError[] = [];
  const tree = parseTree(
    bytes.toString("utf8").replace(/^\uFEFF/, ""),
    errors,
    { allowTrailingComma: true },
  );
  need(tree?.type === "object" && !errors.length, "无法可靠解析悬停配置");
  const properties = tree.children ?? [];
  need(
    !properties.some((x) =>
      ["workbench", "workbench.hover"].includes(x.children?.[0].value),
    ),
    "不接受含糊的嵌套悬停设置",
  );
  const values = properties
    .filter((x) => x.children?.[0].value === key)
    .map((x) => x.children?.[1].value);
  need(
    values.length <= 1 &&
      values.every((n) => Number.isSafeInteger(n) && n >= 0),
    "悬停设置重复或类型不符",
  );
  return {
    exists: true,
    value: (values[0] ?? null) as number | null,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

function read(path: string) {
  const s = fs.lstatSync(path, { throwIfNoEntry: false });
  if (!s) return hoverFile();
  need(
    s.isFile() &&
      s.nlink === 1 &&
      s.uid === process.getuid?.() &&
      s.size <= 1024 * 1024 &&
      fs.realpathSync(path) === path,
    "拒绝非独立设置文件",
  );
  return hoverFile(fs.readFileSync(path));
}

export function hoverSettings(cfg: {
  workspace: string;
  profile: string;
  settings: Record<string, unknown>;
}) {
  const root = dirname(cfg.workspace);
  need(
    process.platform === "linux" &&
      /^\/tmp\/p0-[\w-]+$/.test(root) &&
      process.env.HOME === join(root, "home") &&
      cfg.profile === join(root, "settings") &&
      fs.realpathSync(cfg.workspace) === cfg.workspace &&
      fs.realpathSync(cfg.profile) === cfg.profile,
    "仅允许读取本次隔离宿主与工作区配置",
  );
  const folder = join(cfg.workspace, ".vscode");
  const entry = fs.lstatSync(folder, { throwIfNoEntry: false });
  need(
    !entry || (entry.isDirectory() && fs.realpathSync(folder) === folder),
    "拒绝链接工作区配置目录",
  );
  const user = read(join(cfg.profile, "User/settings.json"));
  const workspace = read(join(folder, "settings.json"));
  const requested = cfg.settings[key];
  need(
    typeof requested === "number" &&
      Number.isSafeInteger(requested) &&
      requested >= 0,
    "未指定独立悬停延迟",
  );
  const scope =
    workspace.value !== null
      ? "workspace"
      : user.value !== null
        ? "user"
        : "default";
  return {
    key,
    requested,
    user,
    workspace,
    scope,
    effective: workspace.value ?? user.value ?? linuxHoverDelay,
  };
}

export function verifyHoverSettings(h: ReturnType<typeof hoverSettings>) {
  need(
    h.key === key &&
      h.requested === linuxHoverDelay &&
      h.user.exists &&
      h.user.value === linuxHoverDelay &&
      h.scope === "user" &&
      h.workspace.value === null &&
      h.effective === linuxHoverDelay &&
      !!h.user.sha256 &&
      /^[a-f0-9]{64}$/.test(h.user.sha256) &&
      (h.workspace.exists
        ? !!h.workspace.sha256 && /^[a-f0-9]{64}$/.test(h.workspace.sha256)
        : h.workspace.sha256 === null),
    "未证明 S048 独立用户设置实际采用 Linux 默认 500 ms，或工作区覆盖了该设置",
  );
}
