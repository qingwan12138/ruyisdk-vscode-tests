# 从上游 Issue 到回归测试

发现器只读 [RuyiSDK VS Code 插件 Issues](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues)。在默认分支启用后复用现有每日工作流，独立于版本发现，即使没有新发行版也扫描。开发分支需要手动触发。无需本地 Codex 在线。

## 怎么用

在 Actions → RuyiSDK regression 选择包含本功能的分支。

|mode|case_id|结果|
|---|---|---|
|issues|留空|刷新跟踪清单和待补清单|
|issues|上游编号，例如 312|将指定 Issue 纳入清单，即使作者和标签不匹配|
|issue-audit|单个已映射 UI 或离线编号或留空|指定编号立即复验，留空处理待复验的关闭、重开及已关闭后新增映射。独立保存实测证据|
|issue-test|上游编号，例如 312|刷新后按固定映射执行一条测试。未映射的记录保留在清单，作业明确失败，不执行任意代码|

普通安装验证可同时指定 version 与 ruyi_version。后端和测试类型由受版本控制的映射选择，不能靠 Issue 正文改变。固定对照用例沿用其自身版本和后端限制，例如 #231 使用升级对照的默认版本。

```sh
gh workflow run p0.yml --ref codex/beta1-issues -f mode=issues
gh workflow run p0.yml --ref codex/beta1-issues -f mode=issue-test -f case_id=312 -f version=0.1.9-beta.1 -f ruyi_version=0.56.0-beta.20261217
```

本地安装依赖并登录 GitHub CLI 后，可运行 `npm run issues` 或 `npm run issues -- 312`。本地命令只采集，复用 reports/issue-queue 下的快照。Actions 单独读取同一分支未过期的最近快照，保留 90 天。若快照过期会重新进行首次发现，手动固定的非默认记录需再次指定。

## 范围与证据

- 自动收录 qingwan12138 的 Issue，包含未标 bug 的报告和建议。其他作者带 bug 或 regression 标签的记录及已有固定映射也会收录。排除 PR。已跟踪条目继续观察关闭、重开和内容变化。
- 查看 Actions 摘要和 issue-queue 附件。issues.json 包含正文、评论、GitHub 附件引用、变更摘要和关联，summary.md 是简表，pending.json 保留所有未映射候选项，包含已关闭记录。未下载或分析图片内容。状态按相邻快照比较，扫描间隔内关闭又重开的中间事件可能不可见。
- 用例关联由 [issueQueue.ts](../src/issueQueue.ts) 维护，表示有相关检查，不保证覆盖原报告每一步。关闭不等于修复，首次发现不代表最新提交。只有实际测试报告可用于判定。
- 自动发现不会把 Issue 文本作为可执行代码，也不会向上游写入。新问题自动设计、生成隔离补丁、复验和审核入库的要求见 [P3 设计](p3.md)。[本机规划试验](p3-2.md)只处理版本差异，Issue 队列不自动发送给模型。

## 复验与候选清单

每日扫描和手动 `issue-audit` 使用同一调度器。已有记录发生关闭或重开时，使用仓库固定映射运行 UI 或离线用例。首次扫描不批量重跑存量关闭记录。每次最多并行两项。测试版本默认使用工作流的 latest 和 Ruyi 0.55.0，也可以指定版本。SDK-13 是 Windows 历史对照，保留原路径。开发分支通过手动入口验证，不增加定时任务。

```sh
gh workflow run p0.yml --ref codex/beta1-issues -f mode=issue-audit -f case_id=295 -f version=0.1.9-beta.1 -f ruyi_version=0.55.0
```

`issue-lifecycle/history.json` 按分支保留每个编号最近 50 条复验，附件有效期 90 天。相同事件有通过或断言失败的有效回执后停止自动重跑。其他结果保留待复验。按同一编号、用例、后端和 CLI 对比最近有效结果，失败转通过标为疑似修复，通过转失败标为疑似回归。连续失败还需核对具体断言。手动指定编号可再次运行。超过保留期后可能需要重新采集。

`issue-queue/candidates.json` 仅保存编号、摘要、待填写字段、审核要求及禁用的执行标志。正文与评论仍是外部输入。未配置模型提供方，不产生或执行补丁。看板上游索引包含所有非 PR 记录，采集队列仅纳入符合上述条件的记录，两个分母不同。

## 开发分支验证

[首轮与 #312 复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51802089834)采集 62 条，17 条有关联，7 条开放记录均有关联，另有 45 条已关闭记录未映射。使用插件 0.1.9-beta.1 和 Ruyi 0.56.0-beta.20261217 自动路由到真实 UI 测试 PKG-312。在 2,883,584 / 95,720,659 字节时取消，通知报安装失败，详情显示 Command cancelled。测试如实失败。[重复扫描](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51802212262)仍为 62 条，零新增、零变化。关闭及重开通过本地样本验证，未操作上游 Issue。
