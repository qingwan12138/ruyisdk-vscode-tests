# P1 收尾验证

## 单次矩阵

从包含本次改动的分支手动派发，使用上游固定对照提交。普通回归不会使用历史预期失败。旧版和对照、两种宿主、两种 UI、启动场景、断网、独立 CLI、升级、双渠道与恢复场景加上独立 curl 历史对照，共 13 个任务。各任务使用隔离的 Ubuntu 24.04，失败后继续其他任务。升级任务另需在 Windows 执行 npm run test:upgrade 复核原平台。

```powershell
$ref = "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7"
$branch = git branch --show-current
gh workflow run p0.yml --ref $branch -f mode=matrix -f version=$ref -f ruyi_version=0.55.0
gh run list --branch $branch
$run = Read-Host "矩阵运行编号"
gh run watch $run
gh run download $run -D "reports/cloud-$run"
gh run view $run --log > "reports/cloud-$run/actions.log"
npm run build
node dist/matrix.js "reports/cloud-$run"
```

下载应保留 results-* 子目录。用同一提交的 dist/matrix.js 检查批次、提交、后端、重复、缺失、未通过和历史特征，生成 matrix.json 及带证据链接的 matrix.md。程序退出非零时查看 issues。历史测试只按特征核对，普通回归按后端分别计数。手测覆盖率需另按[原始 42 项](../cases.md)核对，每项所有必要步骤均通过方可计入完整通过。单个测试可对应多份手测，禁止将不同批次的通过项拼成一次绿色运行。

## 补充验证

