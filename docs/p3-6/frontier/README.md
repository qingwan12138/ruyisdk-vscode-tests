# P3 定向验收报告

[项目首页](../../../README.md) · [逐项覆盖与 Actions 链接](coverage.md) · [本地交互看板](index.html) · [证据台账](ledger.json) · [截图与来源](images.json)

2026-12-29，开发分支 `codex/beta1-issues`。比较 VSIX 0.1.8 与 0.1.9-beta.1，主要使用 Ruyi 0.55.0。按缺口选测，分多个提交取证。没有重跑完整发布矩阵，也没有把补测结果写回早期批次。

## 结论

原始 82 个场景都已有至少一个相关判定。**完整判定 50 项，部分判定 32 项。** 这是逐条核查步骤、前提、预期和证据后的范围分类。完整判定包含可证实的失败。部分判定指场景内仍有条件、步骤或证据没有落实。不能用 82/82 表示通过率。

12 月 29 日的[创建向导补测](wizard/README.md)将 S065、S066、S067、S068、S073 从部分判定补至完整判定。7 次真实界面执行全部通过，Ruyi 输入受控。S068 的源码对照和 VENV-05 的真实 CLI 选版对照各自单列。[向导证据摘要](wizard/receipt.json)独立于 12 月 26 日的原始台账。

|范围|分母|完整判定|部分判定|
|---|---:|---:|---:|
|原验收有记录|57|29|28|
|原先缺少判定|25|21|4|
|高风险|49|35|14|
|中风险|31|14|17|
|低风险|2|1|1|

前两行按来源分组，后三行按风险分组。同一场景的版本、语言、平台及复测不增加分母。[原始验收清单](../acceptance.json)的 38 项仅有通过、19 项包含失败和 25 项无判定按原样保留。旧索引、脚本演练和专项复核均分列。

### 补测 25 个核心场景

19 个使用真实 VSIX 与真实 CLI 的界面路径，6 个使用固定源码与受控输入。首轮按每个必测变体的第一次记录合并，14 项通过、8 项失败、3 项缺判定。末轮按各变体最后一次记录合并，**19 项通过、6 项断言失败、0 项缺判定**。只要一个必测变体发生业务失败就保留失败，全部通过才判通过。专项对照单列，不能替代这 25 项的首轮或末轮。

