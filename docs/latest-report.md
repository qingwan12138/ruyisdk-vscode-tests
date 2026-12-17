# 最新完整回归报告

2026-12-17 · [测试提交 4176eb7](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/4176eb7ec4781ca5751b63fb1a83a219daf06de3) · [GitHub Actions](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49840317924) · [逐项数据](archive/matrix-49840317924.json)

**普通检查 60/61 通过（98.4%），1 项失败，0 项阻塞。** 唯一失败发生在安装软件包时，插件没有显示实时下载进度。5 项依赖 GitHub Releases 的检查均在首台 runner 通过。8 项 Linux 历史对照均符合预期，单独统计。

本轮在开发分支执行，测试代码随后合入 main。环境为 Ubuntu 24.04、Xvfb 和 VS Code 1.149.0。普通插件测试使用[上游 9c1d909](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7)，真实后端指定 Ruyi 0.55.0。普通检查同时包含固定样本、真实 CLI 和真实插件测试。

## 手测覆盖

[42 份手测](cases.md)中，39 份关联检查全部通过（92.9%）。其余三份分别为：

|手测编号|本轮结果|说明|
|---|---|---|
|SDK-07、PKG-05|断言失败|两份手测共用 SDK-DOWNLOAD，跟踪[上游 #304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)|
|SDK-13|证据不全|Linux 对照通过，本轮未重跑 Windows 三条升级路径。[上次 Windows 结果](archive/P1.5.md)单独保留|

[运行指南](running.md) · [历史报告](archive/) · [联网检查与换机演练](archive/stability.md#2026-12-17-联网隔离验证)
