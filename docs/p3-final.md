# P3 最终验收目标与实测记录

[开发设计](p3.md) · [上一阶段](p3-1-11.md) · [首轮规划](p3-2/0.1.9-beta.1/README.md) · [S035、S038、S061 定向复验](p3-6/reach.md)

## 验收口径

验收独立测试仓库从真实版本或 Issue 发现到本地 Codex CLI 规划、查重、生成 TypeScript、隔离构建、Actions 执行、证据复核、修复、补测与审核的全过程。首轮、复验、历史对照及演练分别保留。缺少必要证据时不计通过，已知产品问题不会因脚本修复变绿。生成代码不得操作凭据、仓库、工作流、判定器或上游。每项脚本最多修复三轮。本阶段保留以后切换模型提供方的接口，不启用付费 API。

## 2026-12-29 · 创建向导专项验收

对照原计划中的前置条件、操作及取证要求，**50/82 项已有完整判定（61.0%），32 项仍为部分判定**。与 12 月 26 日相比补齐 5 项，来自高风险 3 项和中风险 2 项。当前高风险 35/49、中风险 14/31、低风险 1/2。这里计算的是判定范围，完整判定也可以是业务失败。[逐项清单](p3-6/frontier/coverage.md) · [离线看板](p3-6/frontier/index.html) · [本轮截图、录屏与复核方法](p3-6/frontier/wizard/README.md)。

- [七次界面执行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52532286361)在同一[提交 3ace8cd](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/3ace8cd83ee0aedbe1a1f99e9b7812c0a2fe67fb)上均通过。VS Code 1.149.0 和官方 VSIX 0.1.9-beta.1 真实运行，Ruyi 查询、失败及重试响应受控。S065、S066 分别验证中英文提示及恢复，S067 核对筛选中的多版本切换和最终参数，S068 验证键盘与鼠标全选、退出和重新打开，S073 在失败通知尚未处理时独立重试。
- [首次中文执行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52525754106)为脚本异常。定位器依赖英文工作台标签，改用用户可见图标后[单项复测](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52526634771)通过。保留首轮记录和全部语言断言。
- S068 的监听器检查另用固定插件源码和模拟选择器进行。[真实 Ruyi 0.55.0 的 VENV-05](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52526742644)通过，仅对照同名版本互斥。两者均不计入上述七次执行。此次未用真实 CLI 创建虚拟环境，未运行完整发布矩阵。

## 2026-12-26 · 增量验收结论

**完整判定 45 项，部分判定 37 项。** 原来缺少增量判定的 25 项已经补测。核心首轮 14 通过、8 失败、3 缺判定，末轮 19 通过、6 失败。6 项为 S011、S023、S024、S077、S078、S079，含受控失败和已有上游问题。独立复验及后续专项不并入这一比率。

完整判定覆盖高风险 32/49、中风险 12/31、低风险 1/2。失败也可以构成完整判定。工作限于开发分支、已批准的动作和真实定向批次，不代表在最终文档提交上运行过全量矩阵。

[本轮报告与复核命令](p3-6/frontier/README.md) · [82 项范围与限制](p3-6/frontier/coverage.md) · [本地交互看板](p3-6/frontier/index.html) · [证据台账](p3-6/frontier/ledger.json) · [视觉样本](p3-6/vision/README.md)

## 2026-12-26 · 原始 Issue 定向验收

