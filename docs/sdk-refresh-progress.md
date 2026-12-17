# SDK-03 与 SDK-07 回归验收

2026-12-17 · [测试提交 bd18dbd](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/bd18dbd) · [完整回归](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50001715993) · [逐项记录](archive/p2-50001715993.json)

## SDK-03 软件源刷新

原检查固定要求重新启用后出现 board-util。0.1.8 的初始树里就没有该分类，导致刷新和分类完整性两个问题混在一起。现在通过 VS Code 管理仓库命令禁用、启用唯一源。每步核对真实 CLI 仓库状态和完整包名清单，禁用时要求包清单和可见树均为空，启用后要求包名清单及所有原顶层分类恢复，不手动刷新。子节点的展开状态不影响分类比较。独立 PKG-272 仍要求 board-util/wlink 可见。

|插件与单项记录|真实 Ruyi 0.55.0 包数|界面顶层分类数|结果|
|---|---|---|---|
|[0.1.8](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50002046276)|115 → 0 → 115|5 → 0 → 5|通过|
|[9c1d909](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50001770126)|115 → 0 → 115|6 → 0 → 6|通过|

覆盖范围为唯一仓库禁用与恢复，未验证两个不同仓库之间的切换。

## SDK-07 下载总量

本项使用真实 VS Code、真实插件和固定 CLI 样本。根据插件发出的 install 参数提供进度流。有 --porcelain 时模拟 downloadprogress-v1，没有该参数时模拟 curl 文本。两种协议均记录原始样本、调用参数和 UI 采样。固定索引为 2,086,666 字节，悬浮提示和两次进度总量都必须为 1.99 MiB。模拟流末尾按设计注入安装错误，用来检查插件展示详细信息的路径，未下载真实软件包。

|插件与证据|协议|512 KiB 时总量|1 MiB 时总量|结论|
|---|---|---|---|---|
|[0.1.8 固定样本矩阵](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50001715993)|curl|1.9 MiB|1.9 MiB|断言失败，关联 [#270](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/270)|
|[9c1d909 单项](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50001799971)|JSON|1.99 MiB|1.99 MiB|通过|

[SDK-07-CURL 历史对照](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50001776629)仍独立运行，观察到 972 KiB / 1.9 MiB，符合预设的历史特征。该结果不计入普通回归通过数。真实安装由 SDK-DOWNLOAD 单独检查。


## 完整回归结论

本地构建与 30 项检查通过。分支 Actions 的 65 条首次记录均与看板逐项一致。51 项通过、13 项断言失败、1 项 UI 定位异常。工作流返回失败。未修改任何历史基线。

- 正式版 0.1.8 搭配 0.55.0 及固定样本，61 项中 48 通过、12 断言失败、1 项环境异常。SDK-03 整组与单项均为 115 → 0 → 115 个包、5 → 0 → 5 个分类。PKG-272 仍失败。SDK-07 独立复测再次得到两次 1.9 MiB。
- 开发版 9c1d909 搭配 0.55.0，3 项中 2 通过、1 项关联 #304。搭配 0.56.0-alpha.20261123 的下载专项通过。上文单独运行的开发版 SDK-03、SDK-07 和历史对照均不计入 65 项。
- 全部断言失败中 12 项匹配历史问题，1 项匹配已开启的问题。本次未生成新草稿。通知预览将 SDK-03 标为疑似恢复，实际变化来自测试判定修正，插件版本未变。
- OFFLINE-UPDATE 在首轮和 retry-8 都收到索引更新失败通知，但等待编辑器详情分别在 12110 ms、12126 ms 后超时。复测截图中 View Details 按钮仍可见。自动摘要将此类非业务异常统一写成复验结果不一致，两个原始报告均为 environment。未确认是点击未生效还是插件未打开详情。保留异常，不计为通过。
