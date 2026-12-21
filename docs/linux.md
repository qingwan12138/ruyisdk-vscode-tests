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
