# 版本联动与兼容性看板

## 选择运行方式

在 RuyiSDK regression 工作流中选择分支。下例从开发分支运行，合并后改用 main。

```sh
gh workflow run p0.yml --ref codex/p3-1-monitor -f mode=monitor -f version=latest -f ruyi_version=0.55.0
```

|模式|触发范围|自动记录|
|---|---|---|
|monitor|手动验证一个版本，latest 优先选择领先的预发行版，否则选择当前正式版。也可填这两者之一的确切版本|不更新自动去重记录|
|auto|读取已有版本记录，按新组合调度。定时任务沿用原有默认分支配置|按分支记录|
|force|按原策略重跑正式版矩阵和兼容性组合，同时重采集当前发行版本并执行平台组|按分支记录|
|plan|查看发现结果，不运行测试|不更新|
|report|version 填历史运行编号，重建看板和审核附件|不重新执行用例|

普通 core、指定用例、开发提交及 CLI 预发行版探测不额外触发平台组。监测覆盖最新正式版和仍领先于正式版的最新预发行版。两次扫描之间若发布多个中间版本，可用 [P3.1 命令](p3.md) 回补差异，中间版本不自动逐一回归。

## 如何解读一次运行

1. discover 从 GitHub Releases 识别版本。正式版对照上一正式版，预发行版对照当前正式版。changes 在独立任务保存发行说明、VSIX 摘要、标签差异、提交和 PR，连续预发行版还保留增量。缺失基线、缺少摘要或比较不完整均不能视作采集通过。
2. 原有自动回归保留正式版矩阵、预发行版核心探测和独立复验。monitor 只运行核心三项，分别为真实 HOST、固定数据的 UI 搜索 PKG-271、真实 UI 安装 PKG-04。固定数据只替代 CLI。此处和跨平台基础组有重叠，不合并计算覆盖率。
3. platforms 复用 [兼容工作流](linux.md)，每个版本同时最多三个环境。八个 Linux 环境各 4 项，CLI 0.55.0 另有实验性 macOS ARM64 三项。其他 CLI 版本只安排 Linux，macOS 不计入分母。仅运行 smoke，不含下载实时进度等扩展项。
4. conclude 检查变更和平台证据。缺失、重复、版本或架构不符不能记为通过，相关组合不写入自动完成记录。已完整执行的断言失败保留失败状态，避免每天重复触发同一已知失败。任务失败时检查原始日志及附件，不能仅凭工作流颜色判断产品缺陷。
5. publication 使用同一批次数据生成 [回归看板](dashboard.md)，在 Chrome 中检查页面。按批次选择，展开各环境查看用例。可在页面地址末尾加 #运行编号 定位批次。变更统计仅说明采集范围，不代表新增行为都已测试。既有用例的缺陷匹配、复验和审核草稿沿用 P2；平台组独立展示，不自动向上游发帖。

## 获取证据

- 分支运行下载 p2-preview 并解压，直接打开 index.html。快照嵌入数据，审核过的图片需与页面同目录。开发分支不部署 Pages、不发通知。历史记录从主线快照和本分支最近的版本预览读取，独立预览不会污染主线。
- changes-版本号 含 changes.json，platform-版本号-环境 含 compatibility.json、逐项报告及日志。原始报告和预览保留 14 天，p2-verdict 保留 30 天。超期后可能无法重建完整批次。
- 若需要重新生成尚在保留期内的预览，可执行下列命令，替换运行编号。回放不会将旧结果标成新测试。

```sh
gh workflow run p0.yml --ref codex/p3-1-monitor -f mode=report -f version=51582815101
```

## 分支验收记录

2026-12-24，使用 Ruyi 0.55.0 在独立分支手动触发 monitor。每批核对 35 份平台原始报告及其来源、架构、版本和后端。核心组和平台组分开计数。

|插件与运行|核心组|九环境基础组|结论|
|---|---|---|---|
|[0.1.9-beta.1](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51582815101) · 61bc11a|3/3|35 通过|自动选择领先预发行版，基线 0.1.8|
|[0.1.8](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51583598290) · f7fd7af|1 通过，2 失败|17 通过，17 失败，1 阻塞|手动指定正式版，基线 0.1.7。首次结果和两次独立用例复验均保留|

