# RuyiSDK VS Code 插件自动化测试 · P1 收尾验收

2026-12-16 · [测试提交 34d2f3f](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/34d2f3f7df1b85b25691e9aba9297c21e499bd01) · [完整矩阵](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496) · [逐项数据](P1-49827351496.json) · [手测步骤与前置条件](../cases.md)

**P1 已执行完整回归，未达到全绿。** 13 个 Linux 任务中 11 个成功，2 个未通过。普通回归 61 项，58 通过（95.1%）、1 断言失败、2 限流阻塞、0 跳过、0 未执行。8 项历史检查符合预期。固定 curl 复现、历史插件 #271 和 #272 的预期失败均未算作普通通过。

**手测映射 42/42，实际执行覆盖 42/42（100%），完整通过 37/42（88.1%）。** SDK-07、PKG-05 共享 #304 的失败，SDK-11、SDK-16 受限流阻塞，SDK-13 是已知限制。这里的执行覆盖按已启动且有证据的手测条目计算，阻塞不表示所有步骤均完成。当前未合并 main。[对比 main 基线与本次测试提交](https://github.com/qingwan12138/ruyisdk-vscode-tests/compare/2e3c6efe4cbe5ebea27239dde7bb7784f0589991...34d2f3f7df1b85b25691e9aba9297c21e499bd01)。

## 执行范围

GitHub Actions 的 Ubuntu 24.04 标准 runner 使用 Xvfb、VS Code 1.149.0、Node.js 24.22.1、微软测试工具和 Red Hat ExTester。普通插件回归使用[上游 9c1d909](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7)，构建清单版本为 0.1.8-beta.1。该固定提交与 0.1.8 正式版分开测试。

- 固定样本 21 项。宿主和 UI 使用真实 VS Code。包索引、CLI 输出或安装失败由样本控制。SDK-01 访问真实 Marketplace，SDK-14 的官网内容由 Chrome 读取。
- 真实后端 40 项。包含 7 项仅运行 CLI 的检查；其余覆盖插件宿主、真实 UI、断网、恢复及渠道切换。Ruyi 0.55.0 Linux amd64 的 SHA-256 为 `27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292`。
- 8 项历史检查独立核算。release 和 control 各有一次宿主与两次 UI 检查；另有 curl 历史对照、Linux 命令行升级。Windows 三条路径另验。固定旧版本的预期失败不用于普通回归。
- 本地 TypeScript 构建成功，Node 检查 12/12 通过。测试只修改独立测试仓库。

## 13 个任务

|任务及日志|Actions 结论|普通回归通过 / 总数|结果说明|
|---|---|---:|---|
|[real-ui](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527489777)|failure|25 / 26|SDK-DOWNLOAD failed|
|[fixture-ui](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490391)|failure|12 / 14|SDK-16 blocked，SDK-11 blocked|
|[real-recovery](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490432)|success|2 / 2||
|[fixture-host](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490436)|success|1 / 1||
|[curl](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490454)|success|历史对照|SDK-07-CURL passed（对照吻合）|
|[real-offline](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490459)|success|3 / 3||
|[control](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490520)|success|历史对照|PKG-271 passed（对照吻合），PKG-272 passed（对照吻合），HOST passed|
|[fixture-setup](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490744)|success|6 / 6||
|[real-cli](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490764)|success|7 / 7||
|[real-channels](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490789)|success|1 / 1||
|[release](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527490830)|success|历史对照|PKG-271 failed（对照吻合），PKG-272 failed（对照吻合），HOST passed|
|[upgrade](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527491006)|success|历史对照|SDK-13 passed（对照吻合）|
|[real-host](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49827351496/job/153527491410)|success|1 / 1||

## 复验与限制

