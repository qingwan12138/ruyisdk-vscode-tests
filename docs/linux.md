# Linux 跨发行版兼容性测试

[Linux compatibility 工作流](../.github/workflows/linux.yml) 独立于常规回归。所有目标使用 Linux x86_64、真实 Ruyi CLI、官方 VSIX 和 Xvfb。固定回归仍由 Ubuntu 24.04 执行。

|distro|执行环境|
|---|---|
|ubuntu-22.04|GitHub 托管的 Ubuntu 22.04|
|ubuntu-24.04|GitHub 托管的 Ubuntu 24.04|
|debian-12|debian:12|
|debian-13|debian:13|
|fedora-44|fedora:44|
|openeuler-24.03|openeuler/openeuler:24.03-lts|

后四项运行在 Ubuntu 24.04 主机上的非特权 Docker 容器中。测试进程使用普通用户，依赖库和图形环境来自被测发行版，共享主机内核。结论限于容器用户空间，不能外推到原生桌面、内核、设备访问或系统服务。openEuler 使用宿主机的 Xvfb，通过 X11 套接字和只读授权文件连接。其余环境在被测系统内启动 Xvfb。每次运行可在 target.txt 查看基础镜像摘要，在 os-release 核对实际系统。

## 运行方式

在 Actions 选择 Linux compatibility → Run workflow，选择一个发行版或 all。也可使用 GitHub CLI。

```sh
gh workflow run linux.yml --ref codex/p2-8-linux -f distro=all -f version=0.1.9-beta.1 -f ruyi_version=0.55.0 -f profile=smoke
gh workflow run linux.yml --ref codex/p2-8-linux -f distro=debian-13 -f profile=extended -f case_id=VENV-03 -f version=0.1.9-beta.1
```

开发分支验证期间请指定上述 --ref，合并后改用 main。兼容性工作流仅手动触发。建议比较不同发行版时明确指定相同的插件标签。latest 选择最新正式版。历史版本的已知失败仍按实际断言记录。

|组别|用例|检查内容|
|---|---|---|
|smoke|HOST|激活、命令注册和真实 CLI 调用|
|smoke|PKG-271|真实 UI 搜索 qemu 并检查提示和结果|
|smoke|CLI-PKG|直接通过 CLI 安装和卸载 wlink，不经过插件|
|smoke|PKG-04|UI 搜索并安装 wlink，交叉核对通知、CLI 和包树|
|extended 增加|SDK-DOWNLOAD|对比真实下载输出与界面进度|
|extended 增加|VENV-03|通过向导创建虚拟环境并验证激活脚本和编译器|

每条用例独立准备 CLI 和索引。case_id 可筛选所选组中的单项。环境初始化、工具链下载、网络或包缺失都可能导致测试未完成。任务失败后仍上传可用证据，不回退到 fixture。

## 结果

在 Actions Summary 查看各目标表格，下载对应 linux-发行版 产物。compatibility.json 记录逐项状态；原始 report.json、report.md、raw.log 和截图提供判定依据。环境准备失败时先查构建日志和 compat.log。缺少预期报告将标为未执行并使任务失败。产物保留 14 天。

## 首次六环境验证

[扩展矩阵](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50763326750) · [逐项摘要](archive/linux-50763326750.json) · [Ubuntu 24.04 单项复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50764797196)

测试提交 f830d64，VS Code 1.149.0，插件 0.1.9-beta.1，Ruyi 0.55.0。六个环境的 HOST、PKG-271、CLI-PKG、PKG-04、VENV-03 均通过。共 36 项组合，30 项通过、5 项断言失败、1 项环境超时。完整矩阵未通过。

SDK-DOWNLOAD 在 Ubuntu 22.04、Debian 12 和 13、Fedora 44、openEuler 24.03 均采集到 101 个进度样本并成功安装，但界面未显示实时进度，与 [#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304) 一致。Ubuntu 24.04 首跑与单独复验均超时，复验结束前最后一条进度为 70,844,416 / 95,720,659 字节，不计入断言失败或通过。复验不重复计数。

验证后移除了开发分支的临时 push 触发器，保留手动入口。未改动原有固定回归、断言或定时任务。

## Ubuntu 24.04 下载等待修复

[代码与测试](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/6cf440c) · 仅调整 SDK-DOWNLOAD 的等待与诊断。原矩阵结果保留。

读取两次超时的 install.stderr，按首末 downloadprogress-v1 时间戳计算。95,720,659 字节的目标分别传到 67,010,560 和 70,844,416 字节，相邻进度记录最长间隔分别为 11.38 和 11.75 秒。超时后收尾期间仍有输出。两次均持续传输，无法据此归因于 Ubuntu 系统。原 265 秒固定等待会在慢速传输期间提前中止测试。

新逻辑只在当前安装的有效 CLI 字节数创出新高时重置 265 秒无进展计时，等待总上限为 600 秒。独立保留成功通知、安装版本、CLI 和包树状态、界面进度及总量断言。重复、倒退和残缺的进度行不能续时。Mocha 与整组进程超时同步留出空间。

### 真实复测

三次独立 Ubuntu 24.04 任务均使用 0.1.9-beta.1、Ruyi 0.55.0 和同一修复提交。下表时长取自 SDK-DOWNLOAD.json.result 中的 actual.transfer.elapsedMs，为完成通知前最后一次轮询时间。

|Actions|等待时间|下载和安装|实时进度断言|
|---|---:|---|---|
|[兼容性工作流](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50768909475)|129.2 秒|完成|失败|
|[回归工作流](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50768916080)|177.6 秒|完成|失败|
|[包管理模块单项](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50768922964)|221.3 秒|完成|失败|

三次均有 101 条进度样本，CLI 下载到 95,720,659 字节，UI 仅采到开始和成功通知，复现 [#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)。三次都未超时，三次用例均未通过。

三次在线传输都快于旧阈值。超过 265 秒的续等逻辑另以两份历史日志按原时间间隔回放和本地单元测试验证。回放到第 270 秒时仍在等待，停止增长满 265 秒时触发超时。回放不计为真实下载。
