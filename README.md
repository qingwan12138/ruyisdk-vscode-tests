# RuyiSDK VS Code 扩展自动化测试

[![回归状态](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/workflows/p0.yml/badge.svg?branch=main)](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/workflows/p0.yml) ![Node.js](https://img.shields.io/badge/Node.js-24.22.1-417e38) · [更新记录](CHANGELOG.md)

状态徽章显示 main 最近一次常规回归工作流的结果，可能只包含单项复测。跨发行版测试有[独立运行记录](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/workflows/linux.yml)。

[快速开始](#快速开始) · [运行指南](docs/running.md) · [版本联动与平台看板](docs/release-monitor.md) · [用例清单](docs/cases.md) · [跨版本验收](docs/p3-1-final.md) · [平台基线](docs/p2-9-final.md) · [在线看板](https://qingwan12138.github.io/ruyisdk-vscode-tests/) · [通知与审核](docs/dashboard.md) · [历史报告](docs/archive/) · [Apache-2.0](LICENSE)

本项目为 [RuyiSDK VS Code 扩展](https://github.com/ruyisdk/ruyisdk-vscode-extension)提供独立的回归测试。可以验证发行版、本地 VSIX 或指定源码提交，检查扩展能否正常激活、界面操作是否符合预期，以及侧栏显示是否与 [Ruyi CLI](https://github.com/ruyisdk/ruyi) 的实际结果一致。

测试覆盖 SDK 管理、软件包、源码提取与编译、新闻和虚拟环境五个模块。用例源自 [52 份手动测试记录](docs/manual52.md)。项目使用 TypeScript、Mocha、[微软扩展测试工具](https://code.visualstudio.com/api/working-with-extensions/testing-extension) 和 [Red Hat ExTester](https://redhat-developer.github.io/vscode-extension-tester/)。

[跨平台兼容性测试](docs/linux.md) · 8 个 Linux 环境和 1 个可选的 macOS ARM64 实验环境。

**固定回归无需模型。** 开发分支提供可选的[本地 Codex CLI 规划](docs/p3-2.md)和[受控测试与复测](docs/p3-6/README.md)。可查看[实际生成的 TypeScript 补丁和截图](docs/p3-6/author/README.md)、[P3 验收报告](docs/p3-final.md)及[开发计划与限制](docs/p3.md)。

## 双版本验收与看板

在 `codex/beta1-issues` 分支选择 `monitor`，将 `ruyi_version` 填为 `both`。下列命令同时核验 Ruyi 正式版和领先的预发行版。没有领先版本时会明确报错。

```sh
gh workflow run p0.yml --ref codex/beta1-issues -f mode=monitor -f version=0.1.9-beta.1 -f ruyi_version=both
```

双版本完整矩阵共计划 **950 项**。主环境和专项为 2 × 73 项，平台组 796 项，补充版本对照 8 项。平台组只执行适用的真实后端用例，每个 CLI 版本在三种原生 Ubuntu 环境各 49 项、五种 Linux 容器各 45 项、macOS ARM64 实验组 26 项。同一用例跨平台会重复计数。另列 8 项历史对照，独立用例按编号去重。[矩阵设计与历史证据](docs/p3-1-11.md)。

日常修复优先用 `case_id`、`module` 或指定平台定向验证。新版本验收或公共执行链路大改时再运行完整矩阵。首轮与后续补测分列，避免混合不同提交的结果。

下载分支产物 `p2-preview`，解压打开 `index.html`。按插件、CLI、系统、架构、模块、结果和执行范围交叉筛选，展开匹配明细查看日志。Issue 追踪支持按编号、标题、用例和开关状态查询。手测映射按版本组合列出每项证据。独立补测按源批次列出，保留原始失败和环境异常。公开看板只在 main 发布。

## 快速开始

### 在 GitHub 上运行

无需本地 Linux 环境。拥有仓库写入权限的用户可直接运行 [RuyiSDK regression](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/workflows/p0.yml)。其他用户可先 Fork 本仓库，在自己的仓库中启用 Actions。

1. 打开 **Actions → RuyiSDK regression → Run workflow**，选择 `main` 分支。
2. 按下表选择一种场景。首次使用建议运行第一行，其余参数保留默认值。
3. 运行结束后，在该次运行的 **Summary** 查看结果，从 **Artifacts** 下载报告和截图。

| 场景 | mode | version | backend | case_id |
| --- | --- | --- | --- | --- |
| 检查最新正式版安装与激活 | `host` | `latest` | `fixture` | 留空 |
| 在 VS Code 侧栏搜索并清除关键词 | `ui` | `latest` | `fixture` | `PKG-CLEAR` |
| 用真实 Ruyi 安装软件包并核对侧栏 | `ui` | `latest` | `real` | `PKG-04` |
| 复现历史问题并与修复提交对照 | `baseline` | 固定版本 | `fixture` | 留空 |
| 独立检查断网更新、离线新闻和安装失败 | `offline` | `0.1.8` | `real` | 留空 |
| 采集版本差异、全量回归和跨平台验证 | `monitor` | `latest` 或当前发行标签 | 由任务指定 | 留空 |
| 扩展测试、版本交叉对照和异常恢复 | `depth` | 明确标签，如 `0.1.9-beta.1` | `real` | 留空 |
| 重新验证当前正式版、开发版与兼容性组合 | `force` | 自动发现 | 由任务指定 | 留空 |
| 运行完整回归矩阵 | `matrix` | `latest` | 由任务指定 | 留空 |

工作流默认模式为 `baseline`。完整矩阵请将 `module` 保持为 `all`。手动 `matrix` 包含 14 个矩阵任务（含历史对照）和 5 个独立联网任务。自动回归 `force` 使用 10 个正式版矩阵任务和 5 个联网任务，另按实际版本安排专项检查。联网任务首轮通过时，对应的重试任务显示为 `skipped`。真实后端默认使用 Ruyi `0.55.0`，下载工具链可能需要数百 MiB 流量。[自动回归指南](docs/automation.md)介绍版本发现、兼容性组合和独立复验。每日定时检查已暂停，可手动运行 `auto` 检测并测试新版本组合。

### 从上游 Issue 找测试

在 RuyiSDK regression 工作流中选择 `issues` 查看缺少对应测试的上游记录，或选择 `issue-test`，在 `case_id` 填入上游编号，例如 `312`，执行已关联的固定测试。查看 [Issue 清单、触发方式与限制](docs/issue-queue.md)。选择 `issue-audit` 可复验已关联的 UI 用例并保存独立记录。未映射的报告进入待补清单，当前不调用模型。

### 验证一个新版本

**新版本先做全量验证。** `monitor` 采集发行说明、标签差异、提交及 PR，在 Ubuntu 24.04 执行 73 项主环境检查，另跑平台组、交叉组合及固定历史对照。这里的 `latest` 优先选择领先于正式版的最新预发行版。若只需正式版，请填写具体标签。首次使用建议先运行 `plan` 查看自动调度的候选组合。

**插件和 CLI 两个上游独立跟踪。** `auto` 发现插件新正式版、领先预发行版或 Ruyi 新正式版时，为待测组合安排全量回归。领先的 CLI 预发行版还会搭配当前插件正式版单独验收。主线提交探测、固定历史对照、旧版交叉检查独立计数。只想快速检查三项可选 `core`。首次运行和 `force` 可能产生多个完整矩阵，建议先看计划。

**需要排查兼容性时运行深度验收。** `depth` 使用真实 CLI，在八个 Linux 环境测试目标组合，并在 Ubuntu 24.04 对照两版插件和两版 CLI。参数 `reference` 指对照插件，`alternate` 指对照 CLI。四个版本都使用明确标签。以下命令可在已登录 GitHub CLI 的仓库目录中运行。

```sh
gh workflow run p0.yml --ref main -f mode=monitor -f version=latest -f ruyi_version=0.55.0
gh workflow run p0.yml --ref main -f mode=depth -f version=0.1.9-beta.1 -f reference=0.1.8 -f ruyi_version=0.55.0 -f alternate=0.56.0-beta.20261217
```

这里的 `depth` 是独立专项入口。一个深度批次包含 48 项 Linux 扩展验证、12 项补充对照和 6 项边界与恢复验证。版本交叉表复用主组合中的 4 项。不同场景会重复运行同一用例，请勿将执行次数当成独立用例数。大文件下载消耗较多流量，深度验收只按需触发。

| 想了解什么 | 查看哪里 |
| --- | --- |
| 该版本改了什么 | `changes-版本号` 中的 `changes.json` |
| 平台、版本对照及独立用例覆盖率 | 解压 `p2-preview`，打开 `index.html`，选择版本并展开环境 |
| 不同插件和 CLI 组合表现如何 | `p3-depth-review/summary.md` 和 `results.json` |
| 异常是否有上游记录 | 查看审核项、候选 Issue 及原始运行附件。草稿需人工审核，不会自动提交 |

[0.1.9-beta.1 新增问题回归](docs/beta1-issues.md) · [运行和回放说明](docs/release-monitor.md) · [完整回归与镜像实测](docs/p3-1-8.md) · [深度验收结果与限制](docs/p3-1-final.md)。这些检查使用预先编写的断言，不需要模型密钥。变更采集不会自动生成新功能用例。

### 为新版本设计测试

在已安装依赖、已登录 GitHub CLI 的本机运行。前两条命令只采集并检查输入。最后一条需要本地 Codex CLI 已用 ChatGPT 登录，首次运行会使用 Codex 额度。

```sh
npm run p3:discover -- 0.1.8 0.1.9-beta.1 0.55.0
npm run p3:plan -- --from 0.1.8 --to 0.1.9-beta.1
npm run p3:plan -- --from 0.1.8 --to 0.1.9-beta.1 --provider codex-cli --catalog
```

第一轮只看变更，第二轮独立对照用例目录。以上命令只生成设计，终端会显示 JSON 和中文报告路径。后续执行另需经过输入和动作校验。看板只按实际证据判定，保留未测项、失败和阻塞。

在 `0.1.8 → 0.1.9-beta.1` 的[版本探索](docs/p3-final.md)中，82 个场景均有相关证据，**50 项完整判定，32 项部分判定**。完整判定也包含断言失败。原有 57 项和后补的 25 项分别保留，后者核心末轮 19 项通过、6 项断言失败。[逐项覆盖表](docs/p3-6/frontier/coverage.md)列出每项的实测范围和限制。

[虚拟环境创建向导](docs/p3-6/frontier/wizard/README.md)覆盖中英文错误提示、改选配置、多版本筛选、键盘全选和失败重试。7 次真实界面执行使用模拟 Ruyi，真实 Ruyi 0.55.0 的版本切换对照单列。支持按编号定向复测和下载后核对截图、录屏与调用记录。

构建后可在仓库根目录离线复核这个快照，不需要模型、GitHub 登录或本机 Linux。

```sh
npm run p3:frontier
npm run p3:experience -- --issue 312 --json
```

用浏览器打开本地 `docs/p3-6/frontier/index.html`，可按风险、Issue 和用例编号筛选。GitHub 上直接阅读[中文验收报告](docs/p3-6/frontier/README.md)。此快照与 main 的常规回归看板分开。

[取消、重复安装与升级检查的定向复验](docs/p3-6/reach.md)演示如何把受控异常带到真实 VS Code 中复现，按进程记录、界面截图和版本对照核实。`npm run p3:verify` 可只读复核指定批次，无需重新运行回归。

### 按 Issue 或场景定向复验

要核实上游报告的原始操作，用 `p3:issue`。要检查相关的边界行为或比较新旧版本，用 `p3:probe`。以下命令均不触发 Actions。

```sh
npm run p3:issue -- --sample
npm run p3:issue -- --issue 312,313 --offline
npm run p3:board -- --sample
npm run p3:probe -- --case S038 --live --compare
npm run p3:probe -- --case S061 --confirm
```

- [#312、#313 原问题实测](docs/p3-6/original.md)可在 `reports/p3-reach/issues/sample.html` 查看十张操作截图。去掉预览命令的 `--offline` 可按编号或链接核对最新原文。未审核的问题仅可生成待审方案。
- [S035、S038、S061 边界场景与版本对照](docs/p3-6/probes.md)可在 `reports/p3-reach/sample.html` 查看。复验结论各自独立。
- 在已推送的受信开发分支上，在线预览命令追加 `--execute` 才会派发。中断后用对应入口的 `--resume <会话编号>` 找回已有运行。

[规划实测与漏项复核](docs/p3-2/0.1.9-beta.1/README.md) · [82 条测试设计](docs/p3-2/0.1.9-beta.1/scenarios.md) · [复现、离线核验与本地看板](docs/p3-6/README.md)

### 运行跨平台兼容性测试

打开 [Platform compatibility](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/workflows/linux.yml)，点击 **Run workflow**。选择分支 `main` 和 `distro=all`，填写同一组插件与 Ruyi 版本，即可比较七个 Linux x86_64 环境和一个 Linux ARM64 环境。

| 环境 | 运行方式 |
|---|---|
| Ubuntu 22.04、24.04 x86_64，Ubuntu 24.04 ARM64 | GitHub 托管的原生 runner |
| Debian 12、13，Fedora 44，openEuler 24.03 LTS，Arch Linux（均为 x86_64） | Ubuntu 主机上的 Docker 容器，验证发行版用户空间 |

基础组 `smoke` 检查插件激活、界面搜索、CLI 安装卸载和界面安装，共 32 项。扩展组 `extended` 另测下载进度和虚拟环境创建，共 48 项。两组均调用真实 Ruyi CLI。

```sh
gh workflow run linux.yml --ref main -f distro=all -f profile=smoke -f version=0.1.9-beta.1 -f ruyi_version=0.55.0
gh workflow run linux.yml --ref main -f distro=macos-15-arm64 -f profile=smoke -f version=0.1.9-beta.1 -f ruyi_version=0.55.0
```

单独运行 macOS 15 ARM64 时选择 `macos-15-arm64`，支持 `smoke`、`release` 和 `full`。已配置 Ruyi 0.55.0 和 0.56.0-beta.20261217 的 wheel 校验。该平台使用 PyPI wheel 和原生桌面，安装目标为 gnu-ruyisdk。

在 Actions Summary 查看逐项结果，下载对应发行版的产物核对日志与截图。详见[单项复测和兼容性报告](docs/linux.md)。

### 在本地运行

使用 Node.js 24.22.1（见 [版本文件](.nvmrc)）、npm 和 Git。Windows 还需 `curl`、`tar` 和 .NET Framework 4 的 C# 编译器。宿主和 UI 测试需要图形桌面，首次运行会下载 VS Code、扩展及所需工具。

```sh
git clone https://github.com/qingwan12138/ruyisdk-vscode-tests.git
cd ruyisdk-vscode-tests
npm ci
npm run checks
npm run cases
npm run test:host -- --version latest
```

`npm ci` 会自动编译 TypeScript。`checks` 检查测试框架自身，最后一条命令才会启动 VS Code 并验证扩展。修改源码后执行 `npm run build`。

```sh
# 验证指定发行版的单条 UI 用例
npm run test:ui -- --version 0.1.8 --case PKG-CLEAR

# 使用本地构建的扩展，运行软件包模块
npm run test:ui -- --vsix ./extension.vsix --module packages
```

桌面测试请串行运行。仅使用可信的 VSIX 和源码提交。断网测试及部分安装场景需要 Linux，推荐使用上面的 Actions 入口。

## 如何选择测试方式

| 入口 | 验证范围 |
| --- | --- |
| `test:host` | 在 VS Code 扩展宿主中检查安装路径、版本、激活、配置和命令 |
| `test:ui` | 操作真实 VS Code 窗口，检查侧栏、通知、命令面板和 Webview |
| `test:offline` | 使用真实 Ruyi 和插件，在隔离网络中核对更新失败详情、缓存新闻和安装失败后的状态 |
| `test:cli` | 直接运行真实 Ruyi，检查软件源、安装、卸载、虚拟环境及编译。此入口不启动 VS Code |

**`fixture`** 使用固定索引和模拟命令，便于复现特定数据或错误。宿主与 UI 用例仍使用真实 VS Code。商店搜索、在线指南等场景仍需网络。

**`real`** 在 Linux x86_64 和 ARM64 上下载官方 Ruyi 二进制包，在 macOS ARM64 使用独立 Python 环境，校验 SHA-256 和版本，隔离用户目录、缓存和索引。真实后端失败时不会切换到固定样本。

## 断网测试如何隔离

选择 `offline` 和 `real`，将模块保持为 `all`，可在三个独立的 Ubuntu runner 上执行 OFFLINE-UPDATE、NEWS-06 和 PKG-03。每项单独准备 CLI 索引、临时目录和 VS Code 窗口，进入仅有回环接口的网络环境。单项超时不会占用其他用例的执行时间。

PKG-03 按真实索引选择未安装的 QEMU 版本，核对下载失败、错误详情和安装状态。搜索 `wlink` 与分类缺失由 PKG-272 独立检查。

## 查看结果

本地结果写入 `reports/` 下的独立目录。先看中文 `report.md`，再用 `report.json` 核对测试对象、后端和逐项结果。排查失败时结合 `raw.log`、插件调用记录和界面截图。普通单项与异常场景的原始产物保留 7 天，平台报告、深度审核和看板预览保留 14 天。

- `failed` 表示实际结果与断言不符，需结合证据判断原因。
- `blocked` 表示前置条件不满足，例如 GitHub 限流。脚本错误、环境异常和未执行分别记录。
- 历史对照中的 `matched` 表示符合指定版本的历史表现。已知限制 `known-limit` 单独统计，不计入普通通过数。

[运行指南](docs/running.md) · [版本联动与平台看板](docs/release-monitor.md) 提供版本选择、完整命令及退出码说明。[P2.7 历史回归报告](docs/p2-7-final.md) 记录固定版本组合的执行结果、未通过项和对应证据，可用于比较后续版本。

## 反馈与贡献

测试脚本、环境配置或报告问题请提交到[本仓库 Issues](https://github.com/qingwan12138/ruyisdk-vscode-tests/issues)。请附上复现命令、操作系统、插件与 Ruyi 版本、用例编号及脱敏后的日志。怀疑是扩展问题时，可参考[证据整理指南](docs/issue-workflow.md)核对复现步骤和已有问题。

本项目采用 [Apache License 2.0](LICENSE)。