- 正式版的 PKG-271 在九环境失败，PKG-04 在八个 Linux 环境失败。核心组命中历史 #271、#272 的特征。17 个失败执行项集中在两条用例上。macOS 的 PKG-MAC 在下载 315 MiB 软件包时阻塞，最后一条记录为 299 秒、306 MiB。与[插件安装超时 300 秒](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/637f0c13f4f08d450726d5787195c47f818fcb01/src/packages/install.command.ts#L57)吻合，尚未独立确认因果。
- 原始正式版采集缺少 screenshot.png 的二进制补丁。[7e96a18 独立回放](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51584273363)通过完整文件树还原和重复采集去重检查。正式版 39 个文件、20 个新增提交、16 个关联 PR，预发行版分别为 35、29、24。该回放未重跑插件，未改写原始告警。
- [预发行版看板](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51585179975)及[包含两批数据的看板](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51586237031)均由 b8e46ef 生成，通过 Actions 的 Chrome 离线检查。下载后者的 p2-preview，在批次选择器中切换版本。最新一次看板构建成功仅表示页面可用。
- 本地构建和 45 项检查通过。分支验证没有触发默认分支定时任务、正式 Pages 部署或通知。未在同一最终提交重跑两套平台测试。

## 深度验收和异常审核

`depth` 只手动执行。指定版本后，工作流使用同一测试提交和四个固定发行标签。输入不允许使用 latest、重复的插件标签或重复的 CLI 标签。先确认两个 CLI 版本具有对应 Linux 架构的官方发行资产和摘要。

```sh
gh workflow run p0.yml --ref codex/p3-1-monitor -f mode=depth -f version=0.1.9-beta.1 -f reference=0.1.8 -f ruyi_version=0.55.0 -f alternate=0.56.0-beta.20261217
```

|分组|场景|计数|
|---|---|---|
|目标插件 × 主 CLI|八个 Linux 环境，各自运行 HOST、PKG-271、CLI-PKG、PKG-04、SDK-DOWNLOAD 和 VENV-03|48|
|其他三个插件 × CLI 组合|Ubuntu 24.04 x64 只跑共同的前四项|12|
|异常与边界|目标插件和主 CLI，独立任务验证取消搜索、字面搜索、离线安装、离线新闻、离线更新和恢复重试|6|

版本交叉表包含 16 格，共用主组合的四项。CLI-PKG 仅验证真实 CLI。PKG-ABORT 在已有搜索的基础上编辑并取消，校验原结果、提示和再次打开时的预填值。PKG-LITERAL 使用前后空格和含特殊字符的混合大小写字符串，核对空结果提示及清除后的分类。它们属于单独选择的 explore 组，不改变常规回归分母。

### 复查报告

`p3-depth-review` 含 summary.md、results.json、history.json 和按需生成的审核附件。摘要按平台、插件、CLI 和用例列出结果。在原运行中按 results.json 中的 artifact 名称找到截图和日志。原始任务失败后仍会尝试汇总。没有报告、存在重复报告或运行编号、提交、模式、架构、后端、版本不匹配时标为 unverified，不能记为通过。

按相同平台、版本对、模式和用例查看最近 10 批的变化。相同运行号只计一次，不纳入晚于回放目标的结果。深度历史保存最近 40 批，按分支隔离，产物保留 90 天。基础组看板独立统计，不混入扩展组。连续失败不等于多个缺陷，出现变化也不能直接断定测试不稳定。

- 已知特征优先关联具体 Issue。已关闭问题还要核对修复提交与测试版本的关系。修复未包含时标为历史对照，无法确认时保留待核实。
- 新断言失败及疑似复发才生成待审核 Markdown；相同用例或已知编号、相同版本对的跨环境证据合并。候选关键词不自动判为同一缺陷。
- 阻塞、脚本错误、未执行或证据不足不生成产品缺陷草稿。上游索引不可用时保留结果，停止拟稿并报告异常。所有审核均只读上游。

在原始附件有效期内可指定同一分支、同一组版本和原始运行号重新生成报告。原始边界任务保留 7 天，平台附件 14 天。仅回放报告时，工作流成功表示证据处理成功，原用例判定仍需读取 summary.md。

```sh
gh workflow run p0.yml --ref codex/p3-1-monitor -f mode=depth-report -f depth_run=51621823942 -f version=0.1.9-beta.1 -f reference=0.1.8 -f ruyi_version=0.55.0 -f alternate=0.56.0-beta.20261217
```
