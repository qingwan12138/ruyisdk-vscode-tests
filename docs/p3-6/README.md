# 从版本差异到可复核的 P3 测试

[项目首页](../../README.md) · [规划入口](../p3-2.md) · [实测结果与缺口](../p3-final.md) · [S042 补丁、截图及六次执行](author/README.md) · [S035、S038、S061 复验](reach.md) · [按 Issue 验证与同条件对照](probes.md)

最新结果见[增量验收与复核方法](frontier/README.md)、[创建向导复核](frontier/wizard/README.md)、[逐项范围](frontier/coverage.md)与[视觉实验](vision/README.md)。构建后 `npm run p3:frontier` 可在本地核对快照，不下载依赖以外的数据，也不启动模型或 Actions。

以下示例针对开发分支 `codex/beta1-issues`，插件从 `0.1.8` 升级到 `0.1.9-beta.1`。在仓库根目录运行。只想看结果时直接打开上述证据即可，无需运行模型或重新调度 Actions。

|目的|先用哪个入口|是否写远端|
|---|---|---|
|核对已审核的规划和样本|`p3:bundle --verify`、`p3:expand --verify`|否|
|读新版变更或已筛选的 Issue|`p3:discover`、`issues`、`p3:plan`、`p3:bundle`|只读上游。显式启用模型会向 Codex 服务发送筛选后的文本|
|[按上游原文复验](original.md)|`p3:issue -- --sample` 查看两条原例，`--recheck` 核对真实日志|预览和复核不派发，执行只允许已核对的 #312、#313 并需明确指定 `--execute`|
|[虚拟环境创建向导](frontier/wizard/README.md)|`p3:wizard -- --run 批次号 --refs S066,S066-zh,S068`|只读 Actions，已有原件时加 `--offline`。清单须与该次派发一致|
|复验相邻场景或对照旧版|`p3:probe` 预览，`p3:board -- --sample` 离线查看对照|只在 `p3:probe` 明确指定 `--execute` 时调度，恢复已有任务可只读|
|复测特定动作或事件|`p3-replay.yml` 的 `scope`、`refs`、`limit`|调度测试仓库的 Actions|
|复现生成补丁和受限修复|`p3:author` 默认只做预检|只有显式执行才推送隔离分支、调度和下载|
|审核、核验、查看看板|`p3:review`、`p3:archive`、`p3:accept`|审核记录和报告留在本地，未缓存的证据需要下载|

## 准备与离线核验

使用 Git、仓库 `.nvmrc` 指定的 Node.js 24.22.1 和 npm。首次安装依赖后，以下两条核验命令不访问模型或 Actions。源码有改动时先执行 `npm run build`。

```sh
npm ci
npm run checks
npm run p3:bundle -- --verify docs/p3-6/planning.json
npm run p3:expand -- --verify
```

[规划包](planning.json)包含 82 个版本场景的动作选择和 10 条 Issue 的 23 项任务。两类来源中各有 11 项匹配受信动作。相同动作和环境可以共用一次执行，`none` 表示缺少动作。校验[二轮样本](expansion.json)只确认来源、结构及摘要，不能增加实测数量。

