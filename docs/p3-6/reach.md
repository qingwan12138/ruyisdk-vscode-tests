# S035、S038、S061 定向复验

2026-12-26 · [P3 主报告](../p3-final.md) · [逐次结果](reach/verified.md) · [证据摘要与哈希](reach/verified.json) · [Codex CLI 生成记录](reach-plan.json)

**后续复验** · [S038 同一提交上的自然下载对照](probes.md)已取得双进程退出后的刷新结果。新增两条记录与本页原始 15 条分开保存。

**三项都在官方 0.1.9-beta.1 VSIX 中观察到异常。S038 已经通过新旧版对照确认回归。S035 与 S061 只对下表中的特定时序成立。** 本次未执行全量矩阵，未修改上游或发帖。原 P3 的 82 项分母、57 项获得关联判定的统计保持不变。

|场景|实际确认|未证实的说法|
|---|---|---|
|S035 取消安装|版本探测返回前取消，插件随后启动了一次真实 Ruyi 安装进程。包仍未安装，同版本重试成功。|取消后一定会装上、下载完整包或造成持久损坏|
|S038 重复安装|同一版本仍能再次确认，两个真实进程竞争同一目标。自然下载也触发了双进程。0.1.8 两组对照都只启动一个。|所有重复点击都会损坏缓存，或两个进程都成功安装|
|S061 更新检查|普通管理检查重叠且本机安装集合发生变化时，较早的扫描会让过期建议重现。独立复现两次。|插件内主动升级也失败，或 GitHub 真的返回了乱序版本号|

## S038 · 同一个版本可以重复发起安装