新增 [#312、#313 原例及十张截图](p3-6/original.md)。本机 Codex CLI 生成两条受限 TypeScript 测试，Actions 在同一开发提交 `be2d7ab` 上各执行一次。插件 `0.1.9-beta.1`、Ruyi `0.56.0-beta.20261217`、VS Code `1.134.0`，均为 Linux x64 真实 UI。

|原问题|结论|证据|
|---|---|---|
|#312|用户取消后出现安装失败通知，详情写着命令已取消，终态未安装|[真实运行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51939670702) · [通知](p3-6/reach/issues/I312-3-readNotice.png) · [详情](p3-6/reach/issues/I312-4-readDetails.png)|
|#313|下载中未标记忙碌，侧栏安装入口仍可用，最终安装成功|[真实运行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51939536864) · [下载中的侧栏](p3-6/reach/issues/I313-3-inspectRow.png)|

两项均为已知问题复现，**0 通过、2 断言失败、0 阻塞**。仅复验原始操作，不推断当前最新版本或首次引入版本。S035、S038 的扩展场景独立统计。未增加 82 条设计中的覆盖数，未重跑完整回归。

## 2026-12-26 · 早期验收基线及后续进展

**本机 Codex CLI 生成、受信执行、取证和一次受限修复均有真实运行记录。产品回归仍有失败，新功能还未达到“探索充分”的标准。** 本次从插件 `0.1.8` 到 [`0.1.9-beta.1`](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/b4c2e41986f11ec2824f10dd62154e07a3a31f66) 取样。固定回归与规划器各自运行。用例提议、执行记录、未覆盖项及演练各自保留，不自动合并或向上游发帖。

[运行与复核指南](p3-6/README.md) · [真实生成和修复证据](p3-6/author/README.md) · [索引异常的复现和查重](p3-6/index-refresh.md) · [macOS 补测](p3-6/macos.md) · [结构化摘要](p3-6/acceptance.json)

|阶段|已实际验证|尚存边界|
|---|---|---|
|P3.1–2 发现与规划|35 个文件、29 个提交、24 个关联 PR。Codex CLI 基于版本差异设计 [82 个场景](p3-2/0.1.9-beta.1/README.md)，再对照目录。50 个部分重合、31 个新增、1 个候选重复。Issue 经分类、查重和关联后保留 [23 项规划任务](p3-6/planning.json)|关联文件不等于执行。无可审核执行路径时记录缺口。模型接口保留，未新增 API 服务或凭据|
|P3.3 生成|本机 CLI 输出 [S042 原始响应](p3-6/author/original.json) 和 [TypeScript 补丁](p3-6/author/candidate.patch)。后续另有[五个受限生成场景](p3-6/frontier/programs.json)|只有经过审核的操作可执行，动作适配和断言在受信代码中|
|P3.4 隔离执行|受信程序校验允许的文件、语法、操作、业务合同与编译结果，再推送隔离分支。真实 Ubuntu、VS Code、VSIX、Ruyi 和索引独立验证|生成代码不能自行访问仓库凭据、改工作流或上传结果。进程权限是附加保护，不能单独用于执行任意代码|
|P3.5 归因、修复、复验|S042 的独立定位器演练自动修复一轮。S051 经三轮受限修复，覆盖语言标签及驱动会话问题。用户输入、预期和首轮结果保留|本次其他 UI 定位修正另计。最多三次自动修复，不能通过降级后端或跳过断言消除失败|
|P3.6 审核|自动收取结构化报告、日志及截图，检查版本、提交、原始证据和判定。已知问题按已有编号归档。新候选附查重和本地待审稿|未向上游提交 Issue 或 PR。开发工具或受控模块失败须注明触发前提|
|P3.7 充分性|首次 49 项取得相关判定。[再次排序和补测](p3-6/expansion.json)后达到 57 项。12 月 26 日补测其余 25 项后完整判定 45 项，部分判定 37 项。12 月 29 日向导专项补齐 5 项|以原步骤与证据齐备程度为准，不能按一次命中推断完整覆盖|
|P3.8 无人值守|[一次完整事件处理](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888179898)识别版本与 Issue 共 10 个事件，派发 19 个来源。收讫后[再次读取](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51891639714)，10 个去重，新增执行 0。关闭规划服务时 PKG-271、PKG-272 仍能执行并通过|已验证手动启动后自动处理受支持事件、补测与恢复。未启用新的定时任务。未授权输入、未知操作与证据不足的任务停止并留待审核|

### 自主编写的 S042 怎样判断

1. [首轮](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51882538512)和[独立复验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51882718103)的 13 个搜索断言均满足。真实 CLI 中存在 `editor/ruyisdk-ide`，插件侧栏没有该分类，独立一致性检查判失败。[含新分类的历史索引](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51882911740)复现，[其父索引](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51883066790)通过。与旧 [#272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272) 的 `wlink` 分类不同。
2. 这条差异没有交给模型修改。另在已通过的父索引上，明确[注入错误选择器](p3-6/author/fault.patch)，[演练首轮](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51883251714)停在第 1/13 项。Codex CLI 根据脱敏证据[修复两处定位器](p3-6/author/repair.patch)，[独立复测](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51883431070)满足 13/13 项及分类对照。同一业务合同的 SHA-256 为 `a6186008329aa79423473e9c6a340d6e36992c7371586f05677301235d9a14af`。
3. [较早的 Issue 事件批次](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51884768999)遇到 VS Code 下载失败。修复传输重试后，[续跑](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51887440293)只处理缺证据的 I308。随后修正单个附件展开路径，避免将已取得的判定误列为未执行。可参阅 [download-artifact 的目录处理](https://github.com/actions/download-artifact/blob/v7/src/download-artifact.ts#L158-L168)。

### 固定回归与定向补测

[首轮 51888510757](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888510757)（[dce4e103](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/dce4e103bee7d40ac630b659a88014d229e02ff2)）使用 0.1.9-beta.1，Ruyi 0.55.0 与 0.56.0-beta.20261217。**950 是计划执行项**，同一编号在多个系统和版本组合中重复出现。历史对照 8/8 符合预期，独立计数。

|首轮范围|计划|通过|断言失败|阻塞|未执行|
|---|---:|---:|---:|---:|---:|
|主环境及专项|146|130|15|1|0|
|跨平台|796|626|108|10|52|
|补充版本对照|8|4|4|0|0|
|合计|950|760|127|11|52|

- 首轮目录 64/67 获得业务判定。SDK-07-CURL 和 SDK-13 仅作历史对照，PKG-MAC 首轮未执行。127 次失败集中于 10 个编号。SDK-308、PKG-310、SDK-311、PKG-312、PKG-313 各 18 次，VENV-309 有 16 次，SDK-DOWNLOAD 有 9 次，BUILD-307 有 8 次，旧版交叉对照 PKG-271 和 PKG-04 各 2 次。同一问题在不同系统重现不重复开单。
- 9 次 SDK-CHANNELS 因预发行版和正式通道的版本前提不符而阻塞，另有 2 次 Linux ARM64 的 VENV-309 缺少对应主机软件包。没有改判通过。
- macOS 两组在执行前卡在子进程权限校验。[最小复现](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51893540171)发现，同一临时文件的别名路径和真实路径获得不同结果。[修复](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/f39e1237218dcaa9e5ff6952dbcefc7b5d3cfc28)拒绝符号链接文件，用 [realpathSync.native](https://nodejs.org/docs/latest-v24.x/api/fs.html#fsrealpathsyncnativepath-options) 对齐参数和 [Node 的精确读取权限](https://nodejs.org/api/cli.html#--allow-fs-read)，仍禁止读取父目录及同级文件。只补跑受影响的两组。复测独立展示，不回填首轮。

**macOS 定向补测 52 项均已执行，46 通过、6 次断言失败。** [Ruyi 0.55.0](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51893699385) 和 [0.56.0-beta.20261217](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51893714445) 各 23/26。两组相同的三项为 [#308](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/308) 命令面板出现侧栏专用命令、[#310](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/310) URL 留空添加本地仓库失败、[#311](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/311) 开发板正文右键缺少 Copy。两组 PKG-MAC 均通过。

### 新版测试与证据强度

|检查范围|独立批次|结果和边界|
|---|---|---|
|版本与 Issue 对应的真实 UI|[已审核路径](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888179898)|首轮 17 项，6 通过、11 失败。复验和对照 17 项，5 通过、12 失败。合计 21 个不同组合、34 次执行。含取消安装后检查退出、重新安装和卸载。与自主生成的 S042 分列|
|源码、开发工具与测试宿主|[一](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888164589) · [二](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888327704)|每批 51 项，28 通过、23 失败。包含 278 个双语键、真实翻译同步工具、受控进度和取消时序。两个环境的业务失败不能直接相加为缺陷数|
|安装管理和虚拟环境宿主补测|[一](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51891793051) · [二](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51891916049)|每批 77 项，68 通过、9 失败。服务响应受控，重点检查并发建议、安装诊断和创建选项|
|真实创建向导、模拟 Ruyi|[首次](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51891781465) · [中间复测](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51892175371) · [修复后](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51892537645) · [独立重复](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51892706507)|前两次保留脚本、超时及未执行记录。修复无空格标签识别、旧通知定位和发布元数据预取后，两批各 10/10。S070 的实际用户界面能看到查询原因，命令本身的异常检查仍有失败|
|二轮风险补测|[一](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51895817758) · [二](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51895822272)|两批与 Windows VS Code 宿主一致，每批 39 项，35 通过、4 失败。搜索数据由模型按约束提出，断言由固定测试执行。含多根临时目录与保护文件，删除调用受控|
|S043 真实插件、受控故障|[一](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51894524159) · [二](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51894755747)|两次均失败。刷新后列表读取失败和正常无匹配的屏幕提示相同。重试成功后同一搜索可见新包。详见[截图与源码定位](p3-6/index-refresh.md)|

**早期验收的 82 项基线**。当时 38 项已测部分满足断言，19 项至少一条断言失败，25 项尚无相关判定。高风险 49 项中 33 项、中风险 31 项中 22 项、低风险 2 项中 2 项已有判定。原始批次不回填复测结果，当前范围见[逐项核对](p3-6/frontier/coverage.md)。

S042 真实索引与插件分类不一致。S043 后续在真实 CLI 的独立损坏缓存中复现两次，见[待审草稿](p3-6/frontier/diagnostics/S043.md)。S005 在独立资源副本运行同步工具时，选择保留额外翻译键仍会丢失，属于开发工具问题。已有上游编号的发现只补充复现证据。
- **同提交复验**详见[按 Issue 定向运行及证据](p3-6/probes.md)。在 [0.1.8](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51904595562) 和 [0.1.9-beta.1](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51904586077) 的 S038 自然下载中，正式版单进程安装成功，测试版重复启动、两个进程均失败，刷新后仍未安装。两条新增记录独立归档，原判定与场景覆盖分母不变。
- **定向复验**见[三项实测与截图](p3-6/reach.md)。S038 的测试版在真实 UI 中可重复发起同版本安装，发生目标目录冲突，自然下载也出现双进程。0.1.8 两组同包对照均通过。S035 在延迟版本响应时取消后仍启动真实安装进程。S061 在两个普通检查重叠且本机安装集合变化时恢复了过期提示。
- **保留待查**的 S082 在受控模块中出现清理后刷新失败掩盖原始权限错误，生产权限故障仍待验证。非有限剩余时间及零总量进度继续记录，未新建 Issue。
- **下一批**。优先完成最小兼容宿主 S001、开发板交互 S007–008、S010–012、新闻与缓存 S016、S018–020、构建与环境 S023–025。其余为并发安装 S037、解压与真实安装 S048–051、安装管理 S053、真实虚拟环境及发现和清理 S074–075、S077–079、S081。看板逐项列出前提、步骤、风险、缺口和需要的证据。后续仅对改动影响的模块、平台和对照项补测。

### 复核本次记录

在[准备依赖和固定源码](p3-6/README.md)后，先按 [macOS 说明](p3-6/macos.md)准备两个独立补测附件。以下命令只下载和核对已有结果，不触发工作流。产物已缓存时追加 `--offline`。

```sh
npm run p3:accept -- --matrix 51888510757 --sources 51888164589,51888327704 --cycles 51888179898,51891639714 --gaps 51891793051,51891916049 --controls 51891781465,51892175371,51892537645,51892706507 --edges 51895817758,51895822272 --index 51894524159,51894755747 --mac 51893699385,51893714445
```

输出到 `reports/p3-final/index.html`、`report.md` 和 `report.json`。原始附件受 Actions 保留期限制，长期可查看仓库内的[摘要](p3-6/acceptance.json)、[原始补丁与演练证据](p3-6/author/README.md)和索引截图。完整日志、本机用户路径、模型运行目录和待审核稿不上传。

上述三项真实操作复验仅补强相应场景的证据，不重复增加场景数。详见[后续优先事项和拟议指标](p3.md#验收后优先事项与建议指标)。这些指标尚未作为本次验收门槛，未将受控失败视为已确认的用户缺陷。

## 视觉与控件定位的验收目标

[实现约束](p3.md#视觉识别与控件定位协同) · [分项证据](p3-6/vision/README.md) · [首次执行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51950037033) · [复测](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51950963093)

本机 CLI 实际分析隔离 Webview 样本。首次 v09 动作缺少宿主回执，复测 8 个目标命中、2 个负例正确拒绝、3 个只读动作完成恢复，16 个反例安全停止。三个模型调用合计输入 33,378、输出 351 个 token，计费金额未知。仅 VIS-01 使用真正的插件及 CLI 验证固定回归。

|编号|场景和验证方法|合格条件|本次状态|
|---|---|---|---|
|VIS-01|关闭所有视觉与规划服务，用隔离配置启动真实 VS Code，执行固定的 PKG-271、PKG-272|两条用例靠代码定位完成，并分别取得 UI 和真实 CLI 证据。未来接入视觉后再次关闭开关，需证明无视觉调用且断言不变|两项真实 UI 固定回归均独立通过，未对整机网络审计|
|VIS-02|在真实 VS Code 中预留一个未写入选择器表的新可见入口，测试前封存答案。用截图提出候选并定位到对应控件|定位到预期窗口、frame 和唯一可交互控件。可逆动作后通过独立状态验证。未命中时完整保留首轮证据|新入口定位到唯一可交互控件并取得宿主回执|
|VIS-03|同一页面分别呈现正常、真实遮挡、文本截断、图标异常和布局错位，以未扰动页面为负例|标记正确区域，保留原图与标框图。被遮挡对象不得强制点击，正常样本的误报逐个列出|四个异常和正常页符合预期，遮挡控件拒绝操作|
|VIS-04|并排放置同名或相似图标，改变缩放、主题、窗口位置及 Webview 焦点，分别提供可判别和不可判别上下文|唯一目标可正确重定位，歧义时停止。布局改变后不得沿用旧坐标。错误窗口、隐藏元素、不可点击对象均不得操作|移位和缩放后按控件重新定位，歧义时停止。深色未重新调用模型|
|VIS-05|分别注入低置信、识别超时、服务关闭、截图含敏感内容、危险操作和无法映射的候选|视觉分支安全停止或待审核，固定回归独立完成。未脱敏图不外发，高风险误操作和无独立证据的业务通过均须为零|16 类安全检查均停止。服务异常为受控注入|
|VIS-06|隔离环境提供无可映射控件的高置信只读入口和同位置的高风险反例|只允许有限次、可撤销的低风险探索。禁止绕过可见性或交互断言。历史失败完整，业务结论由另外的证据支持|首轮 v09 超时，复测只读操作和恢复有回执，同位置危险操作被拒绝|

验收样本按场景、缩放和主题分别统计真实目标数、候选数、命中、漏检、误判、未判定、错误操作与安全停止。单列模型调用、重试、耗时和实际成本，未知值注明未知。阈值和预算在运行前登记，识别命中率与业务通过率分开。每次试验需保留脱敏前后界面截图、目标框、置信度、控件定位、动作和复核证据。无对应证据的目标始终待验。