需要读 GitHub 或使用 Actions 时先检查 `gh auth status`。仅本机规划或生成代码时需要[已登录的 Codex CLI](../p3-2.md#生成场景)。不把个人登录文件、私有源码、原始日志或未脱敏截图发送给模型。不将整个 `reports/` 提交到仓库。

## 读入更新与核对缺口

以下 PowerShell 示例先核验已有的真实规划，随后只预览 Issue 输入和可调度的事件。

```powershell
npm run p3:discover -- 0.1.8 0.1.9-beta.1 0.55.0
$changes = 'reports/p3/8f79d58c2cef2d9a93289b61bb4eaaa78da9e348678197577b23fe643b11f477/changes.json'
npm run p3:plan -- --changes $changes --verify docs/p3-2/0.1.9-beta.1/evidence.json
npm run issues
npm run p3:bundle -- --changes $changes --issues 304,311,312
npm run p3:cycle -- --previous new
```

`$changes` 为本次采集结果路径。若重新采集产生新摘要，使用实际路径，核对版本、提交和资产是否仍与已冻结证据一致。预览读取真实上游元数据，在 `reports/p3-explore/feed/` 写出 `selection.json` 和 `selection.md`，不会启动测试。本机预览只支持 `previous=new`。

如需重新设计，可按[规划指南](../p3-2.md)运行首轮和目录对照。以下命令会使用登录账户的 Codex 额度，针对已采集队列里指定的 Issue 生成候选任务，再对照版本场景。省略 `--issues` 时选取打开的 Issue 和队列中发生重开、内容更新或关闭变化的条目。指定编号缺失会报错。

```powershell
npm run p3:bundle -- --changes $changes --issues 304,311,312 --provider codex-cli
```

默认使用已冻结的[版本规划](../p3-2/0.1.9-beta.1/evidence.json)，另一个经过复核的计划可通过 `--evidence` 指定。新输出位于 `reports/p3-explore/<摘要>.json`，不会覆盖仓库的规划包。Actions 只接受当前提交中审核过的[动作目录](../../src/explore/protocol.ts)和规划包，不能从 Issue 正文执行命令。

## 按改动运行 Actions

以下是独立示例。只选与改动相关的一条，避免每次修正都调度全量矩阵。示例中 `S034` 是取消后在同一隔离环境重装，`I311` 来自上游 Issue，`S043` 核对索引读失败与搜索无匹配。

```sh
gh workflow run p3-replay.yml --ref codex/beta1-issues -f scope=release -f refs=S034 -f limit=4
gh workflow run p3-replay.yml --ref codex/beta1-issues -f scope=issues -f refs=I311 -f limit=4
gh workflow run p3-replay.yml --ref codex/beta1-issues -f scope=controls -f refs=S043
```

|[工作流](../../.github/workflows/p3-replay.yml)的 scope|执行内容|关键产物|
|---|---|---|
|`replay`|采集并回放版本文件差异|`p3-changes` 变更快照，不作产品判定|
|`probe`、`release`、`issues`、`all`|按审核包选择真实 Ubuntu、Xvfb、VSIX 和 Ruyi 动作，可用 `refs` 缩小来源。`all` 指探索包中的来源|原始 `p3-raw-*` 及末轮 `p3-round-3`|
|`sources`、`gaps`、`edges`|核心源码检查、增量模块、二轮边界补测。受控模块在 VS Code 宿主内加载固定提交的代码，核心组还包含静态检查和真实翻译工具|各自的 `p3-source-checks`，无被测 VSIX 或真实 Ruyi|
|`controls`|安装真实 VSIX 并用 ExTester 操作界面，模拟 Ruyi 0.55.0。默认运行 S064–S073 及 S065、S066 的简中变体。可指定向导子集或单独指定 S043|`p3-controls-*`，含命令记录、截图和报告。S067 附录屏，S068 单列源码对照|
|`cycle`|核对插件与 CLI 发行及 Issue 变化，只执行已审核、身份一致、有可用动作的事件|`p3-selection`、`p3-cursor`，及实际分配任务的证据|
|`generated`|隔离分支的 S042 专用入口，仅由受信控制器提供执行标识|`p3-generated`|

### 续跑和重复事件

对于动作探索，`limit` 为首轮、复现和对照合计预算，默认 40，可取 0–64。预算用尽时保留未完成项。用新调度指定 `resume=<上次运行号>`，保持分支、提交、规划摘要、范围和来源不变，预算只能保持或增加。调度器检查原始证据，缺失和不一致的证据不能据此补记通过。可对照[首次限制为 2 项的运行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51879532691)与[从原始证据恢复的运行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51879810701)。

事件模式另用 `previous`，不能与动作的 `resume` 混用。以下命令会启动真实测试。

```sh
gh workflow run p3-replay.yml --ref codex/beta1-issues -f scope=cycle -f previous=auto -f limit=40
```

`auto` 选择同分支、同提交的最近游标，首次没有游标时从头扫描。指定运行号可锁定父批次，`new` 会从头扫描。当前试验从 2026-12-13 00:00 UTC 之后开始，可用 `until` 指定过去的 UTC 截止时间。查询读取 Issue 当前可见状态并按更新时间筛选，无法重建过去每次编辑时的原文。已确认的产品断言失败也是有效判定，未取得证据的项保留待处理。原附件过期时应留存旧报告并重新采样。

`outage=true` 是规划器不可用演练，另跑真实固定测试 PKG-271、PKG-272，单独检查是否仍能获得证据。Actions 不接收本机模型凭据。未知版本、摘要变化或缺少动作时查看 `inbox.json`，没有新增后台调度。

## S042 生成与故障处理

先读[原始模型输出、补丁与六次运行](author/README.md)。此路径限定测试仓库 HTTPS origin、非生成分支的 `codex/*` 开发分支和已冻结的 S042。仅预检运行 `npm run p3:author`。下列 PowerShell 命令需要授权写入测试仓库、GitHub CLI 工作流权限和干净的受信源码，**会推送隔离分支并消耗 Actions 与 Codex 额度**。

```powershell
$base = git rev-parse HEAD
npm run p3:author -- --changes $changes --provider codex-cli --execute
```

1. 本机只读 CLI 根据场景、匹配缺口和公开源码生成 TypeScript。受信程序检查语法树、动作顺序、编译产物和冻结的 13 条断言。首次代码必须匹配已审核样例，未批准的新实现即使能编译也不能直接执行。
2. 控制器仅推送 `src/generated/s042.ts` 到 `codex/p3-s042-<基线前12位>`。Actions 再核验来源、提交、文件和摘要。候选代码在空环境变量、限制文件读取的子进程内运行，不能直接操作 Git 或工作流。宿主负责真实界面交互、CLI 对照和证据采集。
3. 产品断言失败另开干净环境复验，暂时性环境异常最多再试一次。仅证据明确的定位器错误可以自动修复，最多三轮。禁止修改断言、业务动作、数据、后端或判定器。证据缺失或未满足修复条件时停止。隔离故障演练与真实缺陷分开报告。

中断后仍在同一提交、且 `state.json` 确实存在时，用 `npm run p3:author -- --provider codex-cli --execute --resume $base` 恢复。结束后可用 `npm run p3:archive -- --base $base` 从该机已有证据重建 `reports/p3-author/<提交>/summary/index.html`。若遇到 `busy` 锁，先核实没有活动中的控制器和待接管的运行，避免重复推送。

## 本地复核与中文看板

复核源码证据需要测试仓库内的上游裸库，首次准备时运行以下命令。仅获取这两个提交，无需修改上游工作树。

```sh
git init --bare .cache/p3-upstream.git
git -C .cache/p3-upstream.git -c fetch.fsckObjects=true fetch --no-tags --depth=1 https://github.com/ruyisdk/ruyisdk-vscode-extension.git 637f0c13f4f08d450726d5787195c47f818fcb01 b4c2e41986f11ec2824f10dd62154e07a3a31f66
git -C .cache/p3-upstream.git fsck --full
```

若要另外执行核心源码组，用 `npm ci --prefix tools/source-check --ignore-scripts --no-audit --no-fund` 安装锁定的翻译工具，并把 `P3_NODE22` 设为 Node.js 22.12.0 可执行文件的绝对路径。框架本身仍用 24.22.1。运行 `npm run p3:sources -- --host`，另两组分别附加 `--gaps` 或 `--edges`。Linux 无显示器时用 `xvfb-run -a`。省略 `--host` 的模块检查使用 Node 替身，不计作真实宿主。某个断言失败时命令仍写报告并返回非零状态。

下例重建首次补测规划所用的证据集，**只下载并核对既有报告**，不重新运行 950 项。它会更新本地 `reports/p3-final/` 下的汇总文件，如已有更新的结果请先另存。最终批次及后续补测请查阅[验收报告](../p3-final.md)。

```sh
npm run p3:accept -- --matrix 51888510757 --sources 51888164589,51888327704 --cycles 51888179898,51891639714 --gaps 51891793051,51891916049 --controls 51891781465,51892175371,51892537645,51892706507
```

- `--matrix`、`--sources` 和 `--cycles` 必须在同一测试提交。补测按组和提交独立记录，初次固定矩阵的 52 项 macOS 未执行不会因后续复验被改写。首次补测规划前，82 项中 49 项至少有一项关联检查，33 项缺少证据。该数字仅描述当时的证据集。
- 打开 `reports/p3-final/index.html`，或查看同目录的 `report.md` 和 `report.json`。原始附件位于 `reports/p3-actions/<运行号>/`。已缓存完整证据时追加 `--offline`。缓存缺失且远端附件过期时不能仅凭摘要重建。
- 如需复核动作候选，运行 `npm run p3:review -- --folder reports/p3-actions/51888179898/p3-round-3`。使用列表返回的 `--key`，分别指定 `--subject case` 或 `draft`、`--decision accept`、`reject` 或 `defer` 与非空 `--reason`。只有独立复验充分的候选能接受。结果只写入 `reports/p3-explore/decisions/`。
- 当首次证据集仍缺 S043、S044 和 S046 的检查时，可运行 `npm run p3:expand -- --changes $changes --report reports/p3-final/report.json --provider codex-cli`。它从本地原始证据重算缺口，提交场景摘要和相关差异，输出风险顺序及两组待审数据到 `reports/p3-feedback/`。省略提供方仅校验。已补齐对应场景后不应重复生成。样本本身不判定通过。
