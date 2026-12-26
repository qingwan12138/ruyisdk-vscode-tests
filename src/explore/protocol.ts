import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
export const policy = "p3.6-v1";
export const stable = "0.55.0",
  preview = "0.56.0-beta.20261217";
export const host = "1.149.0",
  originalHost = "1.134.0";
export const beta = "0.1.9-beta.1",
  base = "0.1.8";
const cancel = ["install.live", "cancel.click", "cancel.notice"];
const home = ["home.open", "selection.keep", "menu.copy", "paste.exact"];
export const recipes = {
  cancel: {
    id: "PKG-312",
    steps: cancel,
    checks: "真实传输中取消，检查通知和安装状态。遇到错误通知即终止。",
  },
  recover: {
    id: "P3-RECOVER",
    steps: [
      ...cancel,
      "process.stopped",
      "tree.absent",
      "sameVersion.retry",
      "installed.verify",
      "uninstall.verify",
    ],
    checks:
      "同一 HOME 停写、目录和进程退出、CLI 和树未安装、同版重试及清理。独立记录取消反馈。",
  },
  progress: {
    id: "SDK-DOWNLOAD",
    steps: ["install.live", "progress.compare", "installed.verify"],
    checks: "进度大小、通知、真实安装及树状态。不验证并发。",
  },
  busy: {
    id: "PKG-313",
    steps: ["install.live", "busy.check", "installed.verify"],
    checks: "下载中安装按钮和最终状态。",
  },
  board: {
    id: "P3-BOARD",
    steps: ["board.open", "selection.keep", "menu.copy", "paste.exact"],
    checks: "示例网页内选区、右键、自定义或宿主菜单和粘贴逐字一致。",
  },
  home: {
    id: "P3-HOME",
    steps: home,
    checks: "首页标题复制到独立编辑器并逐字对比。",
  },
  readonly: {
    id: "P3-READONLY",
    steps: ["home.open", "selection.keep", "menu.readonly", "dismiss.check"],
    checks: "首页禁止无效剪切粘贴，关闭菜单，内容未变。",
  },
  cards: {
    id: "P3-CARDS",
    steps: ["cards.open", "menu.absent", "cards.interact"],
    checks: "新闻卡片右键无多余操作，过滤开关仍可用。",
  },
  palette: {
    id: "SDK-308",
    steps: ["palette.open", "palette.filter"],
    checks: "以首页命令为对照，验证激活及停用 venv 命令在命令面板不可见。",
  },
  tuple: {
    id: "VENV-309",
    steps: ["toolchains.install", "tuple.control", "tuple.reject"],
    checks: "同一目标但不同名称的两条工具链在选择阶段互斥。",
  },
  shell: {
    id: "BUILD-307",
    steps: ["bash.isolate", "venv.activate", "build.verify"],
    checks: "无 bash、有 venv 的构建或明确依赖提示。",
  },
  local: {
    id: "PKG-310",
    steps: ["repo.control", "repo.blankUrl", "repo.check"],
    checks: "对比 CLI 与向导添加无 URL 的本地仓库。",
  },
  search: {
    id: "PKG-271",
    steps: ["packages.open", "search.qemu"],
    checks: "搜索 qemu，保留真实分类和搜索提示。",
  },
  boardTool: {
    id: "PKG-272",
    steps: ["packages.open", "search.wlink"],
    checks: "核对 wlink 在 board-util 的版本。",
  },
} as const;
export type Recipe = keyof typeof recipes;
export const names = Object.keys(recipes) as [Recipe, ...Recipe[]];
const schema = z.strictObject({
  recipe: z.enum(names),
  version: z
    .string()
    .regex(/^\d{1,3}\.\d{1,3}\.\d{1,4}(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/)
    .max(55),
  cli: z.enum([stable, preview]),
  host: z.enum([host, originalHost]),
  platform: z.literal("ubuntu-24.04"),
  backend: z.literal("real"),
  steps: z.array(z.string().max(50)).min(1).max(12),
});
export type Job = z.infer<typeof schema>;
export function decodeJob(raw: unknown): Job {
  const task = schema.parse(raw);
  if (!isDeepStrictEqual(task.steps, recipes[task.recipe].steps))
    throw Error("动作顺序或证据要求不匹配");
  return task;
}
export function makeJob(
  recipe: Recipe,
  version = beta,
  cli: string = stable,
  vscode: string = host,
) {
  return decodeJob({
    recipe,
    version,
    cli,
    host: vscode,
    backend: "real",
    platform: "ubuntu-24.04",
    steps: recipes[recipe].steps,
  });
}
