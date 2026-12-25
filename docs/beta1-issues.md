# 0.1.9-beta.1 公开问题回归

[手测报告 83e1fe1](https://github.com/qingwan12138/ruyisdk-vscode-extension-test/tree/83e1fe16c4c22bdc078abe17ed00c5a85986c951)记录 52 项手测，其中 8 项失败。本页仅跟踪这 8 项。#304 复用 SDK-DOWNLOAD，其余 7 项加入 monitor 的独立探索任务。每条使用隔离的真实 Ruyi、VSIX、VS Code 和 ExTester。实际执行使用 Ubuntu 24.04 x86_64、VS Code 1.149.0 和插件 0.1.9-beta.1。两个数据列链接到同一插件配不同 Ruyi 版本的 Actions 记录，来自分批专项验证。

|Issue 与用例|0.55.0|0.56.0-beta.20261217|判定依据|
|---|---|---|---|
|[#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304) SDK-DOWNLOAD|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51733416994)|[通过](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799535904)|安装成功后仍要求实时显示进度，总量与悬浮提示相同|
|[#307](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/307) BUILD-307|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799733825)|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799739474)|仅在隔离服务中禁止访问 Bash，使用 sh 对照加载激活脚本，核对真实构建结果和依赖提示|
|[#308](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/308) SDK-308|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799261900)|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799510954)|先验证首页命令可搜，再分别检查 Activate Venv 和 Deactivate Venv|
|[#309](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/309) VENV-309|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799607710)|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799602083)|安装两种工具链，先验证 CLI 目标冲突，再核对向导是否拦截|
|[#310](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/310) PKG-310|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51798842501)|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799515758)|复制真实索引，CLI 仅用本地路径注册并移除，插件向导留空 URL 后核对仓库|
|[#311](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/311) SDK-311|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51798849342)|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799520564)|打开真实 Board Docs 内嵌页面，选中文本并右击，要求 Copy 和粘贴结果一致|
|[#312](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/312) PKG-312|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799257106)|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799525506)|真实下载字节增长后点 Cancel，不能把主动取消显示成安装错误|
|[#313](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/313) PKG-313|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799221655)|[复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51799530175)|下载时对比同一版本行，完成后核对通知、CLI 和包树，均须符合预期|

## 证据与边界

7 条新增检查在两个 CLI 版本下均复现，总计 14 次业务断言失败。#304 的 0.55.0 证据沿用主线回归，本次 0.56 测试版专项通过，实际进度总量为 91.29 MiB。不要将已有问题的复现算作功能通过。

- #307 在 sh 加载 ruyi-activate 时报告 Bad function name，两个版本对应的源码行均为 `ruyi-deactivate () {`，VS Code 的构建通知只提示 Compile 步骤退出码 2。
- #309 的 CLI 指出 riscv64-unknown-linux-gnu 已被覆盖。UI 显示 2 Selected 并进入模拟器选择。本用例判定到工具链选择阶段，不把后续创建失败当作提前拒绝。
- #311 在右击前后核对文字选区，当前版本缺少 Copy，因此还没有在修复版本上验证粘贴成功路径。
- #312 通知为安装失败，详情为 Command cancelled。#313 两个版本在传输中都保留可用安装按钮，结束后均能核对已安装状态。

[调度检查](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51800439273)生成三个组合，每组有七个新任务。它只验证排程，未整组执行 73 项矩阵。两版 CLI 的实际结果见上表，不改变历史看板和九环境兼容性选例。

## 复测

在包含这些用例的分支上运行。切换 `case_id` 和 `ruyi_version` 即可复查其他组合。

```sh
gh workflow run p0.yml --ref codex/beta1-issues -f mode=ui -f backend=real -f version=0.1.9-beta.1 -f ruyi_version=0.56.0-beta.20261217 -f case_id=PKG-312
```

单项附件为 `results-regression`，查看 report.json、raw.log、调用记录、截图和各项的 JSON 结果。#307 依赖 Ubuntu Actions 的 systemd 路径隔离，测试不修改系统 Bash。#309 需要两份大工具链，#311 依赖外部站点。未达到测试前置条件时不得判为通过。#312 和 #313 依赖真实传输记录，遇到缓存命中或未捕获到传输窗口时不能据此判为产品问题。

已知问题的断言失败保留失败状态，仅在异常包含对应特征时匹配已有 Issue。未向上游提交新 Issue。
