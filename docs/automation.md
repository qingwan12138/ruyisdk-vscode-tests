# 版本发现、兼容性测试与失败复验

[运行指南](running.md) · [P2.7 最终验收](p2-7-final.md) · [前次验收](p2-7.md) · [早期验证记录](p2-validation.md)

## 使用方式

在已登录 GitHub CLI 的仓库目录里执行。以下命令使用默认分支。复验当前完整组合时使用 `force` 模式。

```powershell
$ref = "main"
gh workflow run p0.yml --ref $ref -f mode=plan
gh workflow run p0.yml --ref $ref -f mode=auto
```

|模式|执行范围|更新自动回归记录|
|---|---|---|
|plan|查询上游和当前分支的记录，预览待执行组合|否|
|auto|发现未执行的组合，按下表测试|是|
|force|忽略已执行标记，主动复验全部当前组合|是|
|dev|锁定上游 main 提交和最新正式 CLI，执行真实 UI 的 PKG-271、PKG-272、SDK-DOWNLOAD|否|
|compat|锁定上游 main，仅对 case_id 指定的真实 UI 用例比较最新正式 CLI 和领先的预发行 CLI。默认 SDK-DOWNLOAD|否|
|core|手动指定 version 和 ruyi_version，执行一次核心检查|否|

其余入口沿用 [P1 工作流](../.github/workflows/suite.yml)。自动模式自行解析版本，core、monitor 和 depth 等手动入口使用指定的版本参数。兼容性选择以本次发现时的快照为准。单条测试仍可用 ui 等模式指定 case_id。

```powershell
gh workflow run p0.yml --ref $ref -f mode=core -f version=0.1.8-beta.1 -f ruyi_version=0.55.0
gh workflow run p0.yml --ref $ref -f mode=dev
gh workflow run p0.yml --ref $ref -f mode=compat -f case_id=PKG-04
```

本地执行 `npm ci` 后使用 `npm run p2:plan` 可查看首次计划。需要已登录的 gh，本地默认不读取云端执行记录。RUYI_TEST_GH 可指定 gh 的完整路径。

## 选择规则

每天 02:17 UTC（北京时间 10:17）检查一次。[GitHub 定时事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)只运行默认分支上的工作流，开发分支不会自行定时触发。手动 auto 和定时入口共用发现与测试逻辑。版本发现仅使用读取权限。看板部署和通知任务分别使用 Pages 部署权限和 Issue 写入权限。

按发布时间读取各上游最近 100 条发行记录，排除草稿和不支持的标签。正式版矩阵与上游 main 核心检查独立调度。预发行版需高于当前正式版。两次检查之间有多个版本发布时只测试最新组合，旧版可手动指定。

|条件|策略|
|---|---|
|首次运行或插件新正式版|目标正式版全量回归、平台验证和交叉对照|
|只有 CLI 正式版更新|当前正式插件和领先预发行插件分别与新 CLI 进行全量回归|
|旧插件、旧 CLI 及历史缺陷对照|每个全量批次一次固定对照。交叉验证在 Ubuntu 上使用共同四项|
|插件新预发行版|与当前正式 CLI 运行全量回归，与对照 CLI 交叉验证|
|上游 main 提交或 CLI 正式版变化|固定 main 的完整 SHA，使用真实 CLI 执行 PKG-271、PKG-272、SDK-DOWNLOAD|
|领先的 CLI 预发行版或上游 main 提交变化|新 CLI 预发行版搭配正式插件全量验收，另保留 main 提交的 SDK-DOWNLOAD 专项|
|没有变化|只更新分支记录和计划，不启动 VS Code|

完整版本组合的执行清单和计数规则见[统一看板说明](release-monitor.md)。CLI 预发行版全量记录使用 ruyi-preview/插件正式版/CLI 预发行版，不复用单项测试结果。开发版两个组合分别记录为 main/SHA/CLI 和 cli-preview/SHA/CLI。按检查时的分支快照执行，不逐个补跑间隔内的提交。force 重跑全部当前组合。

分支内串行处理 auto 和 force。p2-ledger 按分支读取最新未过期的同仓库记录，保存 90 天，空跑会续存。删除运行或所有记录过期可能导致再次执行。更换测试代码后可用 force 主动复验。已记录指该组合的主检查执行完毕，断言失败也会保留，不等于通过。主检查缺失、重复、环境阻塞或脚本错误时不登记对应组合。已有记录不会被一次失败的强制复验抹除。

## 结果和诊断

- p2-plan 给出版本、计划及历史批次。p2-analysis 按任务、模式、后端及编号核对首轮检查。手动历史组使用原有 matched 判定。普通回归一律保留实际失败。
- 每个失败特征仅在同一插件、CLI 和后端内选一条代表用例复验一次。只合并有明确证据的历史特征和重复版本前缀。普通断言按用例分开；启动前整组失败只做一次探测。所有首轮状态仍进入结论，关联项没有独立复验时会明确标记。失败不自动触发旧版本下载。
- p2-verdict 的 overview 将已知问题、待核实特征、关联失败和非业务异常分开统计。clear 仅表示对应的真实用例在本轮通过且没有相同已知特征，不能推断其他版本也已修复。未匹配的失败需要人工核对，不能当作已确认的新缺陷。
- 插件限流沿用独立 runner 机制。网络、启动及界面定位异常最多追加一次诊断，整组未启动时只选一项探测，不能代替整组。脚本错误、其他前置条件阻塞和未知异常保留人工排查。UI 异常时尽力采集可见控件的角色、标签与展开状态，配合截图和 raw.log 使用。发布前需脱敏。
- p2-verdict 包含首轮问题、复验及对照、缺失证据和已记录组合。complete 表示证据完整性，不能作为通过标志。以原始任务、断言和最终工作流结论共同判断。重跑成功不会覆盖首轮失败。无版本变化的绿色运行也不会改变上一轮结果。
- 测试产物保存 7 天，计划及首轮分析 14 天，最终分析 30 天。未接入外部模型，不写入上游仓库，不自动提交 Issue。
