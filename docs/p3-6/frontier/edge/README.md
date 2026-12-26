# S017 · 窄窗口边缘的复制菜单

[原始目标](../../../p3-2/0.1.9-beta.1/scenarios.md#s017) · [最终定向运行 51963969197](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51963969197) · [测试代码](https://github.com/qingwan12138/ruyisdk-vscode-tests/tree/f6f4e340f9e4367765be569e3632a8060ade48f7/src/frontier)

**部分判定，保留失败。** Ubuntu 24.04 x86_64，VS Code 1.149.0 高对比度主题，真实插件 0.1.9-beta.1、Ruyi 0.55.0。三页都通过真实鼠标拖选、右键打开了菜单。菜单边界、按钮命中和实际操作分别核对。

|页面|布局与命中|交互|
|---|---|---|
|[首页](S017-edge-home-escape-menu.png) 730 × 312|Webview 的视口宽 528，内容可见宽 510，Copy 右边界约 523.18，右侧命中失败|未继续进行退出、滚动、失焦和复制，不能推断按钮中心也不可用|
|[新闻](S017-edge-news-escape-menu.png) 730 × 480|内容可见宽 510，Copy 右边界约 522.81，右侧命中失败|同样停止，保留未执行项|
|[开发板教程](S017-edge-board-escape-menu.png) 730 × 480|外框右边界约 528.34，超出约 0.34 CSS 像素。按钮右缘约 523.14，命中成功|[Esc 后](S017-edge-board-escape-stop.png)和[菜单外点击后](S017-edge-board-outside-stop.png)仍可见。更换选区后复制成功。外框断言继续失败|

该组屏幕像素比约 0.8333。外框越界不等同于按钮不可见，证据也不足以对所有主题或缩放作结论。普通窗口的[教程页复验](../article/README.md)同样记录到 Esc 事件和残留菜单。本轮只归档，不重复提交 [#311](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/311)。

## 保留的调试记录

- [首轮 51961784789](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51961784789)未能建立稳定的精确选区，记录为阻塞。
- [第二轮 51962891077](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51962891077)首页及新闻页受[索引更新成功通知](S017-edge-home-escape-workbench-overlay.png)遮挡。教程页已出现菜单外框越界。
- 第三轮只通过可见控件关闭已识别的无关成功通知，其他遮挡仍停止。下载 `p3-front-S017-edge` 后可核对 `report.json` 的 `actual.pages[].steps`、对应截图与 `p3-frontier/session.mp4`。按钮检查失败时保留未执行操作，外框失败也不会因独立复制成功而消失。
