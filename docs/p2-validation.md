# P2.1–P2.3 分支验收

2026-12-17 · [使用指南](automation.md) · [自动矩阵](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49979014043) · [逐项证据](archive/p2-49979014043.json)

## 精简复验策略

在 Windows 上用 f01f247 回放 49979014043 的原始报告。逐项比对 61 条普通检查，编号和状态全部一致。自动流程不再追加上一版 CLI 的安装检查、历史版本控制组及旧版插件复验。手动 matrix 和 baseline 仍可使用。

|指标|原流程|精简后的回放计划|
|---|---|---|
|当前正式组合的首轮检查|61|61|
|上一版 CLI 的额外首轮检查|1|0|
|同版本复验|14|8|
|跨版本追加任务|14|0|

同后端的 PKG-04、PKG-03、PKG-RETRY 和 SDK-05 由 PKG-272 代表，SDK-BOUNDARY 由 SDK-16 代表。13 项首轮失败全部保留，分为 2 组已知特征、4 组待核实特征。固定样本与真实 CLI 分开复验。28 到 8 是复验阶段的计划任务数变化，不能等同于实测运行时间缩减。

[Actions 开发版实测](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49983484254)使用插件 9c1d909 配真实 Ruyi 0.55.0。PKG-271、PKG-272 通过，SDK-DOWNLOAD 命中 #304。同版本独立复验仅 1 项，仍复现 #304。没有追加跨版本任务。原始结论保持失败。[最终分析](archive/dev-49983484254.json)保留了分类及复验结果。以下各节保留优化前的执行证据。

## 版本发现和自动触发

开发分支手动派发 auto，自动读取上游发行记录。插件最新正式版为 0.1.8，Ruyi 最新正式版为 0.55.0，上一正式版为 0.54.0。已被 0.1.8 取代的预发行版不进入自动计划。自动入口只在发现新组合时派发。Linux 使用 Ubuntu 24.04、Xvfb 和真实 VS Code。

[首轮调试](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49977498663)中 SDK-05 搜索不到分类后仍尝试展开树，触发 Selenium 错误。初次分析完成后停止该版本剩余复验。后续提交把分类存在性作为明确断言，保留失败截图和可见 DOM 摘要。以下统计仅来自修正后的运行。

## 正式版回归

[62934ee](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/62934ee) 的正式版矩阵执行 61 项普通检查，48 项通过、13 项断言失败。另加 1 项旧 CLI 安装检查失败，首轮共 62 项。8 项 Linux 历史对照独立核验。这里测试的是正式版，不能用开发版 60/61 的结果代替。

- 14 项断言失败中，7 项命中 #272 或相同的分类缺失特征，2 项命中 #271，2 项出现版本前缀重复。另 3 项分别涉及 JSON 固定样本、下载总量和分类配置。分类配置也在检查 board-util 时失败，但未单凭此点判作 #272。多条用例共享相同前置操作，不能按失败条数计算独立产品问题。
- SDK-DOWNLOAD 在正式版配 0.55.0 时有 73 条 UI 进度，显示 91.2 MiB，期望 91.29 MiB。该现象与开发版没有实时进度的 #304 分开记录。

## 自动复验与去重

14 项同版本独立复验都再次失败。14 项额外对照中，4 项得到了断言结果，另外 10 项使用插件 0.1.7，在初始化界面时超时，原始 verdict.json 的 complete 为 false。这些对照无业务结论。原始普通检查和同版本复验均有结果，因此自动执行记录包含两个实际测试过的版本组合。附加对照缺失会使工作流失败，不能据此判定对照版本也存在业务缺陷。

[再次触发 auto](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49982367127)读到了两个组合对应的 49979014043 批次。计划为 full=false、work=[]、keys=[]，只有 discover 执行，未启动 VS Code。此结果只能证明重复执行控制有效。

## 固定变量对照

|插件|Ruyi|真实测试观察|
|---|---|---|
|0.1.8|0.54.0、0.55.0|CLI 可查 wlink，侧栏缺少 board-util，搜索为空|
|[9c1d909](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49978816686)|0.54.0|找到 board-util，安装成功，显示 wlink(1/2 installed)|
|[9c1d909](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49978031565)|0.55.0|wlink 安装通过，真实下载进度原始采样 101 条、UI 0 条，独立复验再次命中 #304|
|9c1d909|0.56.0-alpha.20261123|wlink 安装通过，真实下载进度原始采样 101 条、UI 89 条，总量检查通过|

[上游修复 f6a0d17](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/f6a0d171d8e02524bd99d13b9fbf9147e2cabe3e) 在插件分类列表中补入 board-util。对本轮真实安装用例，只有核实 CLI 存在、初始分类缺失且搜索为空，才标记为 [#272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272) 的历史特征。上述结论仅适用于固定提交及本次索引。

[预发行版核心检查](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49978036785)手动指定 0.1.8-beta.1。真实宿主激活通过，固定样本 PKG-271 和真实安装 PKG-04 失败，独立复验均再次失败。该早期批次对空结果的“疑似 #272”标签仅供排查。开发版兼容性和预发行版核心检查使用 60f8aef，最终自动矩阵采用更严格的证据规则。

## 旧版 UI 的剩余限制

0.1.7 的活动栏入口名为 Ruyi。修正定位后的[单条复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49982524309)已打开界面并执行搜索，报告记录 initial、before。DOM 显示 Searching 'qemu' 在分区标题和树标签中，树中可见 emulator。现有断言等待独立的搜索消息，因超时无法判定该版本的 PKG-271。保留定位异常，未将树标签替代可见消息。后续需明确旧版标题的显示语义后再适配。其余九项旧版对照未在该定位改动后重跑。

## 验证边界

本次没有等到新的上游发行事件。插件新正式版、仅 CLI 更新、预发行版及过时版本的调度分支使用本地与 Actions 单元测试覆盖。定时事件依赖默认分支，开发分支只验证同一入口的手动派发。没有合并 main、发布版本或创建上游 Issue。
