import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const repo = "qingwan12138/ruyisdk-vscode-tests";
const assets =
  /^https:\/\/github\.com\/user-attachments\/assets\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

// Only strip the project's single preview notice. Never silently discard other text.
export function prepareIssue(
  title: string,
  markdown: string,
  expectedImages: number,
) {
  const body = markdown
    .replaceAll("\r\n", "\n")
    .replace(/^> 此处仅在测试仓库预览 Issue 正文及图片。[^\n]*\n\n/, "")
    .trim();
  if (
    !title.trim() ||
    /[\r\n]/.test(title) ||
    !body.startsWith("## 问题描述\n") ||
    !body.slice("## 问题描述".length).trim()
  )
    throw Error("请核对标题和问题描述");
  if (!Number.isSafeInteger(expectedImages) || expectedImages < 0)
    throw Error("图片数量无效");
  if (
    /测试仓库预览|证据归档|ruyisdk-vscode-tests\/issues\/|file:\/\/|\b[a-z]:[\\/]|(?:^|[\s(])(?:\.\.?\/|\/home\/|\/Users\/|\/tmp\/|reports\/)|Uploading .+…|<img\b/im.test(
      title + "\n" + body,
    )
  )
    throw Error("存在预览说明、本地路径或未支持的附件格式");
  const links = Array.from(
    body.matchAll(/!\[[^\]\n]*\]\(([^)\n]+)\)/g),
    (m) => m[1],
  );
  if (
    links.length !== expectedImages ||
    body.split("![").length - 1 !== links.length ||
    links.some((x) => !assets.test(x))
  )
    throw Error("请核对图片数和 GitHub 原生附件链接");
  return { title, body, links };
}

if (require.main === module) {
  const [id, count, ...extra] = process.argv.slice(2);
  if (
    !/^[1-9]\d*$/.test(id ?? "") ||
    !/^\d+$/.test(count ?? "") ||
    extra.length
  )
    throw Error("用法 npm run issue:prepare -- <预览 Issue 编号> <预期图片数>");
  const raw = execFileSync(
    process.env.RUYI_TEST_GH || "gh",
    ["issue", "view", id, "--repo", repo, "--json", "title,body,url"],
    { encoding: "utf8", windowsHide: true },
  );
  const source = JSON.parse(raw);
  const { title, body, links } = prepareIssue(
    source.title,
    source.body,
    Number(count),
  );
  const dir = join("reports", "issue-" + id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "body.md"), body);
  writeFileSync(
    join(dir, "review.json"),
    JSON.stringify({ source: source.url, title, links }, null, 2) + "\n",
  );
  console.log("已生成本地审核稿", dir, "图片", links.length, "未发布");
}
