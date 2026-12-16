# RuyiSDK VS Code 插件回归测试 · P0

测试 [RuyiSDK 插件](https://github.com/ruyisdk/ruyisdk-vscode-extension) 的两个固定构建。宿主和 UI 各自在新建的配置、工作区及扩展目录中安装同一份 VSIX。界面使用英文。测试只覆盖软件包树和搜索提示。

| 输入 | [PKG-271](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/271) · SDK-12 | [PKG-272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272) · PKG-01 |
| --- | --- | --- |
| 官方 0.1.8 的历史预期 | 可见 qemu 包同时提示无结果 | 初始分类缺 board-util，搜 wlink 明确报空 |
| 9c1d909 的历史预期 | 展开 emulator 后可见 qemu-user-riscv-upstream，提示 Searching 'qemu' | 展开 board-util → wlink，版本集合与样本一致 |

## 本地运行

使用 Node.js 24.22.1、npm、curl、tar。Ubuntu x64 需要 VS Code 桌面依赖、unzip、Xvfb 和 xauth。有桌面时可省去 xvfb-run。Windows x64 还需 .NET Framework 4 的 csc.exe，用于编译启动 Node 样本的薄封装。可设置 P0_CODE 指向已有的 1.149.0 程序本体。默认由微软测试工具下载。

```bash
npm ci
npm run cases
ref=9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7
xvfb-run -a npm run test:host -- --version 0.1.8
xvfb-run -a npm run test:host -- --commit "$ref"
xvfb-run -a npm run test:ui -- --version 0.1.8 --case PKG-271
xvfb-run -a npm run test:ui -- --commit "$ref" --case PKG-272
xvfb-run -a npm run test:ui -- --version 0.1.8
xvfb-run -a npm run test:ui -- --commit "$ref"
xvfb-run -a npm run baseline -- --version 0.1.8
xvfb-run -a npm run baseline -- --commit "$ref"
```

同一台桌面上请串行运行各条命令。多实例抢占资源时出现过初始视图等待超时，已单列为执行异常。Windows 如有临时目录清理失败，检查 cleanupError 和 raw.log，进程退出 2。

改动 TypeScript 后执行 `npm run build`。每次只选一个目标。普通回归命令全部通过退出 0，断言失败退出 1，参数错误、环境异常、定位失败或无测试退出 2。旧版两项失败时 Mocha 原始退出码为 2，由 CLI 按实际失败数量核对后归为断言失败。baseline 重新执行整组 UI 并另行核对历史特征、截图与退出码。匹配时命令返回 0，报告保留旧版 failed 和 exitCode 1。

## 证据边界

- [微软测试工具](https://code.visualstudio.com/api/working-with-extensions/testing-extension) 加载独立的 local-tests 测试入口。HOST 在运行实例中检查安装路径、ID、版本、激活、命令及配置，执行清除搜索。
- [Red Hat ExTester](https://redhat-developer.github.io/vscode-extension-tester/) 8.32.0 使用 VSBrowser、活动栏、工具栏、输入框和树节点对象，ChromeDriver 150.0.7871.124 驱动独立桌面。直接点击搜索按钮。由同一帧可见文字读取提示、节点与层级，等待视图展开、加载结束及内容稳定。超时、空白窗口、控件失效不能证明历史缺陷。
- 样本来自交接原型 desktop。预检执行 `fixtures/ruyi --porcelain list --name-contains wlink`，要求 0.1.0 和 0.2.0。随后清空调用记录，再核实插件调用。固定 CLI 返回 0.45.0，update 和 telemetry optout 在离线样本中不改变数据。没有覆盖真实包管理器、网络、安装包或编译。历史源码模拟不计入 UI。
- 首次获取上游发行包和指定源码快照时核对 SHA-256。对照构建在临时目录用上游锁文件执行 npm ci、npm run package，标称 0.1.8-beta.1。保留 .cache 中的包和本地构建摘要供两入口复用。需要重新构建时使用干净检出。跨平台构建的 VSIX 哈希可能不同。
- 每次输出到独立的 reports 子目录，含 report.json、中文 report.md、raw.log、calls.jsonl 及可用的宿主记录、截图和驱动日志。早期失败可能没有截图。路径和日志可能包含本机信息，请勿提交。

## 手动云端验收

在 Actions 选择 P0 RuyiSDK → Run workflow，或执行 `gh workflow run p0.yml --ref main`。两个 Ubuntu 24.04 作业独立执行宿主和历史对照。证据保留 7 天。仅手动触发，无模型调用。
