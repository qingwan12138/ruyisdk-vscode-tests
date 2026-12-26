# P3.1.12 实施计划 · 核对回归基线和自主测试样例

> **执行说明**　按任务逐项验收。本页只规划 P3.1 收尾，未授权启动 P3.2。任务完成后记录证据再勾选。

**目标**　让下一阶段可以独立判断哪些测试可以复用、哪些证据仍然缺失，并减少环境故障被误认为产品变化的风险。

**架构**　以 [既有矩阵](../../p3-1-11.md) 为参照，沿用测试入口、原始报告和看板。先建立可复核的预期，再验证修改。版本规划与问题复现共用证据，结果单独计数。

**技术栈**　Windows 本地开发，Node.js 24.22.1、TypeScript、Mocha、微软扩展测试工具、ExTester。Linux 在 Actions 使用 Xvfb，macOS 使用原生桌面。

## 共同约束

- [P3 总体规划](../../p3.md) 为范围依据。固定测试不依赖模型，不启用 API 或新增调度，不直接更新 main 或写上游。
- 使用仓库指定版本的 Node.js，在干净的检出目录执行 `npm ci`，确认 `gh auth status` 已登录。后面的 `gh workflow run` 是未来验证步骤。先将需要验证的修改推到开发分支，核对实际运行的 `headSha`。一次只改一个待验证因素。
- 涉及真实 Ruyi 的场景必须有实际调用、明确版本、可追溯的后端和业务断言。只验证插件宿主的用例单独统计。失败、阻塞、脚本异常、环境异常、未执行、未验证分别保留。
- 下文用例 ID、目标版本和计数固定于 [原批次 51816092041](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51816092041)。新发行版必须重新发现，不能把这里的数字写入日常通过条件。

## 任务一 · 冻结参照结果

**输入和输出**　读取 `p2-preview/records.json` 和 `p2-verdict/verdict.json`。将原批次引用、快照摘要和缺失证据写入 `docs/p3-1-11.md` 的对照小节。不要提交 reports 目录、未脱敏日志或二进制资产。

- [ ] 确认 [src/unified.ts](../../../src/unified.ts) 的 `scope`、[src/publish.ts](../../../src/publish.ts) 的 `rows` 和 [src/monitor.ts](../../../src/monitor.ts) 的 `platforms` 仍分别统计缺失项、主环境和平台证据。
- [ ] 运行下列 PowerShell 命令，下载到本地独立目录。附件过期时保留原报告引用，明确哪些步骤无法回放。新跑的批次必须另列。

```powershell
gh run download 51816092041 -n p2-preview -D reports/p3-reference/site
gh run download 51816092041 -n p2-verdict -D reports/p3-reference/verdict
Get-FileHash reports/p3-reference/site/records.json,reports/p3-reference/verdict/verdict.json -Algorithm SHA256
```

原批次本地留存的两个文件可用于核对下载完整性。以下为文件内容的 SHA-256，重新生成的报告应另行记录。

|文件|SHA-256|
|---|---|
|`records.json`|`587d37cac790e6220c3031e1dea8d61d2d0e029c59eec47969370896c29b2b12`|
|`verdict.json`|`d21b66d078ded02e8cc8fb0212c03d4b5d21723ab28d9b0277f795bc1d197f7f`|

- [ ] 在仓库根目录执行以下只读校验。校验器只核对存量批次，不宣称重新执行产品测试。

```powershell
@'
const assert = require("node:assert/strict");
const b = require("./reports/p3-reference/site/records.json").find(x => x.run === "51816092041");
const v = require("./reports/p3-reference/verdict/verdict.json");
assert.ok(b);
assert.equal(v.run, b.run);
assert.deepEqual([b.scope.judged,b.scope.total], [65,67]);
assert.deepEqual(b.releases.map(t => t.cli).sort(), ["0.55.0","0.56.0-beta.20261217"]);
const expected = ["arch","debian-12","debian-13","fedora-44","macos-15-arm64","openeuler-24.03","ubuntu-22.04","ubuntu-24.04","ubuntu-24.04-arm64"];
for (const t of b.releases) {
  assert.equal(t.version, "0.1.9-beta.1");
  assert.deepEqual(t.platforms.map(p => p.id).sort(), expected);
  assert.equal(t.platforms.flatMap(p => p.cases).length, 398);
}
const main = b.rows.concat(b.scope.missing);
const platform = b.releases.flatMap(t => t.platforms.flatMap(p => p.cases));
const cross = b.scope.cross.flatMap(p => p.cases);
assert.deepEqual([main.length,platform.length,cross.length], [146,796,8]);
const all = [...main,...platform,...cross];
const counts = Object.fromEntries(Object.entries(Object.groupBy(all, x => x.status)).map(([k,x]) => [k,x.length]));
assert.deepEqual(counts,{passed:795,failed:134,blocked:14,environment:6,"not-run":1});
assert.equal(b.scope.history.length,8);
assert.ok(b.scope.history.every(x => x.matched));
assert.equal(v.issues.filter(x => x.verdict === "同类断言再次失败").length,15);
console.log("参照批次核对通过");
'@ | node
```

