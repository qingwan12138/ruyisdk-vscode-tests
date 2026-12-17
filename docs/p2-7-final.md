# P2.7 最终验收报告

2026-12-17 · [测试提交 aaf8cf6](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/aaf8cf6fbfb2a1de26ae2fb9050f76af44f5671d) · [完整 Actions 运行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50012997270) · [逐项结果及复测](archive/p2-50012997270.json)

测试分支为 `codex/p2-7`。Windows 本地通过 TypeScript 构建及 33 项检查。手动派发 `force`，使用 GitHub Actions 标准 Ubuntu 24.04 runner、Xvfb、VS Code 1.149.0 和隔离的插件配置。正式版矩阵包括固定样本、真实 CLI、扩展宿主和真实 UI。开发版为专项检查。以下统计按首次执行计算，独立复测和历史对照均不增加通过数。

## 结论

**离线任务拆分和 PKG-03 的专项验证通过。完整回归未通过。** 首轮 65 项中 51 项通过、12 项断言失败、1 项阻塞、1 项未执行。与[上一次完整运行](sdk-refresh-progress.md)对比，没有新增断言失败。此前离线组共享限时造成的连带中断已通过独立执行消除。独立任务仍可能受其自身的网络或超时影响。

|被测插件|后端与 CLI|范围|通过|断言失败|阻塞|未执行|
|---|---|---|---:|---:|---:|---:|
|0.1.8 正式版|真实 0.55.0 和固定样本|完整矩阵|48/61|11|1|1|
|[开发版 9c1d909](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7)|真实 0.55.0|核心 UI|2/3|1|0|0|
|同一开发版|真实 0.56.0-alpha.20261123|下载 UI|1/1|0|0|0|

正式版 61 个后端、模式、用例组合与上次一致，58 项状态不变。OFFLINE-UPDATE 从环境异常变为通过。PKG-03 从断言失败变为准备阶段未执行，SDK-CHANNELS 从通过变为阻塞。后两项的单项复验均通过，不覆盖首轮结果。开发版 4 项专项与正式版范围不同，不能按通过率直接判断两个版本的整体质量。

### 判定与限制

- 正式版 11 项断言失败均匹配修复提交尚未进入该版本的历史特征。包括下载大小 [#270](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/270) 两项、搜索提示 [#271](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/271) 两项、分类缺失 [#272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272) 五项和版本前缀 [#273](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/273) 两项。PKG-RETRY 和 SDK-05 仍受 wlink 可见性影响，未据此认定后续重试与镜像功能正常。
- 开发版下载进度问题关联已开启的 [#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)。预发行 CLI 专项通过，未证明正式 CLI 上的问题已修复。
- SDK-CHANNELS 的插件日志包含 GitHub Releases 限流信息。[同一提交的独立复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50013739947)通过。

## 离线组

[拆分前的联跑](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50005450256)在完成 OFFLINE-UPDATE 后耗尽共享隔离服务的 350 秒限额，后两项未取得完整结果。现为每项独立分配 runner、用户目录、包索引、缓存、VS Code 进程和网络命名空间。单项仍受 350 秒隔离服务限额约束。命令行全组入口也为每项创建独立子进程。完整矩阵按后端、模式和编号核对每项恰好出现一次。

|检查|[离线专项](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50013003849)|完整矩阵|核查要点|
|---|---|---|---|
|OFFLINE-UPDATE|[通过](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50013003849/job/154167071706)|[通过](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50012997270/job/154167326615)|离线更新失败，点击详情，核对 CLI 错误全文|
|NEWS-06|[通过](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50013003849/job/154167070607)|[通过](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50012997270/job/154167325543)|索引预热后在隔离网络中读取新闻|
|PKG-03|[通过](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50013003849/job/154167071508)|[准备阶段未执行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50012997270/job/154167326512)|离线安装失败，错误详情与安装状态一致|

### PKG-03 的证据

原用例先搜索 wlink，旧版插件缺少 board-util 分类时无法到达安装步骤。改用真实索引中标记为 latest、具有下载大小且尚未安装的 emulator/qemu-system-riscv-upstream。找不到满足条件的版本时记录阻塞。PKG-272 仍验证原分类和 wlink，恢复网络后的原会话重试仍由 PKG-RETRY 单独检查。

[首次拆分试验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50012602490)发现 curl 进度行使用单独的 CR，VS Code 将其转为换行。该次比对失败保留。验收版本对安装错误采用编辑器的 CR、LF、CRLF 换行规则，保留内部空行和字符，按原规则去除首尾空白后逐字比较。原始 install.stderr 保存在产物中，测试仍要求可识别的网络错误。

完整矩阵的 PKG-03 在 VS Code 版本解析阶段发生 ETIMEDOUT 和 ENETUNREACH，尚未启动隔离服务。其余两个 runner 独立完成。该项保留为未执行。[同一提交单条复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50014593278)通过。离线专项与单条复验的两次记录都显示仅有 lo 接口，插件发起一次真实安装，目标版本 11.0.0-ruyi.20260421，下载大小 95,720,659 字节，无代理错误注入，退出码 1。通知收到真实点击，错误全文一致，CLI 列出的两个版本均未安装。

在离线专项运行中可从 `results-real-offline-PKG-03` 下载 report.json、calls.jsonl 和 install.stderr，核对实际版本、进程、退出状态、界面文本和包状态。

## 自动判定和证据

8 项独立复测均再次触发相同断言，另有 4 项关联失败未单独复测。正式版组合因准备失败和限流未登记为完成。开发版两个组合的执行记录已保存，执行完成不等于测试通过。

核对 p2-preview 和 p2-analysis 的 65 条首次状态，逐项一致。使用 Edge 验证历史筛选、批次切换及手机宽度布局。审核包仅有 matches.json 和 summary.json，新增草稿 0 份。通知预览列出运行异常和 SDK-03 疑似恢复，后者源于与主分支历史结果对比时测试判定已修正，不能推断上游新增修复。未部署正式看板，未发布通知或上游 Issue。

[完整结果归档](archive/p2-50012997270.json)包含首次状态、复测、登记组合和离线证据摘要。建议下一步针对 VS Code 版本解析的临时网络故障增加可追溯的准备阶段重试，并将 PKG-RETRY、SDK-05 对分类可见性的依赖分别评估。
