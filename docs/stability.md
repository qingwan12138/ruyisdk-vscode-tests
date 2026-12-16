# P1 收尾验证

## 单次矩阵

在 codex/p1 分支手动派发，使用上游固定对照提交。普通回归不会使用历史预期失败。旧版和对照、两种宿主、两种 UI、启动场景、断网、独立 CLI、升级、双渠道与恢复场景分成 12 个任务。各任务使用隔离的 Ubuntu 24.04，失败后继续其他任务。升级任务另需在 Windows 执行 npm run test:upgrade 复核原平台。

```powershell
$ref = "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7"
gh workflow run p0.yml --ref codex/p1 -f mode=matrix -f version=$ref -f ruyi_version=0.55.0
gh run list --branch codex/p1
$run = Read-Host "矩阵运行编号"
gh run watch $run
gh run download $run -D "reports/cloud-$run"
gh run view $run --log > "reports/cloud-$run/actions.log"
npm run build
node dist/matrix.js "reports/cloud-$run"
```

下载应保留 results-* 子目录。用同一提交的 dist/matrix.js 检查批次、提交、后端、重复、缺失、未通过和历史特征，生成 matrix.json 及带证据链接的 matrix.md。程序退出非零时查看 issues。历史测试只按特征核对，普通回归按后端分别计数。手测覆盖率需另按[原始 42 项](cases.md)核对，每项所有必要步骤均通过方可计入完整通过。单个测试可对应多份手测，禁止将不同批次的通过项拼成一次绿色运行。

## 补充验证

Windows 在同一提交先执行 npm run build。以下两种交互各使用独立配置，检查安装前、点击重启扩展后、彻底重启后的虚拟环境正文、标题和仓库命令。查看每个输出目录里的按钮截图、live.png 和 restarted.png。即使完整重启后恢复中文，中间阶段的混合语言仍会导致失败。保留原命令行安装对照。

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
- [SDK-08 首页复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49767260122) 直接读取详情标题的贡献 ID 和步骤，保留首次与第二次导航。SDK-WELCOME 单独移除 ExTester 的跳过欢迎页参数，返回首次欢迎页，检查目标卡片，关闭后从 More 列表打开，断言标题与 Install Ruyi。未修改被测插件。
- SDK-11 与 SDK-15 保留原配置重启。SDK-BOUNDARY 根据当前最低版本复核警告，若上游匿名 API 限流则记录原因。ExTester 的 start 会清空配置，重启使用 8.32.0 的 launch。更新 ExTester 时应先复核该内部接口和欢迎页启动参数。
- NEWS-01 通过真实 ruyi self clean --news-read-status 清空独立环境的已读状态。VENV-SYSROOT 由向导选择目录，修改头文件后分别对照副本与链接。BUILD-04 另核对通知类型，BUILD-05 从资源管理器右键菜单开始。

所有真实传输和初始化仅写入临时目录。下载日志和截图可能含路径，留在本地或 Actions 的短期产物中。
