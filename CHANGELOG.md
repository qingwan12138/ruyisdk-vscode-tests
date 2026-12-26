# 更新记录

## 未发布 · P3 受控探索与补测

- 新增[本机 Codex CLI 规划](docs/p3-2.md)，支持从公开插件差异独立设计、对照固定目录，再将选定的 Issue 和场景关联到已审核动作。保留其他提供方接口，未接入独立付费 API。
- 通过 [S042 实测](docs/p3-6/author/README.md)验证 TypeScript 生成、隔离构建、Actions 实跑、证据下载和独立判定。定位器故障演练最多允许三轮受限修复，保留首轮及修复差异。
- 增加版本和 Issue 事件去重、受限补测、断点恢复、候选用例与缺陷草稿分开审核。新增[中文验收看板与复核命令](docs/p3-6/README.md)，区分固定矩阵、源码受控输入、真实插件 UI、真实 CLI 和故障演练。日常修改按影响范围复测。
- [P3 验收记录](docs/p3-final.md)列出尚缺证据的场景。未启用视觉模型、自动合并、自动提交上游 Issue 或新的定时任务。

## 未发布 · 版本联动与深度验收

- 插件与 Ruyi 分别触发完整回归，统一看板分列主回归、平台、交叉对照和历史结果。支持从中科院镜像下载 Linux Ruyi 并校验摘要。详见[实测结果](docs/p3-1-8.md)。
- 支持 `monitor`、`depth` 和 `depth-report`，增加搜索取消、含特殊字符和首尾空格的字面搜索检查。
- 看板支持离线快照和同组合历史趋势。审核报告按证据归类，关联上游记录并保留复测，避免重复拟稿。
- 支持 Git 二进制补丁回放，验证重建的文件树与发行标签一致。详见[验收记录](docs/p3-1-final.md)。

## v0.1.1 · 2026-12-17

本版本改进 RuyiSDK VS Code 扩展测试框架的 GitHub 限流处理。

- 将 5 条依赖 GitHub Releases 的检查独立调度，运行前读取匿名额度。首台额度不足或插件日志确认限流时，最多换一次 runner。保留首次证据，普通断言失败不重试。
- 汇总工具按测试编号核对拆分后的结果，缺失或重复记录不能通过。归档历史报告，新增运行索引。
- [main 完整回归](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49973860308)普通检查 60/61 通过、0 阻塞，5 条联网检查均首轮通过。真实 UI 仍复现[下载进度缺失 #304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)。Windows 两条升级路径复现[已知限制 #231](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/231)。

[版本测试报告](https://github.com/qingwan12138/ruyisdk-vscode-tests/blob/v0.1.1/docs/latest-report.md) · [使用指南](https://github.com/qingwan12138/ruyisdk-vscode-tests/blob/v0.1.1/docs/running.md)

## v0.1.0 · 2026-12-16

首次整理发布 RuyiSDK VS Code 扩展独立测试框架。版本号仅指测试工具。

- 支持指定插件发行版、提交或本地 VSIX，按模块或用例执行。
- 提供微软扩展宿主测试、ExTester UI、固定样本和真实 Ruyi CLI，以及历史缺陷对照。
- 通过 GitHub Actions 手动运行 Linux 矩阵。下载产物后可汇总 42 份手测、区分任务异常和单项结果，并生成带截图的本地 Issue 草稿。
- [发布前回归](https://github.com/qingwan12138/ruyisdk-vscode-tests/blob/v0.1.0/docs/P1.5.md)中普通检查 59/61 通过。实时进度缺失、匿名查询限流和 Windows 升级语言限制仍需关注。
