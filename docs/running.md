# 运行指南

[返回项目首页](../README.md) · [用例清单](cases.md) · [矩阵汇总与专项验证](archive/stability.md)

## Windows 快速开始

使用 Node.js 24.22.1、npm、curl、tar 和 .NET Framework 4 自带的 csc.exe。默认自动获取 VS Code 1.149.0，也可以设置环境变量 P0_CODE 指向相同版本的 Code.exe。每条桌面测试请串行运行。

```powershell
npm ci
npm run checks
npm run cases
npm run test:host -- --version latest
npm run test:host -- --version 0.1.8-beta.1
npm run test:ui -- --version 0.1.8 --case PKG-271
npm run test:ui -- --vsix ./extension.vsix --module packages
npm run test:ui -- --commit 9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7 --case PKG-CLEAR
```

修改 TypeScript 后运行 `npm run build`。省略目标等同于 latest，查询 GitHub 最新非预发行版本。版本标签、完整上游提交、VSIX 路径三选一。历史和预发行标签需要上游提供带摘要的对应 VSIX。使用提交时在临时目录按上游锁文件安装和打包。运行前请确认来源可信。遇到 GitHub 匿名 API 限流时可将 RUYI_TEST_GH 指向已登录的 gh.exe。缓存位于 .cache，构建摘要只校验本地复用的一致性。

