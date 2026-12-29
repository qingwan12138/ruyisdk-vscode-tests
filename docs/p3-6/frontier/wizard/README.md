# 虚拟环境创建向导 · 定向复核

[返回验收报告](../README.md) · [逐项覆盖](../coverage.md) · [原始场景](../../../p3-2/0.1.9-beta.1/scenarios.md#s065) · [批次与文件摘要](receipt.json)

2026-12-29，[联合批次 52532286361](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52532286361) 在[提交 3ace8cd](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/3ace8cd83ee0aedbe1a1f99e9b7812c0a2fe67fb)完成。**七次界面执行通过，按编号去重为五项。** 运行环境为 Ubuntu 24.04 x64、Xvfb、VS Code 1.149.0、ExTester 8.32.0 和官方 VSIX 0.1.9-beta.1。界面操作使用真实插件，Ruyi 0.55.0 的查询、错误和创建响应由测试提供。

## 核对了哪些行为

|编号|结果与可复核证据|适用范围|
|---|---|---|
|S065|英文、简体中文各验证空列表和全部版本无本机二进制。两个错误各自出现，未打开空选择器、未请求创建。恢复后可选三个版本。[英文](S065-empty.png) · [简中](S065-foreign.png)|隔离工作区前后快照为空，监视期间根目录没有文件事件。未监视工作区以外的文件系统。|
|S066|两种语言各选一次 `generic`，再选 `standard`。两次配置与工具链响应逐字一致。前者需 A、B、C，界面指出配置的特性不满足，后者只需 A、B，出现三个候选。[提示](S066-mismatch.png)|只改变所选配置，未改写原配置或工具链。提示能区别于 S065，没有要求文案逐个列出缺少的特性。|
|S067|GNU 1 → 加选 LLVM 7 → 改选 GNU 2 → 筛选并切回 GNU 1 → 清除筛选。七个状态含初始状态，最终只发出一次创建请求，参数与勾选一致。[恢复后的勾选](S067-restore.png) · [原始录屏](S067-selection.mp4)|录屏 1440 × 1000，9 秒，54 帧。按可见控件、调用日志和模拟请求判定。录屏用于复核。|
|S068|鼠标与空格全选都保留一个 GNU 版本、Clang 和 LLVM。记录到全选框收到一次可信空格键。取消、清空后确认、再次打开均无旧选择，未请求创建。[键盘全选](S068-keyboard.png)|不指定批量选择必须保留哪个 GNU 版本。监听器计数单独验证。|
|S073|首次模拟创建失败后 16 毫秒观察到进度关闭。环境树为空、状态栏无激活项。先重试另一目标，再打开原错误，详情仍含 `P3_CREATE_FAILURE p3-first`。[旧通知未处理](S073-unhandled.png) · [旧详情](S073-details.png)|从模拟 CLI 写入失败记录到首次无进度画面的时间差。两秒为本测试设置的上限，受屏幕采样影响，不能作为插件性能指标。|

**S073 的事件顺序**以模拟 CLI 失败为零点，进度消失为 +16 ms，错误提示为 +31 ms，发起重试为 +2245 ms，观察到重试成功为 +6615 ms，点击旧消息详情为 +7198 ms。测试在重试前打开通知中心核查，没有仍在进行的创建或错误的成功提示。

## 两个独立对照

- **固定源码和模拟选择器**　联合批次另跑了一次 S068。使用[插件固定源码](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/venv/create.command.ts#L362-L391)，模拟取消和清空后确认。两个选择器各注册一次更改、接受、隐藏监听器，各释放一次。记录的是调用受控接口的次数，未探查 VS Code 内部事件分发。
- **真实 VSIX 和真实 Ruyi**　[独立批次 52526742644](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52526742644) 的 VENV-05 通过。VS Code 进程调用真实 Ruyi 0.55.0 读取配置和工具链，退出码均为 0。先选 `gnu-plct 0.20250912.0`，再选 `0.20250615.0`，每次只保留最后选择的版本。没有执行安装和创建。此对照不能证明真实多工具链创建已成功。

## 首轮与复验

|批次|实际结果|
|---|---|
|[52525754106](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52525754106)|3 次通过，1 次脚本异常。中文工作台找不到英文可访问性标签 `Active View Switcher`，未进入业务判断。此时的选版和时序取证比联合批次少。|
|[52526634771](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52526634771)|[改用可见活动栏入口](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/f066f724023def5414ab56c1e7e4bee316060c26)后单独复测中文 S065，通过。仍须看到中文菜单和准确的中文错误提示。|
|[52527484787](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52527484787)|4 次通过。S067 录屏 49 帧，S073 进度关闭 23 ms。增加筛选中间状态和详情按钮点击时间。|
|[52529689622](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52529689622)|4 次通过。S067 录屏 55 帧，新增录屏摘要比对。S073 进度关闭 9 ms。|
|[52531317509](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52531317509)|中英文 S066 和 S068 三次通过。固定源码对照单列通过。|
|[52532286361](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52532286361)|同一提交上七次通过。上传前复核、下载后复核均通过。|

## 复跑和核验

先按[项目说明](../../../../README.md)安装依赖并编译。以下命令只读已有记录。第一条核对归档和看板，第二条需要有权读取原始 Actions 产物。产物保留 14 天，已下载时可加 `--offline`。过期且未保存的日志无法由摘要重建。

```sh
npm run p3:frontier
npm run p3:wizard -- --run 52532286361 --refs S065,S065-zh,S066,S066-zh,S067,S068,S073
```

需要新开一次定向任务时，使用手动触发的工作流。清单只包含上述七次界面执行，S068 会附带固定源码检查。

```sh
gh workflow run p3-replay.yml --ref codex/beta1-issues -f scope=controls -f refs=S065,S065-zh,S066,S066-zh,S067,S068,S073
```

复核新批次时换成新运行号。`p3:wizard --refs` 支持上述七个变体的任意非空子集，必须与实际定向清单一致。省略该选项时默认核对 S065、S065-zh、S067、S073。工作流中未指定任何用例的新版向导分组使用 `--grouped`，需齐备 S064–S073 和两个语言变体。此处实测的是定向任务，未重跑整组或完整发布矩阵。旧版十项归档仍由 `p3:accept` 读取。S067 的录屏摘要从 52529689622 开始记录，此前的批次保留当时的证据范围。

[证据摘要](receipt.json)保留插件与 CLI 的 SHA-256、调用与截图文件摘要、录屏摘要、每轮实际提交和初次错误状态。下载后比对原件时严格核对运行号、提交、用例清单、语言和后端。完整判定只描述原计划所需步骤和证据是否齐备。
