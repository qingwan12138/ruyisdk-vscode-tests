# 从 Issue 到真实 VS Code 复验

此页的 `p3:probe --issue` 选择相邻场景，对照插件版本。要按原文核对取消后的提示或安装中的版本行，请用 [p3:issue 原问题复验](original.md)。

[三项首次调查](reach.md) · [本轮证据摘要和文件哈希](reach/probe.json) · [P3 验收](../p3-final.md)

## 2026-12-26 同提交对照

**S038 已确认插件回归。** 使用同一份测试程序，在两台干净的 Ubuntu 24.04 x86_64 runner 上打开真实 VS Code。安装尚未结束时，0.1.9-beta.1 的版本行仍可再次确认安装，两个 Ruyi 进程实际重叠。0.1.8 显示忙碌，找不到可再次点击的安装按钮，只启动一个进程。

|实测项目|[0.1.8 正式版](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51904595562)|[0.1.9-beta.1](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51904586077)|
|---|---|---|
|安装中仍可再次确认|否|是|
|实际 Ruyi 子进程与退出码|2936 成功退出，代码 0|2987 和 2995 均以代码 1 退出|
|刷新前后 CLI|已安装、已缓存|未安装、未缓存|
|刷新后的版本行|[已安装](reach/S038-live-stable-end.png)|[可重新安装](reach/S038-live-beta-end.png)|
|原始判定|通过|断言失败|

同一[测试提交 ccfb611](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/ccfb6115fa853a39917fcfd190e58f19fb1e887d)，使用 Xvfb、VS Code 1.149.0、ExTester 8.32.0、官方 VSIX 与真实 Ruyi 0.55.0。两边均从侧栏操作 `emulator/qemu-system-riscv-upstream@11.0.0-ruyi.20260421`，不暂停进程。预检得到的 10 条索引记录排序后哈希一致。对比限于实际取样的记录。

1. 选择该版本并确认安装。鼠标移回同一行，仅在按钮可见、可用时再次点击并确认。保留两次操作和版本行截图。
2. 测试版两次真实调用间隔约 4.89 秒。第二次启动后，首次子进程仍存活。两份日志分别记录了 95,720,659 字节传输完成。先发进程报告 SHA-256 不符并提示删除，后发进程报告同一缓存路径不存在。上一次[自然下载](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899850750)中，报错的先后角色互换。
3. 两个进程均退出后，框架继续获取 CLI 状态、刷新界面、截图并复查 CLI。[刷新截图](reach/S038-live-beta-end.png)中，失败通知与正在安装的通知仍同时出现。截图时间距最后退出约 9 秒，尚无法推断通知会一直保留。
4. 源码和前次对照见[首次调查](reach.md)。结论限于插件允许重复提交。现有证据不足以确定缓存的底层写入顺序，也不能证明镜像文件损坏。通知残留单独保留为观察项。

本轮命令为 `npm run p3:probe -- --issue 313 --execute`，会话 `064adc568d4b8d1f`，只启动两个 S038 作业。另对旧的 9 批 15 条原件做离线复核。合计 11 批 17 条执行记录，3 通过、8 断言失败、5 阻塞、1 未执行。原先缺少刷新证据的双失败保留阻塞。S035 和 S061 沿用已验证的原件，本轮没有为它们重新调度。计数含旧版对照和重复取样，不能换算成缺陷数或整体通过率。

### 本轮框架验收

Windows 上的 TypeScript 构建、工作流静态检查与 48 项定向自动检查通过。恢复会话和从空回执目录按标题找回批次时，两次都指向原有的两个 Actions 运行。复读的文件摘要与归档一致。任务中断、回执丢失、错配与重复请求另用本地测试验证。

离线 Edge 在 1350、390、320 像素宽度检查了三份看板，覆盖明暗主题、筛选、重置、截图缩放和键盘关闭。包含全部本地附件的综合看板有 47 张去重截图。下列两份仓库样例使用精选截图。

两组真实 UI 在 `ccfb611` 执行。之后对回执恢复、证据解析和看板的改动使用上述原件及本地检查验证，没有再次启动云端 UI。

## 先看证据

在安装依赖并构建后，可以断网浏览归档。选择需要的视图，直接打开命令打印的本地 HTML。

```sh
npm run build
npm run p3:checks
npm run p3:board -- --sample
npm run p3:board -- --archive
```

- `reports/p3-reach/sample.html` 展示这次两条对照与精选截图。`archive.html` 保留前 15 条记录的历史视图。未纳入精选的图片单独标明。
- `npm run p3:verify -- 51904586077:S038,51904595562:S038` 从 GitHub 获取已有证据。附件已下载时可在末尾追加 `--offline`。出现业务失败时仍会写出 JSON 和中文 Markdown。
- 单独运行 `npm run p3:board` 从本地复核结果生成 `reports/p3-reach/board.html`。可筛选场景、状态、对照及缺图，点击配对跳转，打开截图放大查看。原始附件受 Actions 保留期限制，仓库内只保留摘要、哈希与选定的截图。

## 按需运行

下列命令只预览计划。实际运行需要已登录的 GitHub CLI。先将受信的 `codex/` 开发分支推送至测试仓库，再在命令末尾追加 `--execute`。命令使用已审核的映射，不会发布、评论或修改 Issue。

```sh
npm run p3:probe -- --issue 312
npm run p3:probe -- --issue 313
npm run p3:probe -- --case S061 --confirm
```

|选择|调度范围|
|---|---|
|`--issue 312` 或 `--case S035`|一次测试版取消安装，区分启动器和真正执行的安装进程|
|`--issue 313` 或 `--case S038 --live --compare`|两组自然下载，正式版与测试版并行|
|`--case S038 --live`|仅测试版自然下载|
|`--case S038 --compare`|两组同包对照，暂停首进程，使用 qemu-user|
|`--case S038`|仅测试版，暂停首进程，使用 wlink|
|`--case S061 --confirm`|首次业务断言失败才独立再测一次。单次失败不足以确认。只验证本机安装集合变化下的普通检查，不映射到 #115|
|`--case S035,S038,S061`|一个批次，仅三条测试版用例|

### 中断和恢复

- 保存终端打印的会话编号。`npm run p3:probe -- --resume <会话编号>` 只读查询已有任务，复核文件，生成 `reports/p3-reach/sessions/<会话编号>/board.html`。尚有未发送步骤时，回到原提交并追加 `--execute`。
- 调度前核对分支、提交、请求和[运行标题](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#run-name)。即使更换工作目录，也先查找 GitHub 上的同一任务。发送前写入本地意图，若[调度请求](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)回执丢失，只读查找。缺少证据或找到多个匹配时停止。请勿在多台机器上同时发起相同的新请求。
- 如果其中一个版本的任务中断，已完成的另一个版本会在会话目录下的 `partial-<批次号>/` 单独保存，调度器返回异常。配对时先核对包及版本、预检记录、工具版本和程序哈希，优先匹配同一提交。历史跨提交对照保留明确标记。
- 需要额外独立采样时，在原选择命令后添加 `--execute --new`。第一轮记录继续保留。常规复查用 `--resume`。
- `p3:probe` 实际运行与 `p3:verify` 的退出码 0 表示所选记录全部通过，1 表示有断言失败或未判定，2 表示调度或证据校验异常。不要将“成功生成看板”视为业务通过。

[调度器](../../src/reach/probe.ts) · [双进程取证](../../src/reach/install.ts) · [独立复核](../../src/reach/report.ts) · [界面与进程证据](../../src/reach/evidence.ts) · [本地看板](../../src/reach/board.ts)