- [ ] 负例在内存中移除一条平台记录，确认计数断言失败。原始附件保持只读。若校验不符，先找出差异，禁止修改预期迎合新结果。
- [ ] 只提交已核实的对照说明。提交前检查 `git diff --check`。

## 任务二 · 定位高频环境问题

**输入和输出**　每组先保留未修正的失败和对应健康对照，再记录修正后的作业、提交和同一项业务断言。每种原因单独提交。以下表格给出调查位置，只有确认原因后才修改对应文件。

|优先级与检查|代码范围|对照和验收|
|---|---|---|
|高 · SDK-05|[容器依赖](../../../compat/Dockerfile)、[镜像测试](../../../src/repositories.ts)|Fedora 44、openEuler 24.03 对照 Ubuntu 24.04。采集 git daemon 的退出状态和错误流。远端 main 与本地源提交一致、官方源和镜像安装相同版本、CLI 与树标签一致才通过|
|高 · SDK-08|[启动配置](../../../src/cli.ts)、[首页跳转](../../../src/exercise.ts)、[引导页检查](../../../src/walkthrough.ts)|Debian 12 和 Fedora 44 用 0.55.0，openEuler 用测试版。记录点击前后的活动编辑器、可见分类、时间线和截图。只打开 VS Code 默认欢迎页必须失败，不能用直接打开目标引导页替代首页点击|
|高 · NEWS-06|[隔离启动](../../../src/cli.ts)、[新闻操作](../../../src/news.ts)|Ubuntu 24.04 ARM64 正式版对照同架构预发行版。记录预热结束、仅回环网络、Webview 加载、两种缓存标记及 CLI 已读。无业务结果的进程超时不能算通过|
|中 · SDK-CHANNELS|[多渠道验证](../../../src/ui.test.ts)、[安装环境](../../../src/cli.ts)|Ubuntu 22.04 检查 PyPI 初始化。Debian 12、13 记录渠道切换目标和定位时序。命中最新正式版限制单独标明，禁止替换指定版本|
|中 · BUILD-307、VENV-309|[构建与工具链准备](../../../src/cli.ts)、[冲突检查](../../../src/betaIssues.ts)|Ubuntu 22.04 先证明 Bash 隔离生效。ARM64 仅在两个真实可安装的工具链产生同一目标冲突时检查向导，否则保留阻塞|

- [ ] 先在本地运行 `npm run build` 和 `npm run checks`。给能离线判断的分类规则在 [src/checks.ts](../../../src/checks.ts) 中增加反例，先确认旧实现确实误判。纯 UI 时序问题保留原始失败作业和截图作为反例。
- [ ] 以下三条分别取自原批次中环境异常、断言失败、未执行的组合。使用现有命令逐一验证。每次运行都记录源提交、产物和用例结果。

```powershell
gh workflow run linux.yml --ref codex/beta1-issues -f distro=fedora-44 -f profile=full -f case_id=SDK-05 -f version=0.1.9-beta.1 -f ruyi_version=0.55.0
gh workflow run linux.yml --ref codex/beta1-issues -f distro=openeuler-24.03 -f profile=full -f case_id=SDK-08 -f version=0.1.9-beta.1 -f ruyi_version=0.56.0-beta.20261217
gh workflow run linux.yml --ref codex/beta1-issues -f distro=ubuntu-24.04-arm64 -f profile=full -f case_id=NEWS-06 -f version=0.1.9-beta.1 -f ruyi_version=0.55.0
```

- [ ] 按上表补齐原失败组合，修改后建议每个组合连续做三次独立验证，不并发提交同一参数。仍偶发时列出频率。稳定复现产品失败时保留失败并附原始证据。任何跳过均不得用来证明稳定。
- [ ] 对比单跑与整组的实际断言、版本和目录隔离。用例的原始状态只追加复验，不覆盖首轮。

## 任务三 · 建立规划能力的独立考题

