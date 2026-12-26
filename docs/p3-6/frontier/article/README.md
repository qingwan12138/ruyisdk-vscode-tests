# 教程页右键菜单与 Esc

[复测 51961784789](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51961784789) · [控件与断言](../../../../src/frontier/article.ts) · [源码核对](../board-review.md) · [历史问题 #311](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/311)

Ubuntu 24.04、VS Code 1.149.0、真实插件 0.1.9-beta.1、Ruyi 0.55.0，使用独立临时目录。通过开发板文档入口，在站内打开 [Jupiter2 教程正文](https://boards.ruyisdk.org/boards/Jupiter2/tiny-AES-c/)。

1. 鼠标选中第一段文字后右键，出现可点击的 Copy。[打开菜单](S011-article-first-menu.png)
2. 保持焦点并按 Esc。内嵌文档记录到可信键盘事件，菜单仍然可见且可点击。预置的剪贴板没有改变。[Esc 后截图](S011-article-cancel.png)
3. 复制后在第一个空白编辑器粘贴并重新读取，结果为“可直接在开发板上进行编译”。[第一次粘贴](S011-article-first-paste.png)
4. 回到同一文档，在不同段落单击并核实旧选区已清空，重新选取 `ruyi`。通过[可见 Copy 菜单](S011-article-second-menu.png)操作，在独立空白编辑器得到完全相同的[粘贴结果](S011-article-paste.png)。

**失败限于菜单退出。** 两次复制都成功。该页面、选择位置与 #311 报告的现象不同，不据此关闭或重复提交 #311。若要定位到插件、内嵌页面或宿主的具体键盘处理路径，仍需独立对照。未操作助手，也未证实任意第二个窗口可以触发受控 S011 的跨来源行为。

[首次 51957809641](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51957809641)发现菜单没有关闭。[第二次 51960063102](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51960063102)记录到可信按键，第二次拖动仍是旧选区，该次整体阻塞。末轮修正手势和编辑器定位，保持菜单退出断言失败。
