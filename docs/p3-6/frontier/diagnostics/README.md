# 软件包加载与构建诊断复核

**S043 可按[中文 Issue 草稿](S043.md)审核。S024 归入已有 [#285](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/285) 的补充证据。** 两项都保留原始断言失败，未向上游发帖或修改 Issue 状态。

五个作业均在 Ubuntu 24.04 x86_64、Xvfb、英文 VS Code 1.149.0 下运行官方 VSIX 和真实 Ruyi 0.55.0。受控条件分别是临时索引副本的内容和 VS Code 进程的 `PATH`。[证据摘要](evidence.json)列出各作业的提交、产物路径、判定、日志摘录及原件 SHA-256。

## S043 · 列表读取失败被显示为无搜索结果

[既有测试](../../index-refresh.md)用模拟 CLI 返回错误。本次在已成功载入官方索引的真实工作台中，保留搜索词 `p3-index-no-match-043`，通过命令面板执行 `RuyiSDK: Reload Package Tree UI`。每轮在单独的回环网络内完成，期间没有执行 `ruyi update`。

|真实 UI 作业|测试提交|正常、损坏、还原后的列包退出码|故障时的结果|
|---|---|---|---|
|[首次复现 51955931689](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51955931689)|[2317751](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/231775184a3651b589261aff488cda9bfb29dceb)|插件与独立 CLI 均为 0 → 1 → 0|断言失败，仍显示无结果|
|[单项复验 51956757978](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51956757978)|[0fa3139](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/0fa3139fa2012c4356dd95463097ff85d923e600)|插件与独立 CLI 均为 0 → 1 → 0|断言失败，仍显示无结果|

- 两轮均在独立临时缓存中将 1,584 字节的 `wlink` 清单只保留前 10 字节。插件日志和独立 CLI 均记录 `TOMLDecodeError`。恢复后原文件 SHA-256、仓库、包及版本清单都通过比对，搜索 `wlink` 显示两个版本。
- 每轮中，首次无匹配、正常重载、损坏后重载、重复搜索、还原后重载五张截图逐字节相同，两轮也相同。仅保留一张[故障截图](S043-index-fault.png)及一张[恢复后搜索截图](S043-index-final.png)。区分正常和故障必须结合 `calls.jsonl`、`S043-index-cli.jsonl` 及 `P3-FRONT-S043.json.result` 的 `actual.diagnostics`。通用失败截图采于恢复后，不能用来展示故障。
- 加载错误归属于真实插件的搜索提示。只观察到故障期间有一条无来源标记的加载中通知，不据此认定所有提示都缺失。[#271](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/271) 涉及已有可见结果仍提示为空，[#272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272) 涉及列表成功后缺分类。现有查重未发现直接覆盖本次条件的记录。
- 此项未比较 0.1.8，也没有验证索引为何会自然损坏。[临时副本操作](../../../../src/frontier/index-fault-data.ts)和[界面核对](../../../../src/frontier/index-fault.ts)只补证缓存已存在后的重新加载路径。

## S024 · 缺少 Shell 时通知指错可执行文件

[#285 的关闭说明](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/285#issuecomment-7614323441)关联 [#288](https://github.com/ruyisdk/ruyisdk-vscode-extension/pull/288)。原报告中日志指出缺少 Bash，通知却引导检查 cmake。本次同时让 `bash` 和 `sh` 无法从测试进程的 PATH 找到，构建步骤使用可单独执行的 `/usr/bin/printf`。两版均在通知中指错了程序，建议只在原问题下补充这一边界条件。

|真实 UI 作业|插件|构建输出|通知指向|恢复原 PATH 后|
|---|---|---|---|---|
|[51954968221 · S024-shell](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51954968221)|0.1.9-beta.1|`spawn sh ENOENT`|`/usr/bin/printf`|成功生成 `S024`|
|[51955931689 · S024-base-diagnostic](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51955931689)|0.1.8|`spawn bash ENOENT`|`/usr/bin/printf`|成功生成 `S024`|
|[51955931689 · S024-diagnostic](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51955931689)|0.1.9-beta.1|`spawn sh ENOENT`|`/usr/bin/printf`|成功生成 `S024`|

### 最少复验步骤

1. 使用[隔离构建规则](../../../../src/frontier/fallback.ts)，创建全新的测试工作区，不启用虚拟环境。规则设置 `useShell: true`，步骤通过 Shell 运行 `/usr/bin/printf %s S024 > artifact.txt`。每次构建前确认目标文件不存在。
2. 只为本次临时 VS Code 进程设置最小 PATH，保留其他必需工具，排除 `bash`、`sh`。不要移走系统文件或改变系统 PATH。单独启动两个解释器均返回 `ENOENT`，直接执行 `/usr/bin/printf %s S024` 仍返回 0 并输出 `S024`。
3. 在插件中触发构建，比较 RuyiSDK Build 输出和右下角通知。恢复原 PATH 后用同一测试配置重新启动 VS Code，再次构建并读取产物。

预期通知指出实际无法启动的 Shell。故障阶段进度正常结束、没有产物，但两版通知全文均为 `Build failed: could not start '/usr/bin/printf'. Is it installed and on PATH?`。截图中通知被省略，全文来自各自的 `P3-FRONT-S024.json.result`。恢复阶段均成功写入 `artifact.txt`，内容为 `S024`。

|[0.1.8 的进程选择](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/637f0c13f4f08d450726d5787195c47f818fcb01/src/build/build.service.ts#L360-L375)|[0.1.9-beta.1 的进程选择](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/build/build.service.ts#L360-L382)|
|---|---|
|![0.1.8 日志指向 bash，通知指向 printf](S024-base-none.png)|![测试版日志指向 sh，通知指向 printf](S024-beta-none.png)|

[正式版](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/637f0c13f4f08d450726d5787195c47f818fcb01/src/build/build.service.ts#L308-L315)和[测试版](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/build/build.service.ts#L308-L315)都在启动异常时把 `step.command` 放入通知，实际启动的是 Shell。没有证据表明这一诊断问题由测试版引入，也不能从双 Shell 缺失推出只缺 Bash 时回退失败。

### 两条需要分开解释的路径

- **非零探测。** 51954968221 的首段用临时 Bash 替身让 `--version` 和 `-c` 都退出 42，真实 `sh` 可用。轨迹依次为探测、构建，插件报步骤退出 42。[测试版判断](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/build/build.service.ts#L360-L365)仅检查 `result.error`。非零退出是否也应触发回退仍需确认，保留原断言失败，不把它算作双 Shell 缺失的第二次复现。
- **虚拟环境激活。** [#307](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/307) 涉及可启动的 `sh` 加载虚拟环境激活脚本失败。本次未激活环境，双 Shell 缺失时进程尚未启动。
