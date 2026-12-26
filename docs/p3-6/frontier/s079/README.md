# [Bug] 将已激活的虚拟环境移出工作区并刷新后，状态栏仍显示原环境

## 问题描述

在 RuyiSDK 侧栏激活 `target`，再从插件外移走该目录。点击 `Detect Venvs` 后，侧栏已移除 `target`，左下角状态栏仍将它标为活动环境。

## 测试环境

- RuyiSDK VS Code 插件 0.1.9-beta.1、0.1.8
- Ruyi 0.55.0
- VS Code 1.149.0，英文界面
- Ubuntu 24.04 x86_64

## 复现步骤

1. 在空目录中执行以下命令，创建两个虚拟环境。

   ```bash
   ruyi update
   ruyi install toolchain/gnu-plct-rv64ilp32-elf
   ruyi venv --without-sysroot -t gnu-plct-rv64ilp32-elf generic target
   ruyi venv --without-sysroot -t gnu-plct-rv64ilp32-elf generic sibling
   ```

2. 用 VS Code 打开并信任该目录。在 RuyiSDK 侧栏的 `RuyiSDK Virtual Environment` 中，对 `target` 点击 `Activate Venv`。
3. 保持 VS Code 和终端打开。用文件管理器将 `target` 整个目录移到工作区外，保留 `sibling`。
4. 点击虚拟环境视图的 `Detect Venvs`，比较侧栏和左下角状态栏。等待数秒后再查看一次。
5. 关闭 VS Code，重新打开同一工作区。

## 预期结果

刷新后列表只保留 `sibling`，状态栏显示 `No Active Venv`。

## 实际结果

刷新后列表只剩 `sibling`，约 7.4 秒后状态栏仍显示 `✓ target`，`Build` 的提示也仍引用 `target`。重新打开工作区后，状态栏恢复为 `No Active Venv`。

## 对照测试与初步分析

[首次复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51947571104)后，在两个独立工作区分别用 [0.1.8 和 0.1.9-beta.1 复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51949872083)，结果一致。该现象在 0.1.8 已存在。与 [#107](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/107) 的终端手动切换场景不同，这里通过插件激活，全程没有手动执行退出命令。

[刷新命令](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/venv/refresh.command.ts#L10-L12)仅触发[环境树重载](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/venv/venv-tree.provider.ts#L28-L45)。[状态栏](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/venv/venv-statusbar.provider.ts#L23-L27)依赖活动环境变更事件，建议在刷新时同步检查原活动路径是否仍然有效。

## 测试截图

**激活后**，列表和状态栏均显示 `target`。

![激活 target](S079-active-activated.png)

**移走并刷新后**，列表只剩 `sibling`，左下角仍显示 `target`。

![刷新后状态栏未同步](S079-active-settled.png)

**重新打开工作区后**，左下角显示 `No Active Venv`。

![重开后状态栏恢复](S079-active-reopened.png)