Linux 上可用 `gh workflow run p0.yml --ref $branch -f mode=upgrade -f version=0.1.5` 独立运行固定版本命令行升级对照，默认 latest 在此模式下也固定为 0.1.5 → 0.1.6-beta.1。Windows 在同一提交先执行 npm run build。以下两种交互各使用独立配置，检查安装前、点击重启扩展后、彻底重启后的虚拟环境正文、标题和仓库命令。查看每个输出目录里的按钮截图、live.png 和 restarted.png。SDK-13 单独计入历史对照。仅在 Windows 0.1.5 → 0.1.6-beta.1 的 toast 或 banner 路径中，若升级前和完整重启后均通过中文断言，且中间阶段虚拟环境标题为中文、正文及创建按钮为英文、搜索管理仓库显示“没有匹配的命令”，才记为 known-limit（[上游 #231](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/231)）。报告单列已知限制，不计入通过。全程中文为 passed，其他断言异常为 failed。命令行升级和 Linux 保持严格检查。matched 表示历史检查符合预期，仍需查看用例状态区分复现与未复现。

```powershell
npm run test:upgrade
$env:P1_UPGRADE_ROUTE = "toast"
npm run test:upgrade
$env:P1_UPGRADE_ROUTE = "banner"
npm run test:upgrade
Remove-Item Env:P1_UPGRADE_ROUTE
```

- channels 要求真实 PyPI 安装和发行版下载。旧版启动后才把新版加入 PATH，核对扫描与 GitHub 响应，再选择新版并重启。指定版本与最新正式版不符时阻塞。
- recovery 在独立配置中对第一次 install 设置不可用的回环代理，检查详情与 stderr、未安装状态、解除限制后的同参数重试和树标记。offline 仍单独使用 PrivateNetwork 断开整个桌面。SDK-05 用官方索引创建只读回环 Git 镜像，核对提交、唯一启用的来源和两次安装后的状态。未验证公网第三方镜像同步。
- VENV-01 遍历虚拟列表，按真实 CLI 全量核验名称和版本。VENV-02 点击加号后用 VS Code 简化选择器输入含 *? 和超长组件的无效路径。Linux 允许 *?，不据此推断 Windows 文件选择器行为。
- SDK-14 注入安装器失败，点击指南并让独立 Chrome 加载插件请求的 URL，核对标题与正文。

## 排查证据

- [SDK-01 市场检索](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49767059826) 在未安装目标的真实工作台执行原始五个关键词，按虚拟列表位置追踪已加载 ID。Page Down 后重新聚焦编辑器。未找到时会向上补查，仍有空缺则阻塞。package manager 当次排第 350 位，排名会变。
- [SDK-07 真实下载](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49766060627) 的 QEMU 安装完成，树和 CLI 都显示已安装。0.55.0 的 qemu.stderr 为 downloadprogress-v1，界面只出现 Starting installation。上游[调用环境](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7/src/ruyi/index.ts)选择 requests，[解析代码](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7/src/common/helpers.ts)到 0.56.0 才读取 JSON。SDK-DOWNLOAD 保留进度断言。
- [独立真实 curl](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49767342465) 用 RUYI_OVERRIDE_FETCHER=curl 在 CLI 单独下载。95,720,659 字节对应悬浮提示 91.29 MiB，curl 给出 91.2M。SDK-07 的 1.99 与 1.9 属于固定样本。三个场景各自保存证据，互不替代。
- [SDK-08 首页复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49767260122) 直接读取详情标题的贡献 ID 和步骤，保留首次与第二次导航。SDK-WELCOME 单独移除 ExTester 的跳过欢迎页参数，将启动标签与截图记录为观察项（startupObservation），未观察到自动打开不判失败。执行 Help: Welcome 后检查目标卡片，关闭后从 More 列表打开，断言标题与 Install Ruyi。未修改被测插件。
- SDK-11 与 SDK-15 保留原配置重启。SDK-BOUNDARY 根据当前最低版本复核警告，若上游匿名 API 限流则记录原因。ExTester 的 start 会清空配置，重启使用 8.32.0 的 launch。更新 ExTester 时应先复核该内部接口和欢迎页启动参数。
- NEWS-01 通过真实 ruyi self clean --news-read-status 清空独立环境的已读状态。VENV-SYSROOT 由向导选择目录，修改头文件后分别对照副本与链接。BUILD-04 另核对通知类型，BUILD-05 从资源管理器右键菜单开始。

所有真实传输和初始化仅写入临时目录。下载日志和截图可能含路径，留在本地或 Actions 的短期产物中。

## SDK-07 下载进度

三种测试均在真实 VS Code 中操作插件。固定样本使用模拟 CLI，安装最后会故意失败以检查错误详情。仅真实后端验证软件包落盘和安装状态。

|场景|后端与判定|
|---|---|
|SDK-07 普通 UI 回归|独立配置模拟 Ruyi 0.56.0。索引为 2,086,666 字节，悬浮提示和两条进度的总量必须都是 1.99 MiB。先显示已下载 512 KiB，再显示 1 MiB。保存 progress.jsonl、调用日志和两张进度截图。|
|SDK-07-CURL 历史对照|仅使用插件 9c1d909 与模拟 0.45.0。必须复现 [#270](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/270) 的悬浮提示 1.99 MiB 和进度 1.9 MiB。matched 只表示历史特征吻合，不计入普通回归。|
|SDK-DOWNLOAD 真实 UI|真实 Ruyi 安装 QEMU，核对界面进度、悬浮提示、CLI 和包树。0.55.0 仍按原标准检查，这与 0.56.0-alpha 的结果分开统计。|

同组运行 fixture UI 时，SDK-07 在独立进程内执行，产生单独的 report.json。汇总时读取同一产物下的所有报告。原有 baseline 仍只验证 #271、#272。

~~~powershell
$branch = git branch --show-current
$ref = "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7"
gh workflow run p0.yml --ref $branch -f mode=ui -f backend=fixture -f version=$ref -f case_id=SDK-07
gh workflow run p0.yml --ref $branch -f mode=curl -f backend=fixture
gh workflow run p0.yml --ref $branch -f mode=ui -f backend=real -f version=$ref -f case_id=SDK-DOWNLOAD -f ruyi_version=0.56.0-alpha.20261123
~~~

### 1428afd 验证记录

- [JSON 固定样本](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49805794315) 两个进度点都显示 1.99 MiB。[curl 对照](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49805801860) 复现 1.9 MiB 截断，matched 为 true。
- [真实 0.56.0-alpha.20261123](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49805880822) 安装 QEMU 11.0.0-ruyi.20260421 成功。101 条 CLI 进度的总量均为 95,720,659 字节，88 条 UI 采样的总量均为 91.29 MiB。该结果不代表 0.55.0 或未来正式版。
- **暂缓跟进，未提交上游。** 88 条采样中仅首条出现剩余时间异常，持续时间和复现率未知。真实下载首条 UI 采样显示“Downloaded 0 B of 91.29 MiB (0 B/s, Infinityh NaNm NaNs remaining)”。可在该批次 report.json 的 actual.progress 中查阅。总量检查未覆盖剩余时间格式。
- [fixture UI 整组](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49806123069) 14/14 通过。旧版配置 13 项和独立 JSON 配置 1 项均执行一次，无阻塞或跳过。

## 版本查询限流和 CLI 进度

- GitHub Actions 单独使用只读令牌查询未固定摘要的发行版元数据。测试进程没有该令牌。固定版本仍校验摘要，插件仍直接请求 GitHub，可能受 runner 出口限流影响。矩阵中普通任务最多并行三个，联网检查另有两个并行槽。
- 完整矩阵将 SDK-06、SDK-11、SDK-16、SDK-BOUNDARY、SDK-CHANNELS 拆成独立的 Releases 联网检查。SDK-11 验证安装列表中的 Outdated 标签，同样依赖 GitHub。前四项使用模拟 Ruyi 和真实 VS Code，最后一项使用真实 PyPI 及官方二进制。五项都访问真实 GitHub。
- 每台 runner 在启动插件前匿名读取 /rate_limit 的 resources.core，保存到 results-network-编号-轮次 下的 quota.json。首轮 UI 用例剩余不足一次，或启动及多安装切换用例不足两次时，移交另一台 runner。预检失败时照常执行，额度不是通过凭证。新 runner 可能共用出口，第二台始终实测。
- 若已运行，仅当插件日志明确出现 rate limit exceeded 且对应版本通知、版本标签或发行版请求阻塞，才允许换 runner。断言失败、清理失败和普通超时不触发重试。每条最多换一次。未触发时 retry 任务显示 skipped，检查结果见 first。若首轮移交，请查看 retry 的真实执行结果。缺失最终报告时汇总按未执行处理。
- 非 matrix 入口保留原来的同机重试策略，遇到有证据的限流等待 60 秒后用新配置重跑一次。启动场景按单例处理，UI 整组按原组执行。同轮有其他失败、清理错误或异常退出码时不重跑。
- 报告目录保留首轮 attempt-1.json、report.md、截图和日志。重跑使用新目录的 report.json，摘要显示轮次，矩阵仅读取最终报告。第二次限流仍阻塞。单次重跑不能保证额度恢复。
- 查看 Actions 的 Run isolated extension tests 步骤，或下载 CLI 产物中的 progress.log 和 raw.log。CLI 用例开始、命令切换、结束均报告耗时。Mocha 运行期间每 30 秒打印当前状态。普通安装使用与插件一致的 requests 后端，CLI-CURL 单独指定 curl。安装时读取真实 JSON 字节数或 curl 百分比。JSON 事件有时间戳时根据相邻采样计算区间均速，通常每 10 秒更新，缺少总量时只报已知字节数。心跳里的进度是最后一次观测值，不代表下载仍在推进。下载前的环境初始化另计。

### 2026-12-17 联网隔离验证

[完整矩阵 4176eb7](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49840317924)使用插件 9c1d909 和 Ruyi 0.55.0。五项联网检查首轮均通过，按 SDK-06、SDK-11、SDK-16、SDK-BOUNDARY、SDK-CHANNELS 顺序，匿名额度分别剩 57、53、60、58、60。与 v0.1.0 发布前 61 个普通检查的任务、模式和编号逐项一致，60 通过、0 阻塞、1 失败。唯一失败为 SDK-DOWNLOAD 无可见下载进度，见[上游 #304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304)。8 项 Linux 历史检查符合预期。本次未重做 Windows 升级。

[独立调度演练](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49840861001)仅对 SDK-CHANNELS 临时把首轮需求提高到 61。首台 runner 1000000625 剩余 60 次，移交到 1000000626 后剩余 54 次。第二台真实执行，通过 0.54.0 到 0.55.0 的提示与切换断言。演练不计入矩阵，通过调高门槛验证换机，未人为耗尽 GitHub 额度。另用历史批次 49827351496 和 49834651902 的原始阻塞报告验证限流识别。正常矩阵本轮没有自然触发限流，仍可能出现两台 runner 同时限流。