| 入口 | 验证对象 |
| --- | --- |
| test:host | [微软官方工具](https://code.visualstudio.com/api/working-with-extensions/testing-extension)加载已安装的 VSIX，验证 ID、路径、版本、激活、配置和命令 |
| test:ui | [Red Hat ExTester](https://redhat-developer.github.io/vscode-extension-tester/) 操作真实桌面、通知、侧栏及 Webview。默认英文 |
| test:setup | fixture 专用，分别验证未预装时的 Marketplace 搜索、中文工作台、双版本 PATH 和无 Ruyi 时的安装器失败 |
| test:upgrade | 独立 Windows 历史场景 SDK-13，使用中文语言包与 fixture，在同一配置下由 0.1.5 升至 0.1.6-beta.1。运行 npm run test:upgrade，不包含在 all，matrix 另做 Linux 对照 |
| test:offline | real 专用，预热索引后仅在标准 Actions Linux runner 启动独立断网桌面 |
| test:cli | real 专用，只运行真实命令行。此入口不安装插件，不计为插件覆盖 |
| test:channels | Linux 真实 PyPI 0.54.0 与官方二进制并存，检查提示、版本选择和重启持久化 |
| test:recovery | Linux 真实 CLI 在下载代理拒绝连接后原窗口重试，另测官方仓库与临时 Git 镜像 |
| test:all | 当前后端适用的全部普通回归。fixture 包含 host、ui、setup，real 包含 host、ui、offline、recovery、channels、cli |
| baseline | 固定历史对照，分别接受 0.1.8 和固定修复提交 |

用 `--module packages` 或 `--case PKG-271` 在对应入口筛选。模块还有 host、sdk、build、news、venv。每个入口默认运行该后端全部兼容用例。可用编号及后端见 `npm run cases`。手测编号与自动化执行编号可以多对一。汇总入口 all 与历史对照不接受用例筛选。Windows 适合构建、固定样本和普通宿主验证，真实后端、安装器失败、双版本 PATH 等 Linux 专用项目请使用 Actions。

## Linux 验证

以下命令需要已登录的 GitHub CLI 及工作流运行权限。请在自己的仓库目录中执行。[自动回归指南](automation.md)另列版本选择策略及手动预览方式。工作流文件为 [p0.yml](../.github/workflows/p0.yml)，默认使用 main。版本输入可填 latest、标签或完整提交。指定自己的 VSIX 请使用本地入口。

```powershell
$ref = "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7"
gh workflow run p0.yml --ref main -f mode=matrix -f version=$ref -f ruyi_version=0.55.0
gh workflow run p0.yml --ref main -f mode=baseline
gh workflow run p0.yml --ref main -f mode=ui -f version=latest -f backend=fixture -f case_id=PKG-271
gh workflow run p0.yml --ref main -f mode=ui -f version=$ref -f backend=real -f ruyi_version=0.55.0 -f module=packages
gh workflow run p0.yml --ref main -f mode=offline -f backend=real -f version=$ref
gh workflow run p0.yml --ref main -f mode=all -f backend=real -f version=$ref
gh run list --branch main
```

在包含离线隔离改动的分支上，`offline` 全组与矩阵均为每条离线用例创建独立任务。下载 `results-real-offline-<编号>` 中的报告，核对 `actual.interfaces`、`calls.jsonl` 和命令错误输出。指定 `case_id` 的单项运行仍使用 `results-regression`。CLI 一次选择多个离线用例时，会串行启动独立子进程，每项都有独立的隔离服务和报告。

[完整矩阵汇总步骤](archive/stability.md#单次矩阵)包括产物下载与逐项核对。

在 Ubuntu 24.04 上使用 Xvfb、ChromeDriver 150.0.7871.124 及 npm 缓存。独立任务最长 30 分钟，失败也上传 reports，保留 7 天。用 `gh run view RUN_ID --log` 和 `gh run download RUN_ID -D reports/cloud-RUN_ID` 复查。大工具链会消耗数百 MiB 下载流量，排查时优先单条执行。

- fixture 使用固定索引和模拟命令。API 和 UI 仍加载真正的插件。错误注入、版本前缀及 curl 进度样本只用于指定场景。
- real 从 [Ruyi Releases](https://github.com/ruyisdk/ruyi/releases) 下载 amd64 文件并核对 SHA-256、版本。在独立 HOME、XDG 目录初始化、关闭遥测、更新索引。测试完成清理。可传 `--backend real --ruyi-version 0.55.0`。失败直接报告，不切换样本。
- 插件只拿到临时记录器路径。记录器直传参数、标准流和退出状态。对照查询直接执行二进制，real 要求存在由 Code 发起且成功的指定二进制 list 记录。断网测试用 systemd 临时单元的 PrivateNetwork，桌面仍以普通 runner 用户运行，并检查只有 lo 接口。

## 历史对照与报告

工作流另提供独立的 [curl 进度对照和升级测试](archive/stability.md)，分别使用模式 `curl`、`upgrade`。

```powershell
npm run baseline -- --version 0.1.8
npm run baseline -- --commit 9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7
```

baseline 核对历史特征及截图。0.1.8 需同时复现 [#271](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/271) 的有包却报空、[#272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272) 的分类和搜索均缺失。对照提交要求两项通过。常规回归无预期失败豁免。

每次运行产生独立 reports 子目录，含 report.json、中文 report.md、raw.log 和适用的 preflight.jsonl、calls.jsonl、宿主记录、截图、插件及驱动日志。桌面启动前失败可能没有截图。脚本退出 0 表示通过或历史特征匹配，1 表示业务断言失败，2 表示参数、环境、脚本、前置条件、未执行或清理问题。查看 cases 和 counts 区分原因。断言失败需结合截图和日志归因。报告含本机路径，请勿提交原始产物。

## 汇总完整矩阵

在对应测试提交使用同版本用例清单。将一次矩阵下载至空目录，保留各 results-* 目录，不混入独立重跑。下例为 PowerShell。

```powershell
$run = "49973860308"
gh run download $run -D "reports/cloud-$run"
npm run report:matrix -- "reports/cloud-$run"
```

查看目录下的 matrix.md 和 matrix.json。任务异常、缺失、重复或断言失败会保留非零退出码。Linux 汇总默认将 SDK-13 标为证据不全。可在目录后追加同一提交的三份 Windows report.json 路径，分别来自[命令行、通知和横幅升级](archive/stability.md)。在 Windows 运行这三次测试之前设置 `$env:GITHUB_SHA = git rev-parse HEAD`，结束后移除该环境变量。

本地汇总不查询上游状态，已识别的历史特征交给 P2 发布流程在线复核。其他普通断言失败时，工具在对应 report.json 旁写入 draft-编号.md，使用本地截图。重新汇总会覆盖草稿，编辑前另存。核对实际步骤、版本、错误内容和截图，脱敏并检索已有问题后再按[预览流程](issue-workflow.md)替换为原生附件地址。不会自动上传或提交。