建议优先审核该项。已有 [#313](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/313) 描述树上看不到安装中状态，本次确认了同一入口可以再次提交安装。两个版本均从全新 HOME 启动，Ruyi 为 0.55.0，两个对照包为 `11.0.0-ruyi.20260421`。比较前核对预检输出中的所有 10 条记录，按行排序后内容相同。没有假定整个远端索引被固定。

1. 打开 RuyiSDK Packages，搜索 `qemu-system-riscv-upstream`，展开包，选择对应版本并确认安装。
2. 首个通知仍在时，将鼠标移回同一版本。只在安装按钮可见、启用时再次点击并确认。没有直接调用扩展命令。
3. 比较通知、版本行、子进程及最终的 `ruyi --porcelain list`。对照组使用相同操作，按钮消失就不再点击。

|条件|0.1.8 正式版|0.1.9-beta.1|
|---|---|---|
|`qemu-system-riscv-upstream`，自然下载|[单进程，安装成功](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51900276595)|[双进程均失败，原始结果阻塞](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899850750)|
|`qemu-user-riscv-upstream`，暂停首个进程以便观察|[显示忙碌，无重复入口，安装成功](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899370512)|[双进程，先发失败、后发成功](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899344698)|
|`wlink`，暂停首个进程|[旧版看不到相应分类](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898786894)，不作成功对照|[第一次](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898722641)与[第二次](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899319989)各有一进程报 `Directory not empty`，另一个成功。失败顺序不同。刷新后安装状态正确。|

![未暂停进程时，右下角同时出现两个相同软件包的安装通知](reach/S038-live.png)

自然下载中，第一个进程启动后约 4.56 秒，第二个进程进入真实 CLI，此时第一个仍存活。两份 `install-*.stderr` 指向相同的中科院镜像 URL 和缓存路径。不同请求分别报告完成 95,720,659 字节。后发进程先报告 SHA-256 不符和删除缓存文件，先发进程随后报告该文件不存在。最终 CLI 显示未安装、未缓存。因两次安装都未完成，原始 UI 用例未走到刷新终态，保留 `blocked`。这组记录直接证明用户入口可触发并发。单次哈希错误不足以推断镜像内容有误，也不能据此确定 Ruyi 内部发生错误的具体写入顺序。

[正式版安装行](reach/S038-stable.png) · [测试版安装行](reach/S038-beta.png) · [同一次操作同时显示成功和失败](reach/S038-conflict.png)

源码中，[正式版安装前标记忙碌](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/637f0c13f4f08d450726d5787195c47f818fcb01/src/packages/install.command.ts#L45-L61)，[测试版直接进入进度初始化并保留结束时的清除操作](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/install.command.ts#L45-L64)。[树提供器](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/package-tree.provider.ts#L210-L249)依赖这个标记。建议插件在确认后按包名和版本防重，在所有退出路径清除标记。CLI 对同路径并发的保护可单独评估。

## S035 · 用户取消后仍启动安装进程

1. 在尚未安装、没有缓存的 `wlink 0.1.2-ruyi.20260501` 上确认安装。测试观察器延迟交还真实 `ruyi --version` 的成功结果。
2. 在通知上点击 [Cancel](reach/S035-pending.png)。记录点击时间后，再交还版本响应。使用 [strace](https://man7.org/linux/man-pages/man1/strace.1.html) 只追踪目标路径的执行调用。
3. 重新查询真实包状态，再从同一可见入口重试。独立统计重试前、重试后的进程。

[第一次](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898722641)只观测到配置的启动器被执行，未看到官方二进制进入安装。为排除解释器启动延迟，[直接执行对照](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899319989)在仍等待版本响应时，将隔离目录中的启动器原子替换为已核验 SHA-256 的官方二进制硬链接，配置路径不变。点击取消约 498 毫秒后，PID 2743 的 `execve(..., "--porcelain", "install", "board-util/wlink(==0.1.2-ruyi.20260501)")` 成功返回。这在重试之前，独立重试的 PID 是 2753。

通知显示[安装失败](reach/S035-cancelled.png)，与 [#312](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/312) 相符。首次进度关闭，CLI 显示该版本未安装、未缓存。安装命令启动并不证明下载完成，也无法排除瞬时文件操作。

[安装处理逻辑](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/install.command.ts#L48-L62)先等待[获取真实 CLI 版本](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/common/helpers.ts#L100-L107)，[命令执行层](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/ruyi/index.ts#L204-L235)先启动子进程再注册取消回调。建议在等待返回后及启动子进程前检查取消状态，取消单独处理。0.1.8 该入口未提供取消按钮，故没有同条件旧版对照。

## S061 · 迟到的普通检查重新显示过期建议

原受控用例向两次检查提供不同的模拟远端版本，暴露过期写入。真实 UI 复验保持 GitHub 服务不变，只改变隔离 HOME 中可被扫描到的真实安装。使用 0.54.0 为当前版本，0.55.0 为本次真实稳定版目标。若实际稳定版发生变化，测试必须重新核定前提。

|时点|管理入口可见内容|升级到 0.55.0|
|---|---|---|
|初始普通检查|仅 0.54.0|有|
|先打开 A，在最后一次旧安装扫描等待时加入已校验的 0.55.0，再打开 B|[B 先返回，两份安装均可见](reach/S061-new.png)|无|
|关闭 B，释放 A 的真实版本响应|[A 后返回，只见旧版](reach/S061-late.png)|再次出现|
|关闭 A，再从状态栏重新扫描|[两份安装均可见](reach/S061-recheck.png)|无|

[复验一](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899319989)与[复验二](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899481350)均使用全新目录。每轮插件日志有 8 次成功获取发布列表，发现的安装数依次为 `1, 1, 1, 2, 2, 1, 2, 2`。同一轮的可见标题、选择器截图和进程时间一致。旧菜单可能有自己的列表快照，判定依据还包括单独读取的升级建议标题及下一次独立扫描。

[管理命令](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/setup/manage.command.ts#L79-L104)每次执行都会扫描和检查。[检查逻辑](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/setup/setup.command.ts#L96-L149)依据 `updateGeneration` 过滤过期写入，[成功更新时才推进代次](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/setup/setup.command.ts#L34-L52)。两个普通检查可以共享代次，迟到者仍会写入。建议为每次普通检查分配序号，旧检查完成时不要覆盖较新的建议或弹出过期结果。

[已关闭的 #115](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/115)关注启动时多版本共存。这次在两份安装都已稳定存在时，重新检查能正确清除建议。受控测试中插件自身完成更新后再释放旧响应的分支通过了，未用真实 UI 复验该分支。

## 复核方式与限制

真实执行环境为 GitHub Actions 的 Ubuntu 24.04 x86_64、Xvfb、VS Code 1.149.0 英文版和 ExTester 8.32.0。插件及 Ruyi 均为官方发行文件，逐次保存版本、来源和 SHA-256。测试在独立目录启动，未修改插件。控制时序只延迟进程或真实响应，未伪造版本、下载、安装或 GitHub 返回值。

本地 Codex CLI 读取已核验的受控失败、相关源码及冻结的操作和断言，输出三条受限 TypeScript 序列、假设、反例和截图位置。生成内容只能调用受信动作，不能运行任意代码。框架提供定位器、时序工具和独立判定器。本次完善这些工具并人工核对截图，未让模型直接决定通过或失败。

- Windows 本地 `node dist/reach/replay.js` 只执行三个编号的四种受控变体。S035、S038、S061 普通检查失败，S061 更新后旧响应通过。更早的受控来源见 [S035](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888164589)、[S038](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51895817758)、[S061](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51891793051)。这些记录单独统计。
- [首轮](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898433144)的脚本没有识别真实版本后缀，且将第二份 Ruyi 暂存为错误的文件名，产生两条阻塞和一条未执行。[第二轮](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898722641)中，S061 将版本与说明拼接读取，产生另一条阻塞。修复为核对真实索引和可见标题。三类框架错误对应四条原始记录，仅做原因标注。
- 另两条阻塞分别为旧版缺少 `wlink` 入口和自然并发两个进程都退出失败。完整统计共 9 个定向批次、15 条记录，2 通过、7 断言失败、5 阻塞、1 未执行。重复运行和对照不重复计算缺陷数量。设备、操作时机及网络会影响结果，本次不估算自然发生频率。
- 本地 TypeScript 构建、工作流静态检查与 `node --test dist/reach/checks.js` 的 14 项定向检查通过。证据复核读取已有产物，发现未通过记录时保留非零退出码。

### 复核已有证据

在测试仓库根目录构建后执行。以下命令只读取指定批次，不会启动 Actions。默认使用 GitHub CLI 确认首次运行的元数据并下载缺失附件。本地已有完整缓存时可加 `--offline`。原始附件按工作流保留 21 天，仓库长期保留脱敏摘要和已核对的截图。

```sh
npm run build
npm run p3:verify -- 51898433144:three,51898722641:three,51898786894:S038,51899319989:three,51899344698:S038,51899370512:S038,51899481350:S061,51899850750:S038,51900276595:S038
```

结果写入 `reports/p3-reach/verified.json` 和 `verified.md`。退出码 0 表示所选记录全部通过，1 表示有失败或未判定记录，2 表示证据读取或校验异常。核验包括批次、提交、受限程序、插件和 CLI 摘要，独立比对进程、状态与界面证据。不会直接执行附件代码。

### 单独复跑

仅在工作流 `p3-replay.yml` 的 `scope=verify` 下指定 `refs=S035`、`S038` 或 `S061`。`refs=S035,S038,S061` 仅运行这三个编号。`spec` 只用于 S038，留空复验测试版 `wlink`，填 `0.1.8` 或 `0.1.9-beta.1` 对比 `qemu-user`，填 `live-0.1.8` 或 `live` 对比不暂停进程的 `qemu-system`。测试会实际下载并安装软件包，须在隔离的 runner 上运行。

[冻结动作与断言](../../src/reach/contract.ts) · [真实 UI](../../src/reach/ui.ts) · [进程观察器](../../src/reach/observe.py) · [独立判定](../../src/reach/judge.ts) · [报告复核](../../src/reach/report.ts)
