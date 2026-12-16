# 从失败记录到上游 Issue

## 已验证的流程

[测试仓库附件归档](https://github.com/qingwan12138/ruyisdk-vscode-tests/issues/1) → [预览](https://github.com/qingwan12138/ruyisdk-vscode-tests/issues/2) → [上游 #304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)。四张图使用相同的 GitHub 原生附件地址，无需截图分支。保留归档以便追溯。测试仓库公开，上传前逐张检查账户、私人路径、令牌及其他无关内容。不要上传整个 reports 目录。

1. 从对应的 report.json 确认插件来源、CLI 版本、运行后端和失败断言。核对 calls.jsonl、stderr 和截图。保留成功对照，明确区分模拟 CLI、真实 CLI 与真实插件 UI。先检索上游的 open 和 closed Issue。
2. 选定可以公开的截图。在有写权限的测试仓库使用 [GitHub CLI 2.99.0 或以上](https://docs.github.com/en/github-cli/github-cli/attaching-files-with-github-cli) 的 `--attach` 参数上传，可用归档 Issue 的新评论。每个文件用一次该参数。用 `gh api repos/qingwan12138/ruyisdk-vscode-tests/issues/comments/评论编号 --jq .body` 读取评论中的原生 URL。使用公开的 github.com/user-attachments/assets 地址，勿复制带签名和过期时间的跳转地址。
3. 在测试仓库创建预览。第一行可使用下方的固定提示，下一行留空。从“问题描述”开始写可公开的正文。图片用 Markdown 直接嵌入，预览时检查顺序、图注和实际渲染。上游 PR 编号在预览中可用行内代码，避免误指向测试仓库同编号的 PR。

```md
> 此处仅在测试仓库预览 Issue 正文及图片。

## 问题描述

## 测试环境

## 复现步骤

## 预期结果

## 实际结果

## 对照测试与初步分析

## 测试截图
```

## 只读导出

以下示例读取已发布过的预览 #2，预期 4 张图。更换为新预览编号和预期图片数即可复用，无图填 0。使用已登录的 gh，可通过 RUYI_TEST_GH 指定程序路径。

```powershell
npm run build
npm run checks
npm run issue:prepare -- 2 4
```

输出在 `reports/issue-2/`，重复执行会更新生成的文件。body.md 是待审核正文，review.json 保存来源、标题和附件清单。工具仅移除固定格式的首行预览说明，检查常见本地路径、归档说明、图片数量和 URL 格式。它不审查截图内容、核对可访问性或决定是否发布。导出失败时不要使用旧文件。

## 发布与复核

根据本次授权和审核结果单独执行发布。使用 `gh issue create` 时明确指定目标仓库、已审核标题及 `--body-file`，正文已有图片 URL 时无需再次上传。网络超时先核对最近创建的 Issue，避免重复。发布后用 `gh api -H "Accept: application/vnd.github.full+json" repos/OWNER/REPO/issues/NUMBER` 检查正文、body_html 中的图片及顺序，记录链接。不要将含临时签名的 HTML 写入 Git。

回归工作流只读，不会自动发帖。勿重复提交上面的 #304。
