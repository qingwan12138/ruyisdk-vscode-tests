# v0.1.1 发布前完整回归

2026-12-17 · [main 测试提交 65b1601](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/65b160197760d3b87746d79232558fab4084f6fb) · [GitHub Actions](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49973860308) · [逐项结果](archive/matrix-49973860308.json)

**普通检查 60/61 通过（98.4%），1 项断言失败，0 项阻塞。** 真实 UI 测试仍复现下载进度缺失，因此本轮 Actions 显示失败。8 项 Linux 历史检查符合预期，单独统计。

## 执行范围

Linux 使用 Ubuntu 24.04、Xvfb 和 VS Code 1.149.0。普通插件回归使用[上游 9c1d909](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7)，清单版本为 0.1.8-beta.1。真实后端指定 Ruyi 0.55.0。普通检查包含固定样本、真实 CLI 和真实插件测试。框架发布提交仅更新文档、报告及版本号。

5 条依赖 GitHub Releases 的检查全部在首台 runner 通过，无需换机。SDK-CHANNELS 使用真实 PyPI 及官方二进制，另外 4 条使用模拟 Ruyi，均访问真实 GitHub。本轮没有自然触发限流，换机能力见[独立验证记录](archive/stability.md#2026-12-17-联网隔离验证)。

## 手测覆盖

[42 份手测](cases.md)均有执行证据，39 份关联检查全部通过（92.9%）。两份共用同一失败断言，一份复现已知限制。

|手测编号|本轮结果|证据|
|---|---|---|
|SDK-07、PKG-05|断言失败|SDK-DOWNLOAD 安装 QEMU 时记录到 101 条原始进度采样，UI 可见进度为 0 条。见[上游 #304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)|
|SDK-13|已知限制|同一提交在 Windows 从 0.1.5 升至 0.1.6-beta.1，命令行路径通过，通知和横幅重启均复现[上游 #231](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/231)|

[运行指南](running.md) · [历史报告](archive/) · [上次完整回归数据](archive/matrix-49840317924.json)
