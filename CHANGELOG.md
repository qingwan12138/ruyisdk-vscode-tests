# 更新记录

## v0.1.0 · 2026-12-16

首次整理发布 RuyiSDK VS Code 扩展独立测试框架。版本号仅指测试工具。

- 支持指定插件发行版、提交或本地 VSIX，按模块或用例执行。
- 提供微软扩展宿主测试、ExTester UI、固定样本和真实 Ruyi CLI，以及历史缺陷对照。
- 通过 GitHub Actions 手动运行 Linux 矩阵。下载产物后可汇总 42 份手测、区分任务异常和单项结果，并生成带截图的本地 Issue 草稿。
- [发布前回归](https://github.com/qingwan12138/ruyisdk-vscode-tests/blob/v0.1.0/docs/P1.5.md)中普通检查 59/61 通过。实时进度缺失、匿名查询限流和 Windows 升级语言限制仍需关注。
