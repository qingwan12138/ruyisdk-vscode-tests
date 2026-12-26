# S011 在开发板文档中的普通操作路径

**后续已补测[具体教程页](article/README.md)。** 两次真实复制、粘贴正确，Esc 关闭失败。以下保留最初的定位记录。 旧证据集中在开发板首页。同一面板重复打开、关闭后重开、切换文章都能用于检查选区是否残留，但这些动作本身没有提供另一个独立文档窗口的证据。本文复核本地历史产物和固定源码，未访问线上站点、触发助手或重跑测试。受控输入与原始判定见[六项证据审计](controlled-review.md#s011--开发板选区与助手)。

## 两种入口汇合在同一面板

- 用户从[首页按钮](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/home/home-webview.provider.ts#L37-L41)或命令面板的 [Show Board Docs](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/package.nls.json#L24) 进入，最终使用[同一命令](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs.command.ts#L6-L9)。
- 在同一扩展宿主内，已打开时会把[原面板带到前台](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs-webview.provider.ts#L8-L29)。关闭时引用才被清空。联网模板提供[一个官方文档区和复制菜单](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs-webview.provider.ts#L83-L88)。旧截图中还可见站外链接图标和课程入口。没有保存这些链接的跳转目标或打开后的窗口关系，无法确认它们能产生第二个文档入口。
- [助手实现](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs-copilot.provider.ts#L5-L35)先读取文档。读取失败或内容为空时返回，有正文才请求打开聊天界面，并传入 `isPartialQuery: true`。[受控记录点](../../../src/frontier/content.ts#L95-L105)位于这段实现之前。它只能证明收到了入口调用，不能证明读取成功、聊天面板打开、实际提交查询或计费。

## 旧记录实际点到了哪里

审阅 `reports/p3-actions/<数字运行号>/` 下 26 份 `SDK-311.json.result` 和 `P3-BOARD.json.result`。只统计真实后端、正文有稳定样本、用户手势可信且落在选区内、右击前后选区与事件内容一致的 14 份。其余 12 份缺少这组完整记录，含早期导航标题及阻塞样本。未把其他目录的副本重复计入。

|运行|合格的手势记录|Ruyi CLI|
|---|---:|---|
|[51888176051](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888176051)|3|0.56.0-beta.20261217|
|[51888179898](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888179898)|4|0.55.0 和 0.56.0-beta.20261217 各 2 次|
|[51888206501](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888206501)|3|0.55.0|
|[51888510757](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888510757)|2|两个版本各 1 次|
|[51893699385](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51893699385)|1|0.55.0|
|[51893714445](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51893714445)|1|0.56.0-beta.20261217|

这 14 份使用同一 0.1.9-beta.1 VSIX。12 份 Linux 和 2 份 macOS 记录分别对应两种首页布局，选区均为 `RISC-V`。两层菜单采样都未见 Copy，实际粘贴未执行，归入已有 [#311](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/311)。可复查 51888179898 的 `p1-ui-1C9UtH/selection-menu.png` 与 51893699385 的 `p1-ui-xtkkUW/board-menu.png`。两张截图均选中首页主标题，下面是开发板卡片。标题与具体教程段落的交互仍需分别验证。[原手势逻辑](../../../src/explore/board.ts#L20-L54)允许匹配主标题，旧样本不足以说明所有文章均无菜单。

## 有区分力的补测

1. 从官方首页进入最近更新的站内文章。要求有可见文章标题与具体段落，排除首页主标题、卡片、导航、搜索框和可点击控件。记录文章路径、加载状态及选区截图。页面不可用、跳出官方站点或选区手势不可靠时，记录具体阻塞原因。
2. 原生拖选 A 并在选区内右击，观察文档、Webview 和工作台。确认页面稳定、选区保留、菜单有足够出现时间后仍缺 Copy，保留菜单失败，后续取消、复制及粘贴均未执行。若有 Copy，按 Esc 取消，确认菜单消失且剪贴板保留预置值。
3. 在同一文章另选与 A 不同的 B，通过可见 Copy 复制，在独立空白编辑器中粘贴。选区 B、系统剪贴板和粘贴结果逐字符相等才通过。记录菜单在哪一层出现。通用工作台菜单可证明用户操作效果，不能单凭它证明插件自己的菜单已工作。
4. 不点击助手入口，不构造消息。即使普通复制路径通过，也只说明这一页的用户操作有效。原 [S011](../../p3-2/0.1.9-beta.1/scenarios.md#s011) 受控结果单列。选区未含多行、缩进或中英文混合时，保留 [S009](../../p3-2/0.1.9-beta.1/scenarios.md#s009) 对应缺口。
