# 0.1.9-beta.1 探索式测试审核记录

2026-12-17 · [发行说明](https://github.com/ruyisdk/ruyisdk-vscode-extension/releases/tag/0.1.9-beta.1) · [相对 0.1.8 的源码差异](https://github.com/ruyisdk/ruyisdk-vscode-extension/compare/0.1.8...0.1.9-beta.1)

本地 Codex 阅读变更、设计断言并编写测试。GitHub Actions 在 Ubuntu 24.04 上运行官方 VSIX。固定回归和新增专项均无需模型参与判定。以下专项各独立运行，结果不计入常规矩阵。

|变更与测试|证据和边界|
|---|---|
|英文数量标签|[BETA-COUNT](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50019279354) 通过。ExTester 展开固定索引中的 emulator 和 board-util，两个分类均显示 1 package，qemu 与 wlink 分别显示 (1 version) 和 (2 versions)。未覆盖多包分类的复数。|
|隐藏上下文命令|[HOST](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50019685440) 通过。读取已激活插件的清单，六个命令保留声明且 commandPalette 条件为 false。核对包、虚拟环境的右键入口及软件源管理标题入口。未实点六个命令。[首次检查](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50019286060) 误要求四个软件源命令都在树节点菜单，两版均无该声明。|
|安装中取消|[BETA-CANCEL](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50019625539) 通过。真实 UI 确认安装 gcc，确认模拟进程存活，点击进度通知的 Cancel，在 45 秒自然超时前退出。未证明真实下载的缓存清理。|
|无可用工具链|[BETA-EMPTY](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50020027302) 通过。真实创建向导选择 generic，模拟 CLI 返回空工具链列表，出现 No toolchains are available on the current host. 且未调用 venv 创建。|

## 待审核的下载问题

用真实 Ruyi 0.55.0，打开 Packages，搜索 qemu-system-riscv-upstream，展开并安装 11.0.0-ruyi.20260421，在下载时观察进度通知。预期可看到随传输变化的进度。[矩阵](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50018622626) 的 results-real-ui 产物内，SDK-DOWNLOAD.json.result 记录 101 个进度样本，从 0 到 95,720,659 字节。通知采样仅见 Starting installation 和安装成功。可核对 install.stderr 与对应截图，单张完成截图无法证明实时行为。

与 [#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304) 现象一致，建议沿用原 Issue。0.1.8 [历史记录](archive/p2-50012997270.json) 同一用例失败于总量不一致，不能据相同用例名认定为同一原因。

[独立复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50020283926) 也记录 101 个样本，最终字节数一致，同样只见开始与成功。两次均触发“无可见下载进度”断言。建议维护者核对 [进度跟踪代码](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/0.1.9-beta.1/src/common/helpers.ts) 选择的解析器与 0.55.0 实际输出格式。 源码以 0.56.0 为分界，0.55.0 走 parseCurlProgressDetails，实际收到 JSON。

## 尚待验证的变化

- 开发板文档选取多行代码，复制后逐字符比对剪贴板，检查空格和换行。
- 对已读、未读新闻分别打开右键菜单，检查移除项及保留操作。切换缓存目录后重新打开新闻。
- 同一工具链选择两个版本，检查互斥和最终 CLI 参数。用不可安装的版本检查过滤。
- 首次启动后延迟使 Ruyi 可用，核对更新触发次数。无 bash 环境验证 sh 回退。
- 长路径提取核对路径展示与落盘结果。慢速安装跨越旧超时阈值，核对取消与自然完成两条路径。

## 回归统计口径

按矩阵中实际指向 0.1.9-beta.1 的插件测试报告统计，54 项组合中 53 项通过、1 项失败。真实 Ruyi UI 主组 25/26。SDK-BOUNDARY 第一次预检 GitHub 额度为零，自动重试后实际执行通过。历史版本、升级对照、独立复验及四项探索检查不重复计入。

对照 0.1.8 归档，PKG-271 和 PKG-272 在固定数据和真实后端均转为通过。PKG-04、PKG-RETRY、SDK-05、SDK-07、SDK-16、SDK-BOUNDARY 也通过。版本间结果变化仅说明本次场景表现，不能推断所有路径均已修复。
