# 从上游 Issue 复验软件包安装

[项目首页](../../README.md) · [P3 验收报告](../p3-final.md) · [相邻场景和旧版对照](probes.md) · [生成的测试与原文引用](reach/issue-programs.json) · [复核记录及文件摘要](reach/issues/verified.json)

2026-12-26，测试仓库的 [`be2d7ab`](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/be2d7abe7624292ad881d31dc64d8878864dfc81) 在 Ubuntu 24.04 x86_64 和 Xvfb 中运行了 **两条单项真实 UI 测试，均复现了对应的已知问题**。两条业务断言均为 `failed`。使用原问题指定的 VS Code 1.134.0、官方插件 0.1.9-beta.1 和 Ruyi 0.56.0-beta.20261217。每条只启动一次安装。未做旧版同条件对比，无法单凭这两次运行判断最早受影响版本。

| 原始问题 | 真实操作与观察 | 结束状态 | Actions |
|---|---|---|---|
| [#312 取消被报告为失败](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/312) | 确认安装 QEMU，下载中点 Cancel，收到安装失败的通知，打开详情看到 `Command cancelled` | 进度消失，CLI 和版本行均未安装 | [51939670702](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51939670702) |
| [#313 侧栏缺少安装中状态](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/313) | 下载 Milk-V 工具链时右下角显示进度，左侧同一版本行仍提供可用的安装按钮，未见安装中标志 | 通知报告成功，CLI 和版本行均已安装 | [51939536864](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51939536864) |

## 如何查看或复核

在仓库根目录使用项目指定的 Node.js 版本，先按[安装方法](../../README.md)完成依赖安装和构建。

```sh
npm run p3:issue -- --sample
npm run p3:issue -- --recheck --offline
```

第一条生成 `reports/p3-reach/issues/sample.html`，可离线放大查看十张原始截图，成功仅表示样本读取和图片校验完成。第二条需要本地已有两批原始附件。若本地没有，使用已登录的 GitHub CLI 执行 `npm run p3:issue -- --recheck` 下载，保留期结束后缺少附件会明确报错。复核会重新读取安装命令、传输日志、界面时间线和安装前后索引，并与归档摘要逐项核对。**本轮复核的预期进程退出码为 1**，因为两条产品断言都失败。退出码 2 表示取证或调度异常。看板或报告能打开不代表测试通过。

### 验证记录

- 框架通过 TypeScript 构建、工作流静态检查及 78 项定向自检。真实 UI 运行对应 `be2d7ab`，随后的改动集中在本机回执查询、归档和复核。
- 原始证据复核覆盖每条 15 个文件摘要。隔离副本中，向第一条安装日志追加空行或改变第二条一张截图的一个字节，验证器均以退出码 2 拒绝采信。原件复核保留两条断言失败。
- 本机 Edge 离线检查 1320、390、320 像素三种宽度，十张截图均能解码，前后翻页、原始尺寸、关闭和展开文件摘要可用。没有向外部站点发出请求。
- 另对 S035、S038、S061 的 11 个历史批次做离线复核。共 17 条执行记录，3 条通过、8 条断言失败、5 条阻塞、1 条未执行，47 张不同截图均可读取。这里没有启动新的跨版本回归。

## #312 · 用户主动取消

目标为 `emulator/qemu-system-riscv-upstream@11.0.0-ruyi.20260421`。同一请求的下载字节从 966,656 增到 1,916,928，点击取消前复采为 2,883,584 / 95,720,659。框架核实点击对象可见、没有被遮挡，并由 WebDriver 原生点击。真实 CLI 直连插件的取消信号，旁路仅复制标准错误。进度已停止，取消提示却被归为错误。

[下载中](reach/issues/I312-2-observeTransfer.png) · [取消后通知](reach/issues/I312-3-readNotice.png) · [详情](reach/issues/I312-4-readDetails.png) · [最后状态](reach/issues/I312-5-checkState.png)

插件源码中，[取消分支](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/ruyi/index.ts#L220-L236) 生成 `Command cancelled`，[安装命令](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/install.command.ts#L53-L81) 将非成功结果交给失败通知。这里验证的是取消反馈。S035 另测版本探测未完成时取消能否阻止后续安装。

## #313 · 侧栏的安装中状态

目标为 `toolchain/gnu-milkv-milkv-duo-bin@0.20240731.0+git.67688c7335e7`。下载字节从 3,112,960 增到 6,209,536，检查版本行时为 9,306,112 / 309,989,522。右下角通知和左侧版本行同时可见。观察到按钮处于可用状态，没有再次点击。原始日志确认同一请求下载完成，随后 CLI 成功退出。

[下载中](reach/issues/I313-2-observeTransfer.png) · [侧栏与通知同屏](reach/issues/I313-3-inspectRow.png) · [安装完成](reach/issues/I313-4-waitForFinish.png) · [最后状态](reach/issues/I313-5-checkState.png)

[版本树](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/package-tree.provider.ts#L214-L251) 会读取安装中标记，而[安装命令](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/packages/install.command.ts#L44-L62) 在这条路径上只看到清除标记的调用。S038 独立验证重复确认安装，不能用它代替此处的显示检查。

## 输入一条新 Issue

```sh
npm run p3:issue -- --issue 312,313 --offline
npm run p3:issue -- --issue https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/313
npm run p3:issue -- --issue 312,313 --provider codex-cli
```

- 默认只预览。接受编号、带引号的 `"#312"` 或上游完整链接，逗号分隔，最多十条。在线模式读取指定问题及评论，核对来源、状态和已有用例。离线预览只读本地快照。
- 显式使用 `--provider codex-cli` 时，本机 CLI 使用经筛选的公开文本。已审核的两条原例还会读取固定版本的安装命令源码，需先[准备上游 Git 缓存](README.md)。模型设计假设、反例、受限 TypeScript 操作和截图时机，受信代码固定业务步骤和判定条件。只向工作流传递受限参数，不执行 Issue 正文或模型生成的任意脚本。未审核或内容变化的来源仅能进入待审计划。
- 只有明确指定 `--execute`，并且整组输入都符合已审核的原始条件，才允许从已经推送的受信开发分支调度。每条独立派发，不运行全量。用 `--resume <会话编号>` 只读找回任务，追加 `--offline` 只使用本地回执和附件。确认需要新采样后才用 `--new --execute`。同一提交下重复选择同一条已审核测试会复用相同请求标识。
- 本次组合请求中 #312 最初未收到回执，反查对应提交未找到匹配运行，单独采样后只读恢复。#313 独立保留。最后按相同提交、程序摘要和原始证据汇总两个实际作业。未发布上游反馈，也未将两个已知问题重复计算为新增设计覆盖。