- **SDK-DOWNLOAD 复现 [#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)。** QEMU 11.0.0-ruyi.20260421 安装完成，CLI 和包树均显示已安装。索引为 95,720,659 字节，悬浮提示为 91.29 MiB。CLI 记录 101 条进度，界面未采集到字节进度。手测 SDK-07 和 PKG-05 共享这条失败。固定 JSON 样本通过和[早前 alpha 真实对照](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49805880822)不能替代当前结果。
- **SDK-01** 的五个关键词均在真实商店界面命中目标扩展。toolchain 位于第 49 位。package manager 首次读取 3261 个位置，有 490 个重复 ID，独立重查后在第 353 位命中。未合并两次搜索结果。
- **SDK-WELCOME** 记录到自动启动欢迎页。正式判定使用 Help: Welcome 打开后验证卡片、More、目标引导及安装步骤，自动显示仍仅观察。SDK-08 在正常欢迎页配置下验证两次首页导航。[跳过欢迎页时首次打开系统引导](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49814453427)仍为另一个配置下的风险。
- **SDK-14** 模拟 pip 与 pipx 安装失败，检查插件打开的原始地址，Chrome 连续两次读取到稳定标题和正文，仅允许最终地址补末尾斜杠。
- **CLI** 完整用例运行约 402 秒，最后一项创建虚拟环境、编译并检查 RISC-V 目标文件耗时约 297 秒。progress.log 显示 GNU 工具链共 347,151,240 字节。期间每 30 秒输出当前状态，下载结束后继续记录创建环境和编译步骤。
- **限流** 本批次未触发自动重跑。插件的匿名请求仍可能受限。[此前 SDK-06](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49820829946) 两次均被阻塞，验证了重跑上限。框架认证令牌仅用于读取公开发行版元数据。
- **前一批次** [5a34409 的完整矩阵](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49825351652) 也是 60/61，仅 SDK-DOWNLOAD 失败。Windows 复验发现的脚本错误已另行修正，两批结果不混算。
- **阻塞判定。** SDK-16 的插件日志及 SDK-11 的错误记录均显示 rate limit exceeded。SDK-11 检查切换安装路径后的版本状态，当前自动重跑名单未包括它，整组未自动重跑。matrix.json 的 issues 会标记同一阻塞报告内的所有关联用例，统计应使用 results 与每条用例的 status，避免把同组通过项误报为失败。
- **[同一提交的固定样本 UI 整组复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49830316928)** 13/14 通过。SDK-16 恢复通过，SDK-11 仍被 GitHub 限流阻塞。独立复验不覆盖原矩阵结果。

### Windows SDK-13

固定 0.1.5 → 0.1.6-beta.1，中文配置与真实 VS Code，CLI 由样本提供。首次验收时侧栏两次在检查按钮可见性时遇到元素失效。[修复提交](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/34d2f3f7df1b85b25691e9aba9297c21e499bd01) 只在元素失效时重新定位，成功点击后不重复。新提交三条路径各复验一次。

|升级路径|分类|完整重启后|
|---|---|---|
|命令行|passed|中文断言通过|
|通知按钮|known-limit|中文断言通过|
|侧栏按钮|known-limit|中文断言通过|

两个按钮路径均出现中文标题、英文正文与创建按钮，中文仓库命令查无结果。与[已关闭的 #231](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/231) 相符。记录为已知限制，未计作完整通过。升级前和完整重启后仍严格验证中文。

## 42 份手测记录

按原文编号去重。一个手测条目可能关联多个自动化检查，一项检查也可能服务多个手测。每项关联的普通检查在所选后端均通过，且对应的历史对照成立，方可计为通过。已执行覆盖率表示有实际执行证据，不保证手册中的每张附图、主观视觉细节或所有版本组合都覆盖。各项边界见[原始映射及范围](regression.md#手测与自动化编号)，旧表的批次结论不参与本次统计。

|模块|已执行 / 总数|通过|断言失败|阻塞或异常|已知限制|
|---|---:|---:|---:|---:|---:|
|SDK|16 / 16|12|1|2|1|
|PKG|5 / 5|4|1|0|0|
|BUILD|5 / 5|5|0|0|0|
|NEWS|8 / 8|8|0|0|0|
|VENV|8 / 8|8|0|0|0|

|手测原文|验证内容|本次关联用例|结论|
|---|---|---|---|
|[SDK-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/Marketplace%E6%90%9C%E7%B4%A2KeyWords.md)|市场搜索|SDK-01|通过|
|[SDK-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/i18n.md)|界面语言|SDK-02|通过|
|[SDK-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/ruyi%20package%20%E5%88%87%E6%8D%A2%E9%95%9C%E5%83%8F%E6%BA%90%E6%97%B6%EF%BC%8C%E9%9C%80%E6%89%8B%E5%8A%A8%E5%88%B7%E6%96%B0%E5%BD%93%E5%89%8D%E7%9A%84%E8%BD%AF%E4%BB%B6%E5%8C%85%E7%8A%B6%E6%80%81.md)|切换镜像后刷新|SDK-03|通过|
|[SDK-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/ruyisdk%20home%E7%95%8C%E9%9D%A2.md)|打开首页|SDK-04|通过|
|[SDK-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/ruyi%E5%AD%98%E5%9C%A8%E5%A4%9A%E4%B8%AA%E9%95%9C%E5%83%8F%E6%BA%90%E6%97%B6%EF%BC%8C%E5%AD%98%E5%9C%A8%E8%BD%AF%E4%BB%B6%E5%8C%85%E5%AE%89%E8%A3%85%E5%86%B2%E7%AA%81%EF%BC%88%E7%8A%B6%E6%80%81%E5%BC%82%E5%B8%B8%EF%BC%89.md)|多源安装状态|CLI-MIRROR、SDK-05|通过|
|[SDK-06](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/ruyi%E7%89%88%E6%9C%AC%E6%9B%B4%E6%96%B0%E6%8F%90%E7%A4%BA.md)|更新提示|SDK-06、SDK-CHANNELS|通过|
|[SDK-07](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E4%B8%8B%E8%BD%BD%E8%BF%9B%E5%BA%A6%E6%98%BE%E7%A4%BA%E7%9A%84%E8%BD%AF%E4%BB%B6%E5%8C%85%E5%A4%A7%E5%B0%8F%E4%B8%8D%E4%B8%80%E8%87%B4.md)|下载大小一致性|SDK-07、SDK-DOWNLOAD、CLI-CURL|断言失败 · real-ui SDK-DOWNLOAD|
|[SDK-08](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E4%B8%BB%E9%A1%B5%E6%8F%92%E4%BB%B6%E5%BC%95%E5%AF%BC.md)|首次引导|SDK-WELCOME、SDK-08|通过|
|[SDK-09](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E5%8C%85%E6%9B%B4%E6%96%B0%E5%A4%B1%E8%B4%A5%E6%8F%90%E7%A4%BA%E6%94%B9%E7%89%88.md)|更新索引失败|OFFLINE-UPDATE、SDK-09|通过|
|[SDK-10](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E5%8C%85%E6%A0%91%E6%90%9C%E7%B4%A2%E4%BC%9A%E5%B0%86%E8%BE%93%E5%85%A5%E5%BC%BA%E5%88%B6%E8%BD%AC%E4%B8%BA%E5%B0%8F%E5%86%99.md)|搜索保留大小写|SDK-10、PKG-CLEAR|通过|
|[SDK-11](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E5%A4%9A%E7%89%88%E6%9C%AC%E7%AE%A1%E7%90%86.md)|管理多个版本|SDK-11|阻塞或异常 · fixture-ui SDK-11|
|[SDK-12](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E6%90%9C%E7%B4%A2%E6%9C%89%E7%BB%93%E6%9E%9C%E6%97%B6%E4%BB%8D%E6%8F%90%E7%A4%BA%E6%9C%AA%E6%89%BE%E5%88%B0%E7%BB%93%E6%9E%9C.md)|搜索有结果却报空|PKG-271|通过|
|[SDK-13](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E7%89%88%E6%9C%AC%E5%88%87%E6%8D%A2%E8%BF%87%E7%A8%8B%E4%B8%AD%E4%B8%AD%E8%8B%B1%E6%96%87%E5%88%87%E6%8D%A2%E4%B8%8D%E7%81%B5%E6%B4%BB.md)|版本切换后的翻译|SDK-13|已知限制 · Windows toast SDK-13、Windows banner SDK-13|
|[SDK-14](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E8%87%AA%E5%8A%A8%E6%A3%80%E6%B5%8B%E4%B8%8E%E5%AE%89%E8%A3%85.md)|自动检测与安装|SDK-14|通过|
|[SDK-15](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E8%B7%AF%E5%BE%84%E5%BC%B9%E7%AA%97.md)|检测路径提示|SDK-15|通过|
|[SDK-16](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E8%BF%87%E4%BD%8E%E7%9A%84%E5%A6%82%E6%84%8F%E7%89%88%E6%9C%AC%E6%97%B6%E6%98%BE%E7%A4%BA%E6%8F%90%E7%A4%BA.md)|低版本警告前缀|SDK-16、SDK-BOUNDARY|阻塞或异常 · fixture-ui SDK-16|
|[PKG-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/wlink%E4%B8%8D%E5%8F%AF%E8%A7%81.md)|wlink 丢失|PKG-272|通过|
|[PKG-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/%E4%BB%93%E5%BA%93%E7%AE%A1%E7%90%86.md)|软件源管理|PKG-02|通过|
|[PKG-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/%E5%AE%89%E8%A3%85%E5%A4%B1%E8%B4%A5%E7%9A%84%E9%94%99%E8%AF%AF%E6%8F%90%E7%A4%BA%E4%B8%8E%E9%87%8D%E8%AF%95.md)|安装失败与重试|PKG-03、PKG-RETRY|通过|
|[PKG-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/%E6%90%9C%E7%B4%A2%E5%B9%B6%E4%B8%80%E9%94%AE%E5%AE%89%E8%A3%85%E5%8C%85.md)|搜索并安装|PKG-04|通过|
|[PKG-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/%E6%9F%A5%E7%9C%8B%E5%AE%89%E8%A3%85%E8%BF%9B%E5%BA%A6%E4%B8%8E%E7%BB%93%E6%9E%9C%E7%8A%B6%E6%80%81.md)|安装进度与结果|PKG-04、SDK-DOWNLOAD|断言失败 · real-ui SDK-DOWNLOAD|
|[BUILD-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E5%8C%85%E6%8F%8F%E8%BF%B0.md)|包描述|BUILD-DESC、BUILD-01|通过|
|[BUILD-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E5%AE%89%E8%A3%85%E5%A4%B1%E8%B4%A5%E6%8F%90%E7%A4%BA%E6%94%B9%E7%89%88.md)|安装失败详情|PKG-03、BUILD-02|通过|
|[BUILD-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E6%9E%84%E5%BB%BA%E5%B9%B6%E7%94%9F%E6%88%90%E4%BA%A7%E7%89%A9.md)|构建产物|VENV-04|通过|
|[BUILD-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E6%9E%84%E5%BB%BA%E6%8F%90%E9%86%92.md)|构建提醒|BUILD-04、VENV-04|通过|
|[BUILD-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E6%BA%90%E7%A0%81%E5%8C%85%E6%8F%90%E5%8F%96.md)|提取源码|BUILD-05|通过|
|[NEWS-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E4%B8%A4%E7%AB%AF%E6%96%B0%E9%97%BB%E9%98%85%E8%AF%BB%E7%8A%B6%E6%80%81%E4%B8%8D%E4%B8%80%E8%87%B4.md)|新闻已读同步|NEWS-01|通过|
|[NEWS-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%89%93%E5%BC%80%E6%96%B0%E9%97%BB%E5%8D%A1%E7%89%87.md)|打开新闻卡片|NEWS-02|通过|
|[NEWS-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%90%9C%E7%B4%A2%E5%85%B3%E9%94%AE%E8%AF%8D.md)|新闻搜索|NEWS-03|通过|
|[NEWS-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%96%B0%E9%97%BB%E4%B8%AD%E8%8B%B1%E6%96%87%E8%AF%AD%E8%A8%80%E5%88%87%E6%8D%A2.md)|新闻语言切换|NEWS-02|通过|
|[NEWS-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%96%B0%E9%97%BB%E5%8A%A8%E7%94%BB.md)|新闻加载动画|NEWS-02|通过|
|[NEWS-06](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%96%B0%E9%97%BB%E7%BC%93%E5%AD%98.md)|离线新闻缓存|NEWS-06|通过|
|[NEWS-07](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%9F%A5%E7%9C%8B%E4%BB%85%E6%9C%AA%E8%AF%BB.md)|仅未读新闻|NEWS-07|通过|
|[NEWS-08](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E8%B7%9F%E8%B8%AA%E9%98%85%E8%AF%BB%E7%8A%B6%E6%80%81.md)|跟踪阅读状态|NEWS-02|通过|
|[VENV-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/emulator%E6%8E%92%E5%BA%8F%E6%84%8F%E4%B9%89%E4%B8%8D%E6%98%8E.md)|模拟器排序|VENV-01|通过|
|[VENV-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/sysroot%E9%85%8D%E7%BD%AE%E8%BE%93%E5%85%A5%E9%9D%9E%E6%B3%95%E5%AD%97%E7%AC%A6.md)|非法 sysroot|CLI-SYSROOT、VENV-02|通过|
|[VENV-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E5%88%9B%E5%BB%BA%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83.md)|创建虚拟环境|VENV-03|通过|
|[VENV-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E5%8F%AF%E8%A7%86%E5%8C%96build%20project%E7%BC%96%E8%AF%91.md)|可视化交叉编译|VENV-04|通过|
|[VENV-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E6%9C%80%E6%96%B0%E7%89%88%E5%B7%A5%E5%85%B7%E9%93%BE%E6%8E%92%E5%BA%8F%E9%97%AE%E9%A2%98.md)|工具链版本顺序|VENV-05|通过|
|[VENV-06](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E7%AE%A1%E7%90%86%E5%92%8C%E6%BF%80%E6%B4%BB%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83.md)|环境生命周期|VENV-06|通过|
|[VENV-07](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E8%87%AA%E5%8A%A8%E6%A3%80%E6%B5%8B%E5%B9%B6%E5%88%97%E5%87%BA%E7%8E%B0%E6%9C%89%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83.md)|环境自动发现|VENV-07|通过|
|[VENV-08](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E9%85%8D%E7%BD%AEsysroot.md)|配置 sysroot|VENV-SYSROOT、CLI-SYSROOT、VENV-03|通过|

## 后续建议

1. 跟踪 #304，保留 0.55.0 的真实失败证据。上游发布修复版本后按相同安装步骤复验，比较 CLI 与 UI 进度和实际安装状态。
2. 将 SDK-11 的明确限流日志纳入有限重跑条件，保留其他异常。将矩阵里的任务级异常与用例级失败分开显示。
3. 保留 #231 历史对照、无欢迎页启动差异和零速剩余时间观察项。遇到重复限流时单独复验受阻场景，不自动放宽断言。
4. 当前为 P1 验收快照。未合并 main，未启用定时运行或进入 P2。

## 证据复核

下载本次 Actions 批次的全部产物，保留 results-* 子目录。使用同一测试提交执行 [矩阵汇总](stability.md#单次矩阵)。报告包括 report.json、report.md、raw.log、界面截图和 CLI 的 progress.log。首次限流重跑另存 attempt-1.json。产物保留 7 天，关联的 JSON 摘要随本报告保存。Windows 原始截图保留本机。
