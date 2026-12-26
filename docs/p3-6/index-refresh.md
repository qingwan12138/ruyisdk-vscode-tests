# S043 · 包列表刷新失败后仍提示搜索无结果

**两次独立运行均触发同一断言失败，保留为待审核的插件提示问题。** VS Code 及上游发行的 VSIX 均为真实安装，Ruyi 由测试替身提供。未验证真实 Ruyi 在生产环境触发这种故障的频率，也未向上游提交。

## 复现条件

Ubuntu 24.04 x86_64、Xvfb、VS Code 1.149.0 英文界面、ExTester 8.32.0、[插件 0.1.9-beta.1](https://github.com/ruyisdk/ruyisdk-vscode-extension/releases/tag/0.1.9-beta.1)。测试仓库版本 [977ed71](https://github.com/qingwan12138/ruyisdk-vscode-tests/blob/977ed7148ed70f1574713afcaa2df472bfbda6e3/src/controls/indexProbe.ts#L36-L115)，VSIX SHA-256 为 `394668711cc02c47f568e20c57f369e5f94e53eea021dbf7c5eda46543300115`。

在已构建的测试仓库中使用 `xvfb-run -a npm run test:ui -- --version 0.1.9-beta.1 --backend fixture --case P3-S043`。测试替身报告 Ruyi 0.55.0，模拟 `update` 成功。插件随后调用 `--porcelain list --name-contains ""`，由[独立测试目录的标记](https://github.com/qingwan12138/ruyisdk-vscode-tests/blob/977ed7148ed70f1574713afcaa2df472bfbda6e3/fixtures/ruyi#L63-L70)控制返回值。包名均为测试数据。

|操作|列表响应|真实侧栏表现|
|---|---|---|
|刷新后展开 `toolchain`，搜索 `Forge`|只有 `cedar-mill-24`|`Searching 'Forge': No results found.`，正常无匹配|
|清除搜索，再刷新并搜索同一词|返回码 1，标准错误 `P3_INDEX_UNAVAILABLE`|仍显示同一句无匹配提示，未说明列表读取失败|
|保留搜索，再次刷新并展开分类|返回 `raven-forge-17`|`Searching 'Forge'`，显示 `toolchain / raven-forge-17`|

断言要求读取失败时显示 `Failed to load packages.`，成功重载后能搜到新包。测试先采完恢复证据再判定，通用失败截图可能已是恢复后的画面。应查看 `S043-failed.png` 和对应日志。

## 证据

|运行|产物 `p3-controls-focus` 的子目录|插件日志中记录索引读取失败的时间（UTC）|结果|
|---|---|---|---|
|[首轮 51894524159](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51894524159)|`p1-ui-9cgkTT`|04:07:51.530|断言失败|
|[独立复验 51894755747](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51894755747)|`p1-ui-YISTo2`|04:10:09.718|断言失败|

两轮的 `report.json` 都记录了 `cached → unavailable → recovered` 三次读取。`calls.jsonl` 可核对命令参数，插件日志均有 `[error] Failed to list packages: P3_INDEX_UNAVAILABLE`。正常无匹配和读取失败时的截图逐字节相同，SHA-256 均为 `a5940fd077237d1f795e33e0491c3150bfdfd487295c6b91c190a1f4dbc2ba3a`。截图本身无法区分两次状态，必须结合日志。

|列表加载失败|恢复后保留原搜索词|
|---|---|
|![读取失败时仍显示没有结果](index-refresh/S043-failed.png)|![恢复后显示新包](index-refresh/S043-final.png)|

## 源码与查重

- [刷新命令](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/refresh.command.ts#L34-L43)在 `update` 成功后先发出成功提示，再让视图重读列表。两步可能出现不同结果。
- [包服务](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/package.service.ts#L36-L73)在 `list` 非零退出时记日志并返回，保留上一次的分类和 `hasLoaded` 状态。后续普通读取可直接使用旧数据。
- [树提供器](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/package-tree.provider.ts#L151-L180)在已有分类但过滤后没有命中时会发出无结果提示。本例存在旧分类，未走分类为空的判断。

2026-12-26 在上游公开 Issue 中检索“搜索”“刷新”“缓存”以及 `No results found`、`Failed to load packages` 并阅读相近记录。[#271](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/271) 是已有可见结果仍提示为空，[#272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272) 是 CLI 明确列出的分类未显示。[#226](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/226) 涉及换源后的手动刷新，[#252](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/252) 涉及输入大小写。未查到明确覆盖“已有缓存，刷新后的列表读取失败，旧数据未命中”这一条件的记录。提交前宜补充真实 CLI 故障场景，并确认产品是否允许带提示地继续使用旧缓存。
