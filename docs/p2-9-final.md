# P2.9 跨平台兼容性验收

[运行指南](linux.md) · [新增平台初验](archive/p2-9-platforms.json) · [动态选包修复](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/7a87cf5)

统一使用 VS Code 1.149.0、插件 0.1.9-beta.1 和真实 Ruyi 0.55.0。Linux 基础组包含宿主激活、UI 搜索、CLI 安装卸载和 UI 安装。macOS 使用独立实验组，验证宿主、UI 搜索和 gnu-ruyisdk 安装卸载。wlink 缺少 Darwin ARM64 二进制包，未将其计为通过。容器结果仅覆盖发行版用户空间。

## 合并前验证

提交 0c55947 的 [八环境 Linux](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50788692350) 和 [macOS](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50788699420) 基础回归共 35/35 通过。

同一提交的 [Ubuntu ARM64](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50788706406) 和 [Arch Linux](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50788713531) 扩展组各 5/6。前者固定选取了没有 ARM64 构建的 QEMU，未进入下载；后者安装成功但无可见实时进度。

## 动态选包修复后的扩展回归

提交 7a87cf5 使用真实索引选择适配主机、未安装且未缓存的最新二进制包，要求有描述且下载大小至少 32 MiB。优先使用原 QEMU 目标，无候选时报告阻塞。

|平台|结果|下载目标|实际表现|
|---|---|---|---|
|[Ubuntu 24.04 ARM64](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50791217319)|5/6|gnu-plct-rv64ilp32-elf|安装成功，界面无实时进度|
|[Arch Linux](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/50791224246)|5/6|qemu-system-riscv-upstream|安装成功，界面无实时进度|

两个平台均记录到 101 个 CLI 进度样本，界面仅显示开始和成功，符合 [#304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)。VENV-03 均通过。扩展组包含基础用例，统计分开列示。基础回归不验证实时下载进度。