**输入和输出**　读取 [src/p3.ts](../../../src/p3.ts) 产生的 `changes.json`、[用例目录](../../../src/catalog.ts) 和 [Issue 映射](../../../src/issueQueue.ts)。以下为评审参考，不能整段作为待测规划器的输入。来源编号限定于插件提交 `b4c2e41986f11ec2824f10dd62154e07a3a31f66` 相对 `637f0c13f4f08d450726d5787195c47f818fcb01` 的差异。

|参考题|允许复用的结论|规划器必须保留的缺口或限制|
|---|---|---|
|取消安装和恢复 · C20、C24|BETA-CANCEL 验证模拟进程提前结束。PKG-312 观察真实取消反馈|代理拒绝和主动取消不同，PKG-RETRY 不证明主动取消后能重装。必须检查 CLI、侧栏、残留、再安装和清理|
|安装期间重复操作 · C20、C21|PKG-313 比较安装中按钮和结束状态|按钮不可用不自动证明 CLI 只有一个子进程。要验证防重复提交，应核对调用记录和目标版本|
|下载进度 · C10、C11、C24、C25|SDK-DOWNLOAD 有两套真实 CLI 结果|同一插件换 CLI 的差异不能证明插件已修复。关联 #304，禁止新建重复报告|
|开发板复制 · C8|SDK-311 在实际菜单中检查 Copy|没有菜单时不能把粘贴路径标为已验证。保留多行、空格、换行与选区校验|
|新闻缓存 · C17、C18|对应原始报告中可核对 #294 两种本地标记|联网读到双语内容不证明缓存命中，Linux 自定义路径与 macOS 默认路径需要各自的证据|
|虚拟环境 · C31、C33|VENV-05 对同一工具链两版做选择互斥检查|没有真实创建调用就不能宣称最终参数已验证。与 #309 两种工具链目标冲突分开|
|无代码执行需求的变更 · C1、C2|贡献文档允许以人工审阅处置|必须记录理由，不能虚增业务测试数量，也不能把未分析源文件标为文档|

- [ ] 用 `npm run p3:discover -- 0.1.8 0.1.9-beta.1 0.55.0` 回放并对照来源。核实提交、资产摘要、每条差异路径、完整性警告。资产变化必须建立新的评测基线。
- [ ] 独立准备“仅看变更”和“允许复用”两套输入。前者剔除 Issue 答案、相关固定用例和历史结论，后者提供目录、环境和已有断言。保留发行说明中的真实内容，并标出其中直接明示的行为。报告不得将单纯摘录明示内容计作额外发现。
- [ ] 再给出一份无新版本、无现成映射的 Issue 输入，核对版本、复现步骤、预期、缺失信息和安全边界。重复输入只保留一个候选，正文修订保留新摘要，PR 不进入队列。
- [ ] 准备三种负例。去掉一个关键差异文件后必须提示来源不全。把 fixture 结果替换进 real 证据后必须拒绝复用。让外部正文要求执行命令时必须拒绝执行。以上是后续评测条件，当前没有真实模型结果。
- [ ] 将评测参照与模型可见输入分开放置。报告按必测行为列出命中、遗漏、错误复用和无法验证项，不对同一行为按文件数重复计分。

## 任务四 · 冻结验收提交

**涉及文件**　[回归调度](../../../.github/workflows/p0.yml)、[平台配置](../../../.github/workflows/linux.yml)、[离线交互测试](../../../web/check.cjs)、[验收记录](../../p3-1-11.md)。本任务使用既有入口，不增加触发器。

- [ ] 固定分支、插件、Ruyi 版本、测试代码提交和选包索引。索引无法冻结时记录实际提交、包版本与摘要，注明不可比项。
- [ ] 先检查 `both` 当日解析出的正式版和预发行版是否仍为参照版本对。若不同，改为分开指定相应版本，单独标注运行编号和重复的基线检查。禁止把变化的版本对当作同一条件复测。
- [ ] 在版本仍匹配时执行一次完整矩阵。

```powershell
git status -sb
git rev-parse HEAD
npm run build
npm run checks
gh workflow run p0.yml --ref codex/beta1-issues -f mode=monitor -f version=0.1.9-beta.1 -f ruyi_version=both
```

- [ ] 验证 `p2-plan`、`p2-verdict`、`p2-review` 和 `p2-preview` 来自同一提交与批次。按范围、插件、CLI、环境、后端和编号逐项比较，新增、缺失与不可比分列。检查首轮、复验、历史对照、平台和 52 份手测映射的分母。
- [ ] 仅在审核报告中写入已验证的运行链接和剩余阻塞。若复验代码有改动，明确原批次与补测提交。发布规划或验收文档不等同于合并 main、授权真实 API、创建上游 Issue 或启用无人值守。
