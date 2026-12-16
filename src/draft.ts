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
  const title =
    c.id === "SDK-DOWNLOAD"
      ? "安装软件包时的下载进度与预期不符"
      : c.expected + "（断言未满足）";
  const body = [
    "## 问题描述",
    title,
    "## 测试环境",
    "- " + r.platform + " · VS Code " + r.expectedCode + " · " + r.mode,
    "- 插件 " + (r.version ?? "未知") + " · " + r.source,
    "- " +
      (r.backend === "real"
        ? "真实 Ruyi " + (r.ruyi?.version ?? "未知")
        : "模拟 CLI · " + r.fixture),
    "## 复现步骤",
    c.steps,
    "## 期望结果",
    c.expected,
    "## 实际结果",
    (c.error ?? "需补充实际结果")
      .split(/\r?\n/)
      .slice(0, 8)
      .map((line) => "    " + line)
      .join("\n"),
    picture,
    "[Actions 运行记录](" + url + ")",
  ].join("\n\n");
  writeFileSync(join(folder, "draft-" + c.id + ".md"), body + "\n");
}
