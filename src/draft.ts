import { existsSync, writeFileSync } from "node:fs";
import { join, dirname, basename } from "node:path";

interface Failure {
  id: string;
  status: string;
  steps: string;
  expected: string;
  error?: string;
  screenshot?: string;
}
interface Report {
  backend: string;
  platform: string;
  mode: string;
  version?: string;
  source: string;
  expectedCode: string;
  ruyi?: { version: string };
  fixture?: string;
}
export function draft(
  dir: string,
  file: string,
  r: Report,
  c: Failure,
  url: string,
) {
  if (c.status !== "failed" || !/^([A-Z0-9]+-)*[A-Z0-9]+$/.test(c.id)) return;
  const folder = dirname(join(dir, file));
  const image = c.screenshot;
  const picture =
    image &&
    basename(image) === image &&
    /^[\w.-]+\.png$/i.test(image) &&
    existsSync(join(folder, image))
      ? "![失败现场](" + image + ")"
      : "未找到截图，请核对原始日志。";

  const body = formatDraft(r, c, url, picture);
  writeFileSync(join(folder, "draft-" + c.id + ".md"), body + "\n");
}
export function formatDraft(
  r: Report,
  c: Failure,
  url: string,
  picture: string,
  analysis = "",
  comparison: string[] = [],
) {
  const ext = /^[a-f0-9]{40}$/.test(r.source)
    ? "[" +
      r.source.slice(0, 7) +
      "](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/" +
      r.source +
      ")"
    : (r.version ?? r.source);
  const cli = r.backend === "real" ? (r.ruyi?.version ?? "未知") : "模拟 CLI";
  const steps = c.steps
    .split(/[；。\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const error = (c.error ?? "未记录断言详情")
    .split(/\r?\n/)
    .slice(0, 8)
    .join("\n")
    .replaceAll("\`\`\`", "'''");
  return [
    "## 问题描述",
    "使用 RuyiSDK VS Code 插件执行 " +
      c.id +
      " 时，" +
      (c.id === "SDK-DOWNLOAD"
        ? "安装软件包时的下载进度与预期不符。"
        : error.split("\n")[0]),
    "## 测试环境",
    [
      "| 项目 | 版本 |",
      "|---|---|",
      "| 操作系统 | " + r.platform + " |",
      "| VS Code | " + r.expectedCode + " |",
      "| Ruyi | " + cli + " |",
      "| RuyiSDK VS Code Extension | " + ext + " |",
    ].join("\n"),
    "## 复现步骤",
    [
      "安装上述插件并配置" +
        (r.backend === "real"
          ? " Ruyi " + cli + " 的可执行路径。"
          : "模拟 CLI。"),
      ...steps,
    ]
      .map((t, i) => i + 1 + ". " + t)
      .join("\n"),
    "## 预期结果",
    c.expected,
    "## 实际结果",
    "~~~text\n" + error.replaceAll("~~~", "---") + "\n~~~",
    "## 对照测试与初步分析",
    [
      "| 插件版本 | Ruyi 版本 | 用例 | 实际结果 |",
      "|---|---|---|---|",
      "| " + ext + " | " + cli + " | " + c.id + " | 断言失败 |",
      ...comparison,
    ].join("\n"),
    analysis,
    "[Actions 运行记录](" + url + ")",
    "## 测试截图",
    "### " + ext + " + " + cli,
    picture || "未采集到截图。",
  ]
    .filter(Boolean)
    .join("\n\n");
}
