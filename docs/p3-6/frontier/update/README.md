# S053 · 关闭提醒后主动更新

[初次失败 51959970446](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51959970446) · [复验通过 51961448568](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51961448568) · [固定模块与判定器](../../../../src/frontier/update-host-proof.ts) · [旧配置迁移复算](../../../../src/frontier/lab-update.ts)

Ubuntu 24.04 x86_64 和 Xvfb 中的真实 VS Code 1.149.0 扩展宿主加载固定的上游模块。发行服务、CLI 与更新进程由测试控制，未安装真实 0.56.0，也未运行 pipx。

1. [收到 0.55.0 的升级提示](prompt.png)后选择稍后处理。静默检查没有重复提醒。
2. 经状态栏重新打开[管理列表](manage.png)，选择稳定版 0.56.0，检查没有把较高的预发行版作为正式升级目标。
3. 操作[原生更新方式选择器](methods.png)，核对进度、模拟 pipx 调用与[成功通知](success.png)。
4. 确认路径和更新开关在原生设置 API、全局配置和落盘文件中一致，七个截图阶段与结束后的设置文件摘要均未变。

首轮业务操作已完成，文件完整性断言失败。原始配置摘要以 `4eccc7b9` 开头。按 VS Code 的两次设置迁移，将主题名 `Default Light Modern` 迁移到 `Light Modern`、将 `extensions.autoUpdate` 从布尔值 `false` 迁移到字符串 `off`，先后重算出首轮现场的 `74fdcc59` 和 `526a31e1`。这是测试配置误报。复测改用当前的等价设置值，加载被测模块前校验完整初始配置并等待稳定，保留整文件断言，拒绝未知设置变化。

另有[真实 VSIX 与 CLI 对照 51954098067](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51954098067)，从 0.54.0 进入 0.55.0 更新方式页后取消。该对照没有完成软件升级。