|末轮失败|定位及证据|当前结论|
|---|---|---|
|S011|[受控消息](controlled-review.md)可以改写选区并触发助手入口。真实教程页另做了[两次复制和 Esc 验证](article/README.md)|未证明普通用户能产生同一跨来源条件。教程页两次粘贴均正确，但 Esc 未关闭菜单。与 #311 的原始现象有区别|
|S023|[Bash 与 sh](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51952853566)用相同工程对照，[脱离插件复核](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51949875754)也见差异|关联 [#307](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/307)，不可把激活脚本的 sh 兼容性只归因于插件|
|S024|[探测与解释器诊断](diagnostics/README.md)。Bash 探测非零仍被选中。另在两个插件版本中同时隐藏解释器，错误信息都指向可用的 printf|非零探测与解释器缺失分开。后者与 #285 相关，不据此认定新版独有|
|S077、S078|[目录链接与多根顺序](venv-review.md)的两种对照，真实 CLI 成功创建环境，实际发现范围与测试预期不一致|真实行为可复现，扫描边界是否符合设计仍待确认|
|S079|[两版复现与截图](s079/README.md)。移走当前环境并刷新后树中已消失，状态栏仍显示旧环境|已复现，同样影响 0.1.8，保留本地待审稿|

### 独立复验与故障恢复

- [S035、S038、S061 的 15 次观察](../reach/verified.md)保留首次脚本错误。S035 限于版本响应延迟时取消，S061 限于本机安装集合变化且普通检查乱序。仅 S038 通过同包、同版本的新旧 VSIX 对照确认重复安装保护回归。
- S043 在两次独立、可恢复的索引损坏条件下，CLI 读取异常却显示与正常无匹配相同的结果。[待审草稿](diagnostics/S043.md)附源码、原始运行和截图。S070 的 VS Code 弹窗确有明确原因，排除“用户完全没有提示”的说法。
- [S039 长下载](duration/README.md)在真实 CLI 和 VSIX 下使用可控速率的本地回环服务。完成分支跨越五分钟后成功。另一分支取消后没有安装，但插件提示安装失败。与 [#312 原条件](../original.md)分别保留。
- [S001、S016、S020、S048](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51960063102)分别补齐最低宿主升级截图、真实粘贴、切换目录后的读取证据、中文路径悬停与落盘。早期动作受旧搜索文本、编辑器定位、缺字体及超长悬停设置影响。复测仍要求完整路径可见，核验实际悬停设置为 500 毫秒。
- [S053 更新](update/README.md)首轮为测试配置误报。复验使用真实 VS Code 宿主和固定模块，发布服务与更新进程为替身，未安装 0.56.0。[S018](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51949103759)在真实宿主呈现六组受控剪贴板错误。均不计作真实软件升级或系统权限故障。
- [S017 窄窗口菜单](edge/README.md)复测在三个真实页面都成功触发了右键菜单。首页和新闻页的按钮右缘超出可视内容区，停止后续操作。教程页按钮可见且复制成功，Esc 和菜单外点击后菜单未关闭。保留失败，范围为部分判定。
- [X001](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51952108519)通过真实 VS Code 与 Ruyi 检查隔离软件源切换、重启和恢复。[X002](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51952113620)以真实 CLI 验证文件大小限制、索引损坏、缓存损坏与进程中断。中断重试成功后仍观察到一个临时目录条目，保留记录至清理。[X003](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51956773227)在私有 128 KiB 文件系统捕获内核 ENOSPC，核实无安装并在解除限制后成功安装同一版本。前两次准备环境失败另存。后两组不涉及 VS Code UI。

## 框架行为

1. [S042 真实补丁与独立故障演练](../author/README.md)演示受限 TypeScript 生成、隔离构建、受信调度、取证和修复。另由本机 Codex CLI 为 [S007、S008、S037、S051、S053](programs.json)生成操作顺序。执行器只接受已经审核的指令，生成文本没有工作流、凭据或推送权限。
2. [第一轮](repair-1.json)、[第二轮](repair-2.json)、[第三轮](repair-3.json)保留原始候选。以 S051 为例，[初次](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51948421480)、[第一次复测](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51949872083)、[第二次](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51951063711)、[第三次](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51952108519)分别保存语言标签和驱动会话问题。修复仅调整观测动作，原有断言、后端和失败记录保留。新增页面对象与其他测试驱动调整属于框架开发。
3. [本机一次性事件处理](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51952853566)从 10 个事件中核对插件预发行、Ruyi 预发行和 #307 三个条件，实际派发两项。再次读取同一组合得到相同指纹。仅消费已形成判定的事件，断点恢复先查回执，未知组合需审核。
4. [视觉辅助实验](../vision/README.md)使用本机 CLI 和隔离 Webview，真实宿主提供独立回执。复测命中 8 个目标，两个负例均拒绝操作，3 个只读动作恢复成功，16 个反例安全停止。首轮 v09 超时原样保留。真实插件固定回归不依赖模型。
5. [经验库](experience.json)将原始 Issue、相近场景、已确认回归、误报和范围限制分开。检索仅提供建议。未自动提交 Issue、合并 main、启用后台任务或接入独立付费 API。

## 12 月 29 日核验记录

- Windows 上 TypeScript 构建和工作流静态检查通过。24 项向导、验收与看板检查和 11 项源码测试工具检查通过，包含语言混用、旧提示、重复请求、错误勾选、提前处理通知和缺失证据等反例。另将内存中的录屏摘要替换为错误值，复核程序按预期拒绝。
- [联合任务](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/52532286361)保留 37 张步骤截图和 7 张用例结束截图。选取 7 张截图和 1 段原始录屏纳入[向导归档](wizard/README.md)。每份文件均有 SHA-256 校验。
- 通过 `p3:frontier -- --offline` 对照原件。12 月 26 日台账摘要未改变。Edge 在 1330、780、390、320 像素宽度下验证覆盖筛选、中文脚本异常明细与直接跳转，检查了本地链接。

## 12 月 26 日核验记录

- TypeScript 编译和 `p3-replay.yml` 的 actionlint 检查通过。Windows 沙箱第一次拒绝在临时目录创建目录联接，原断言在宿主执行后 234 项本地兼容性检查全部通过。另有 146 项新增模块检查和 4 项台账检查通过。它们均为本地工程检查，不计入插件业务判定。
- 取证机对 16 个定向批次、10 个专项实验批次与 32 张归档截图逐项比对。前者含 73 条执行记录，后者有 80 份原件。早期 57 个场景另有 160 条分层记录。关联运行、脚本演练和重复对照不会变成新增场景。
- Edge 在离线模式下验证 1330、780、390、320 像素宽度的筛选、展开、深层链接和本地文件引用。用例和日志仅以转义文本展示。看板不加载网络资源，点击 Actions 链接后才访问 GitHub。

## 本地复核

使用仓库指定的 Node 版本。依赖安装后，下面的命令不调用模型，也不派发工作流。

```sh
npm ci
npm run build
npm run p3:frontier
npm run p3:experience -- --issue 312 --json
npm run p3:focus -- --case S039-finish,S039-cancel --budget 2
```

本地浏览器打开 `docs/p3-6/frontier/index.html`，可以按编号、风险、覆盖程度或 Issue 筛选。GitHub 网页可直接阅读 [Markdown 版](coverage.md)。看板叠加[原始台账](ledger.json)与[向导补测](wizard/receipt.json)。每批保留其实际提交、任务编号与文件摘要。未另行归档的原始日志和录屏仍受 Actions 保留期限制。

仅在保存了原始报告和下载目录的取证机上运行以下命令，不会重新执行产品测试。

```sh
npm run p3:frontier -- --offline
node dist/frontier/lab-proof.checks.js --artifacts
node dist/frontier/prior.checks.js --artifacts
npm run p3:focus -- --resume 60118f9b60443f9b --offline
```

最后一项读取已完成的 Bash 与 sh 对照，因为保留 sh 失败，按设计返回非零。缺原件时应补齐原始证据再比对。离线快照核验不等同于新版本测试。

优先处理仍未完整验证的 14 个高风险场景，详见[逐项边界](coverage.md)。未知版本和未映射的 Issue 仍需审核动作与预期。已确认的行为、疑似异常和待确认的产品约定分开跟进，新增功能识别率和脚本误报率还没有足够独立样本。
