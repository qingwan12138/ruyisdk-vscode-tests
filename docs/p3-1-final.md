# P3.1 版本监测与验收记录

[运行指南](release-monitor.md) · [版本差异采集](p3.md) · [用例来源](cases.md)

本次在 `codex/p3-1-monitor` 分支验证。固定使用 VS Code 1.149.0。基础组对比两个插件发行标签，深度组独立执行。预发行版基础组通过不代表扩展组或全部功能通过。

## 同提交基础回归

两批使用测试提交 [db1c2ea](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/db1c2ea) 和 Ruyi 0.55.0。核对了 70 份平台原始报告的运行编号、版本、后端、提交及用例状态。

|版本与运行|差异基线|变更文件 / 新增提交 / PR|核心回归|九环境真实基础回归|
|---|---|---|---|---|
|[0.1.8](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51621322003)|0.1.7|39 / 20 / 16|1 通过，2 失败|17 通过，17 失败，1 阻塞|
|[0.1.9-beta.1](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51621330829)|0.1.8|35 / 29 / 24|3 通过|35 通过|

核心组包含真实宿主激活、固定 CLI 数据的界面搜索、真实 CLI 的界面安装。平台组全部使用真实 CLI，包含 CLI 独立测试。两组不合并计算覆盖率。八个 Linux 环境中五个是容器，macOS 15 ARM64 使用实验组。

- 0.1.8 在九环境的 PKG-271、八个 Linux 的 PKG-04 失败。核心组两项独立复验仍失败，命中历史 #271 和 #272 的特征。相同症状在多平台出现不代表 17 个独立缺陷。
- macOS 0.1.8 的 PKG-MAC 下载 315 MiB 时阻塞，两次最后记录分别为 299 秒 96% 和 298 秒 94%，接近[插件的安装超时](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/637f0c13f4f08d450726d5787195c47f818fcb01/src/packages/install.command.ts#L57)。尚不能单凭进度日志确认因果，保留阻塞。建议在可控带宽下核对退出信号及插件日志。
- [变更回放](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51584273363)确认二进制补丁可还原 0.1.8 文件树，两批新采集无告警。[计划检查](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51622811061)未调度测试。
- [Chrome 离线看板验证](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51623716254)使用 3ce75cd 回放真实报告。下载 p2-preview，解压后打开 index.html。两个版本各有两批独立基础记录：预发行版 35 项连续通过，正式版 17 项连续通过、17 项连续失败、1 项两次阻塞。仅两个样本，不能据此估算长期故障率。

## 深度验收

[真实测试 9e08c24](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51621823942) 共 66 项，54 通过、12 断言失败、0 阻塞。全部为真实后端，下载并比对 66 份原始报告。深度组与基础组分开统计，分母为执行项，不能换算成独立功能覆盖率。

|分组|通过|观察|
|---|---|---|
|八环境 Linux 扩展组|40/48|每个环境均为 5/6。仅 SDK-DOWNLOAD 失败，VENV-03 全部通过|
|其余三组版本对照|8/12|0.1.8 在两版 CLI 上均复现搜索和界面安装失败|
|异常与边界|6/6|PKG-ABORT、PKG-LITERAL、PKG-03、NEWS-06、OFFLINE-UPDATE、PKG-RETRY|

Ubuntu 24.04 x64 四个共同用例为 HOST、PKG-271、CLI-PKG、PKG-04。每个单元格均为通过次数 / 执行次数。此表复用已有执行项，未测对照组合的下载实时进度。

|插件|Ruyi 0.55.0|Ruyi 0.56.0-beta.20261217|
|---|---|---|
|0.1.8|2/4|2/4|
|0.1.9-beta.1|4/4|4/4|

### 下载进度与上游修复

0.1.9-beta.1 配合 Ruyi 0.55.0，在八个环境各记录到 101～188 个原始进度样本，界面进度样本均为 0。符合 [#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304) 的历史特征。[PR #306](https://github.com/ruyisdk/ruyisdk-vscode-extension/pull/306) 的合并提交为 e4ead03，[上游标签对比](https://github.com/ruyisdk/ruyisdk-vscode-extension/compare/e4ead036d214189c9dfc2987320b1b0157c4736f...0.1.9-beta.1)显示该预发行版落后一个提交。历史失败保留原始判定。

[修复提交专项验证](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51624395080)在 Ubuntu 24.04 x64 上构建并安装上游 e4ead036d214189c9dfc2987320b1b0157c4736f，使用真实 Ruyi 0.55.0，SDK-DOWNLOAD 通过。安装 qemu-system-riscv-upstream 时记录到 101 条 CLI 样本、78 条界面样本，最终显示 91.29 MiB / 91.29 MiB。这里只验证一个修复提交和一个平台，其他环境及后续发行版仍需验证。

## 稳定性与审核

[第一次回放](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51624017765)时 #304 已关闭，因缺少修复提交关系，8 项暂列为待核实。[补充修复提交后回放](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51624507387)重新读取同一批次的证据，确认 8 项 #304、2 项 #271、2 项 #272 均来自尚未包含相关修复的版本，仍为 12 项失败。生成 0 份重复草稿，未向上游写入信息。两次回放只计一个深度样本。

下载后一次运行的 p3-depth-review，打开 summary.md 查看版本对照和逐项判断。results.json 保留上游链接、候选、修复提交和包含关系。原始报告按测试运行与附件名称获取，受保留期限限制。

## 验证边界

- 测试分支各阶段分别验证基础回归、深度执行、报告回放和修复提交。深度测试与审核在两个工作流运行中分别实测，未在最后提交重新运行整套矩阵。开发期间曾有一次工作流参数格式错误，已修正，后续计划检查和报告回放均通过。
- 本地 TypeScript 构建及 49 项检查通过。没有合并 main、部署线上 Pages、变更定时频率、接入模型或提交上游 Issue。
- 建议下个包含 PR #306 的正式版先复验八个 Linux 环境的 SDK-DOWNLOAD，再观察 macOS 大包安装在不同网络吞吐量下的行为。
