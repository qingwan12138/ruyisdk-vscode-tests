# P2 主分支验收记录

2026-12-17 · [测试提交 7ab789a](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/7ab789a62797607b5ad0493a5ec0975fb40ccec3) · [完整回归](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49991728118) · [61 项首次结果与 9 项复测](archive/p2-49991728118.json)

**验收结论为有条件通过。** 主分支的版本发现、矩阵执行、失败复测、发布和通知均有运行证据。Actions 最终为 failure，正式版回归未通过。环境异常导致本次组合未写入完成记录，后续自动发现仍可再次执行。修复分支的专项结果独立记录。

## 首次执行

手动派发 force，运行耗时 14 分 22 秒。Ubuntu 24.04、Xvfb、VS Code 1.149.0、正式版插件 0.1.8。真实后端使用 Ruyi 0.55.0。两组均运行真实插件，固定样本提供可控的 CLI 数据。真实后端包含扩展宿主、UI 和独立 CLI 检查。未追加历史对照、Windows 升级或旧版 CLI 矩阵。

|后端|检查数|通过|断言失败|环境异常|
|---|---:|---:|---:|---:|
|固定样本|21|16|5|0|
|真实 Ruyi|40|31|8|1|
|合计|61|47|13|1|

首次通过率 **77.05%**。61 个用例、模式和后端组合均唯一，无缺项。与[同版本历史记录](archive/p2-49979014043.json)的 61 项正式组合逐项比对，剔除历史中额外的 0.54.0 对照后，原有 13 项断言失败完全一致。唯一变化是 VENV-SYSROOT 从通过变为 UI 定位异常。此前 60/61 对应另一插件提交 9c1d909。

## 失败归因

独立复测 9 项，其中 8 项再次出现相同断言，1 项再次超时。另有 5 项关联失败没有单独复测，全部保留首轮结果。

|现象|首轮失败项|证据与判断|
|---|---|---|
|搜索异常|固定与真实后端各有 PKG-271、PKG-272 共 4 项，另有真实 PKG-04、PKG-03、PKG-RETRY、SDK-05|对应 [#271](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/271)、[#272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272)。真实索引有 board-util/wlink，侧栏缺分类，搜索为空。后四项由真实 PKG-272 代表复测。|
|版本提示重复|SDK-16、SDK-BOUNDARY|固定样本出现 Ruyi version Ruyi，关联 [#273](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/273)，由 SDK-16 代表复测。|
|下载总量精度|SDK-DOWNLOAD|真实进度总量与悬浮提示不同，关联 [#270](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/270)。未据此判定 [#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304) 已修复。|
|样本安装失败|SDK-07|固定样本安装 gcc-upstream 失败，未能完成总量核对。需单独核查旧版与样本协议的兼容性。|
|软件源刷新|SDK-03|重新启用软件源后断言未找到 board-util。可能受同一分类缺失影响，仍需使用独立的刷新证据。|

## P2 能力核对

- P2.1 发现正式组合 0.1.8 / 0.55.0，运行计划为完整矩阵。手动 force 未验证自然定时触发或新版本到达事件。
- P2.2 兼容性对照沿用[既有实测](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49978031565)，本轮只执行当前正式组合。
- P2.3 独立复测保留首轮失败，最终判定 complete=false，p2-ledger 为空。未通过修改断言或跳过测试消除失败。
- P2.4 [在线看板](https://qingwan12138.github.io/ruyisdk-vscode-tests/)发布成功，核对 records.json 的批次和三类数量均与首次结果一致。
- P2.5 已下载 p2-review。四份已关闭问题的复核稿和两份待排查草稿均未提交上游。已开启问题只关联的规则见 [#304 回放](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49988412421)。
- P2.6 [通知评论](https://github.com/qingwan12138/ruyisdk-vscode-tests/issues/3#issuecomment-7797566074)已发布。通知按 Issue 当前状态标记疑似复发，尚未检查修复提交是否包含在被测发行版中。新失败提示也受历史覆盖范围影响。此次同版本对比没有新增断言失败。通知中的缺失表示执行不完整，61 条首轮记录均已收到。

## 虚拟环境专项排查

首轮与 retry-6 均已创建 env-Copy，进入 Symlink 阶段时分别等待 2064 ms 和 2039 ms 后超时。现场仍有创建成功通知。ExTester 的 dismiss 等待悬停关闭按钮可见的上限为 2000 ms，符合本次错误特征。现有堆栈不足以唯一确定根因。

[候选修复 76a262a](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/76a262a) 将鼠标移出通知区域，等待上一条通知实际消失后再打开向导，保留 CLI 退出、成功提示和文件内容检查。超时仍报错。

[第一次专项验证](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49993713877)和[第二次专项验证](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49993994950)均使用 0.1.8 和真实 Ruyi 0.55.0。下载两份报告后确认 Copy 为 original、Symlink 为 changed。Windows 本地构建及 26 项检查通过。专项通过不覆盖主分支首次结果，候选修复尚未在完整矩阵中验证。

## 后续建议

优先在下一次完整矩阵中复核通知等待改动。通知分类应区分已知旧版本行为和修复后复发，并结合相同版本的历史结果判断是否新增。自然定时触发、实际新版本发现和恢复通知仍需在对应事件发生后核实。
