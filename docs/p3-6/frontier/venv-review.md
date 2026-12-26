# 虚拟环境发现边界复核

[首轮 Actions #51947571104](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51947571104) 使用[测试提交 015bd55](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/015bd5569a7eb186d3ca8f212b3d4807e0d46c9c)、Ubuntu 24.04 x86_64、英文 VS Code 1.149.0、插件 0.1.9-beta.1 和真实 Ruyi 0.55.0。两个场景均经 ExTester 操作插件向导。`code` 进程调用 `ruyi venv --toolchain gnu-plct-rv64ilp32-elf --without-sysroot generic <目标>`，退出码均为 0，目录中均有激活文件。

**两项探索性断言均保留失败。** 用户能走通两条创建路径。截图、实际命令参数和目录摘要相符，没有发现选错目录、误读树节点或把 CLI 创建失败当成扫描失败的证据。待核实的是产品应当扫描哪些目录。当前证据不足以认定违反官方承诺或引入了新回归。

| 场景 | 首轮实际行为 | 待确认的预期 |
| --- | --- | --- |
| [S077](../../p3-2/0.1.9-beta.1/scenarios.md#s077) | 工作区内的 `link` 指向同一临时区中的外部空目录。在向导输入 `./link/linked`，外部目录实际生成 `linked`。创建成功且没有扫描范围警告，立即和点击 `Detect Venvs` 后均显示 `link/linked`。 | 测试要求按真实落点排除外部环境并提示。按工作区内的逻辑路径解释时，提示和树一致。符号链接应按哪种路径计算尚未明确。 |
| [S078](../../p3-2/0.1.9-beta.1/scenarios.md#s078) | 工作区包含同级目录 `p3-first` 和 `p3-second`。在向导输入第二个根下 `second-env` 的绝对路径，提示不会自动发现。创建后、刷新后、重开后环境树均为空，资源管理器可见第二根下的实体目录。 | 测试要求每个工作区根都扫描。第二根中的直接子目录确实未展示，尚需确认插件是否承诺支持全部根。 |

## 源码与用户可达性

- [插件说明](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/README_zh.md#L22-L33) 提及工作区自动发现和自定义创建路径。[创建向导](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/venv/create.command.ts#L238-L252) 允许直接输入路径，[创建服务](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/venv/venv.service.ts#L162-L181) 将其传给 CLI。两项均无需修改插件或绕过可见控件。
- [外部路径修订 ea2e423](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/ea2e423108734be3d6380cf1b65321f2eb7179f9) 及[创建后范围判断](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/venv/create.command.ts#L330-L358) 按 `path.resolve` 和 `path.relative` 处理路径，未在此处展开符号链接。浅层逻辑路径符合扫描深度。对照 S075 中，`one`、`sub/two` 被发现，`sub/deeper/three` 有警告且不显示。
- [工作区路径](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/common/helpers.ts#L21-L29) 和[扫描入口](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/venv/detection.helper.ts#L18-L47) 只取 `workspaceFolders[0]`，扫描模式为 `{*,*/*}/bin/ruyi-activate`。这能解释第二根路径提示与扫描结果一致。不能仅凭展示行为推断激活或删除权限，复验不执行这些操作。
- [0.1.8 的扫描入口](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/637f0c13f4f08d450726d5787195c47f818fcb01/src/venv/detection.helper.ts#L18-L47) 与测试版相同，都只扫描第一个根。[旧版创建判断](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/637f0c13f4f08d450726d5787195c47f818fcb01/src/venv/create.command.ts#L325-L350) 也未展开符号链接。此处仅比较源码，两项均未跑旧版 UI 对照。
- [查重记录](./dedup.json) 未发现完全对应的已知问题。[#88](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/88) 讨论工作区之外的使用场景，无法据此确定符号链接或多根支持策略。两项先保留待审核。

## 复核入口

下载上述运行的 `p3-front-S077/p1-ui-NFbDX8`、`p3-front-S078/p1-ui-NwCvln`。在 `P3-FRONT-S0xx.json.result` 中查 `actual.created[0]` 的 `call`、`real`、`manifest`、`terminal` 和 `view.rows`，再对照 `actual.refreshed.rows`。S078 另查 `actual.reopen` 和 `actual.reloaded.rows`。

| 首轮对象 | 关键截图 |
| --- | --- |
| S077 | `S077-create-1.png`、`S077-refresh.png` |
| S078 | `S078-initial-roots.png`、`S078-create-1.png`、`S078-reopen.png`、`S078-reloaded.png` |

## 定向补证结果

[Actions #51954098067](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51954098067) 在[提交 92043d5](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/92043d58cee913d42d81572956ebb00704514c9d) 上使用相同版本的 VS Code、插件和 Ruyi。[补证脚本](../../../src/frontier/roots.ts) 复用首轮向导和[原断言](../../../src/frontier/venv-judge.ts)。**两项均复现首轮失败**，不增加场景分母。以下截图可点击查看原图。

### S077-link　只增加目录链接，外部环境就出现在列表中

向导用外部绝对路径创建 `control` 后提示不会自动发现，刷新后列表为空。在工作区新增指向它父目录的符号链接 `link`，再次点击 `Detect Venvs`，列表出现 `link/control`。两次刷新之间没有执行新的 `ruyi venv` 命令。两图右下角保留的是同一次外部创建通知。

| 无链接，刷新后为空 | 仅新增链接，刷新后显示 `link/control` |
| --- | --- |
| [![外部创建后列表为空](./venv/S077-link-external-refresh.png)](./venv/S077-link-external-refresh.png) | [![新增目录链接后发现同一环境](./venv/S077-link-link-only.png)](./venv/S077-link-link-only.png) |

随后在向导输入 `./link/linked`，创建成功且没有扫描范围警告。侧栏同时显示 `link/control`、`link/linked`。两次创建命令的退出码均为 0。对照环境 `control` 的实际路径、设备号与 inode（`66305:4764357`）、目录摘要（SHA-256 前 12 位 `b2cb99301786`）全程一致。可确认扫描沿链接发现了原有环境，是否应该排除该路径仍待明确。

### S078-swap　只交换根目录顺序，同一环境随之显隐

在 `p3-second` 下创建 `second-env` 后收到不会自动发现的警告。按初始顺序重开后列表为空。修改同一工作区文件的根目录顺序再重开，环境出现。恢复原顺序再重开，环境消失。两种顺序下手动刷新结果均与重开时一致。

| 工作区根顺序 | 资源管理器中的实际目录 | 刷新后的 RuyiSDK 侧栏 |
| --- | --- | --- |
| `p3-second` 调到首位 | [![第二根排首位](./venv/S078-swap-swapped-roots.png)](./venv/S078-swap-swapped-roots.png) | [![显示 second-env](./venv/S078-swap-swapped-refresh.png)](./venv/S078-swap-swapped-refresh.png) |
| `p3-second` 恢复到第二位 | [![第二根排第二位](./venv/S078-swap-restored-roots.png)](./venv/S078-swap-restored-roots.png) | [![环境列表再次为空](./venv/S078-swap-restored-refresh.png)](./venv/S078-swap-restored-refresh.png) |

整个过程只执行一次 `ruyi venv`，退出码为 0。七次观测中 `second-env` 的实际路径、设备号与 inode（`2049:4764344`）、目录摘要（SHA-256 前 12 位 `8fd0a7f4a4ae`）均未变化。已确认当前版本只扫描首根的用户可见限制。正式支持范围仍需上游说明。

### 核查补证原件

在该次 Actions 的两个产物中，分别对照 `calls.jsonl` 和 `P3-FRONT-S077.json.result` 或 `P3-FRONT-S078.json.result`。两项的 `actual.originalFaults` 均保留首轮对应断言，`actual.faults` 另含补证结果。

| 产物及目录 | 可复核的 `actual` 字段 |
| --- | --- |
| `p3-front-S077-link/p1-ui-MKoHxh` | `direct.view`、`directRefresh`、`added`、`retained` 的 `target` 相同，`visibleViaLinkAlone` 为真 |
| `p3-front-S078-swap/p1-ui-DxPv8G` | `orders` 核对根顺序，比较 `reloaded`、`swappedRefresh`、`restoredRefresh`，`visibleOnlyWhenFirst` 为真 |
