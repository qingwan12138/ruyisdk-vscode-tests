import { need } from "../reach/judge";

// Titles pinned in package.nls{,.zh-cn}.json at both 637f0c1 and b4c2e41.
// Never infer the expected visibility from the installed extension's menu rules.
export const contexts = ["empty", "repo", "pkg", "venv"] as const;
export type Context = (typeof contexts)[number];
export type Palette = Record<
  Context,
  Array<{ title: string; text: string; complete?: boolean }>
>;
export function commands(locale: "en" | "zh-cn") {
  const text =
    locale === "en"
      ? [
          "Copy Package ID",
          "Remove a Venv",
          "Set Repository Priority",
          "Disable Repository",
          "Enable Repository",
          "Remove Repository",
          "Manage Repositories",
          "Show Home Page",
        ]
      : [
          "复制包 ID",
          "删除虚拟环境",
          "设置仓库优先级",
          "禁用仓库",
          "启用仓库",
          "删除仓库",
          "管理仓库",
          "显示首页",
        ];
  return text.map((t) => "RuyiSDK: " + t);
}
export function inspectPalette(title: string, text: string, complete = false) {
  const rows = text
    .split("\n")
    .map((r) => r.trim().replace(/^RuyiSDK[:：]\s*/, "RuyiSDK: "));
  const hits = rows.filter((r) => r === title).length;
  const empty = rows.some((r) =>
    /^(?:No matching commands|No results(?: found)?|(?:未找到|没有|无)(?:匹配的?)?(?:命令|结果))[.。]?$/i.test(
      r,
    ),
  );
  if (hits === 1 && !empty) return true;
  // VS Code may return only fuzzy suggestions. Absence requires the entire
  // filtered list (no unrendered rows) or an explicit no-results message.
  if (
    !hits &&
    (empty || (complete && rows.some((r) => r.startsWith("RuyiSDK: "))))
  )
    return false;
  return undefined;
}
export function paletteFaults(
  p: Palette,
  locale: "en" | "zh-cn",
  baseline: boolean,
) {
  const titles = commands(locale),
    errors: string[] = [];
  for (const k of contexts) {
    const rows = p[k];
    need(rows?.length === titles.length, "未完成整组命令检索 " + k);
    titles.forEach((t, i) => {
      const entry = rows[i];
      need(entry?.title === t, "检索命令或语言不匹配 " + k + " " + t);
      const hit = inspectPalette(t, entry.text, entry.complete);
      need(
        hit !== undefined,
        "未观察到完整命令或明确的无结果提示 " + k + " " + t,
      );
      if (hit !== (baseline || i >= 6))
        errors.push(k + " " + t + (hit ? " 意外可见" : " 无法检索"));
    });
  }
  return errors;
}
export type RepoProof = {
  active: boolean;
  choices: string[];
  priorityCancelled: boolean;
  unchanged: boolean;
};
export function repoFaults(p: RepoProof) {
  const faults: string[] = [];
  for (const label of [
    "Remove",
    "Set Priority",
    p.active ? "Disable" : "Enable",
  ])
    if (p.choices.filter((c) => c === label).length !== 1)
      faults.push("缺少唯一可用的 " + label);
  if (p.choices.includes(p.active ? "Enable" : "Disable"))
    faults.push("启用状态与可用操作不匹配");
  if (!p.priorityCancelled) faults.push("未能进入并取消优先级编辑");
  if (!p.unchanged) faults.push("退出仓库管理后配置有变");
  return faults;
}
export function menuFaults(p: {
  pkg: string;
  version: string;
  clipboard: string;
  copied: boolean;
  cancel: boolean;
  unchanged: boolean;
  seed: boolean;
  mutations: string[][];
}) {
  const errors: string[] = [];
  if (!p.copied || p.clipboard !== p.pkg + "(" + p.version + ")")
    errors.push("复制入口或剪贴板内容与 CLI 选定版本不符");
  if (!p.cancel) errors.push("未能从环境节点进入清理并取消");
  if (!p.seed) errors.push("取消后真实 seed 环境丢失或内容变化");
  if (!p.unchanged || p.mutations.length)
    errors.push("操作后配置或写入记录有变化");
  return errors;
}
