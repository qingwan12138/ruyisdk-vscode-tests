# P3 六项受控场景证据审计

[首轮受控组](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51947571104)在 Linux x64、Node 24.22.1 下记录了 **4 项通过、2 项失败**。保留 S011 和 S024 的失败。两项观测都有原始记录和源码依据，但现有证据不足以认定普通用户遇到了两个新缺陷。S018 的宿主补证仍归同一项。后续 [S053 真实宿主验证](update/README.md)已完成，服务和实际更新命令仍是受控输入。

## 取证范围

|批次与测试提交|下载后的相对路径|观察层次|
|---|---|---|
|[51947571104](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51947571104) · [015bd55](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/015bd5569a7eb186d3ca8f212b3d4807e0d46c9c)|`p3-front-controls/p3-frontier/front.json`|固定上游模块，受控事件、宿主或进程条件|
|[51948419157](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51948419157) · [bc2ecba](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/bc2ecba59255b842dfa7c9b883f3eebe6c057194)|`p3-lab-S018/content-host/results.json`|真实宿主转呈，首轮中文启动阻塞|
|[51949103759](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51949103759) · [ea64f09](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/ea64f091d863f54c518ab91cd181949b8c00f91b)|`p3-lab-S018/content-host/results.json`|真实宿主转呈，保留语言注册及重启记录|

本地根目录为 `reports/p3-actions/<批次号>/`。核对了 `front.json` 中去重后的 12 份源码及翻译文件摘要，均与 [0.1.9-beta.1 固定提交](https://github.com/ruyisdk/ruyisdk-vscode-extension/commit/b4c2e41986f11ec2824f10dd62154e07a3a31f66) 的 Git 对象一致。下文依据[原始场景清单](../../p3-2/0.1.9-beta.1/scenarios.md)区分计划与实测。本次只审阅已有材料。

## 两项失败

### [S011](../../p3-2/0.1.9-beta.1/scenarios.md#s011) · 开发板选区与助手

普通入口为[开发板文档命令](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs.command.ts#L6-L9)，由[同一面板展示开发板页面](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs-webview.provider.ts#L10-L23)。首轮 `samples[0]` 记录的前后两次菜单都处于显示状态。复制替身最后收到 `different`，助手替身收到一次 `fixture:other`。两条失败分别有写入内容和调用记录支持，不能用菜单仍显示来判定选区未变。

[菜单处理](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs-webview.provider.ts#L84-L124)与[宿主分流](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs-webview.provider.ts#L30-L44)可以解释受控结果。这里的第二个窗口来自测试输入。现有证据没有显示用户通过正常界面能在该面板中产生这一来源，也没有发生真实助手调用或系统剪贴板写入。保留受控隔离断言，来源范围待确认。**没有证据支持将其报告为已复现的跨窗口产品缺陷。**

用户级补测限于普通操作。在可正常加载的官方文档中选择文本，切换或重新打开文档，再次选择并核对复制结果，确认复制不会同时打开助手。[已有 SDK-311 记录](../../beta1-issues.md)显示右键缺少 Copy 时，后续粘贴仍未验证。该路径可检验用户可见的旧选区残留，不能替代 S011 的来源隔离验证。

### [S024](../../p3-2/0.1.9-beta.1/scenarios.md#s024) · Shell 探测与回退

受控 VS Code 接口配合进程试验，四组均未激活虚拟环境。`started` 记录启动尝试，`progress` 均为 `[1, 0]`，只表明受控进度回调已收尾。

|样本|探测结果|尝试与结果|
|---|---|---|
|`nonzero`|Bash 返回 42|仍选 Bash，步骤退出 42，未产出文件。首轮唯一列入 `faults` 的差异是期望选择 sh|
|`denied`|Bash 启动报 `EACCES`|改用 sh，成功产出文件|
|`missing`|Bash 启动报 `EACCES`|尝试启动 sh，日志为 `spawn sh ENOENT`，未产出文件|
|`restored`|Bash 返回 0|选择 Bash，成功产出文件|

[构建服务](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/build/build.service.ts#L358-L385)在启动探测返回 `error` 时改选 sh。进程能启动但返回非零状态时，实际选择与源码一致。场景把返回 42 视为不可用，发行约定对这类异常状态的回退策略仍待确认。该失败有实测依据，缺少普通安装条件下的同样探测结果。恢复样本使用独立工作目录，不能据此宣称原会话原地恢复。

`missing` 另有一个值得核实的差异。底层日志指向无法启动 sh，[用户提示取用构建步骤名](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/build/build.service.ts#L303-L316)，本次提示检查 `printf`。此项未列为第三项失败。可在隔离的真实 VSIX 宿主内通过正常 Build 入口复验无虚拟环境的 Shell 步骤，逐项对照可见通知、输出面板、产物和同会话恢复。仅当具备真实异常探测条件时再判断非零回退。不要把普通构建命令本身的非零退出当成探测失败。

同一批次的 `p3-front-S023-bash` 通过，`p3-front-S023-sh` 在加载虚拟环境激活脚本第 10 行时报 `Bad function name`。这是[已跟踪的 #307](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/307)路径，和本项无虚拟环境的探测异常应分开归因。

## 其余四项

- **[S010](../../p3-2/0.1.9-beta.1/scenarios.md#s010) 受控通过。** 9 份输入覆盖空白、空串、缺失和非文本选区，以及缺失或非有限坐标。每份都先出现合法菜单，随后隐藏，剪贴板写入和助手调用均为零。可在 SDK-311 正常复制路径可用后增加取消选区再右击的界面检查。异常坐标继续保留在受控层。
- **[S012](../../p3-2/0.1.9-beta.1/scenarios.md#s012) 受控通过。** 正常助手事件只转交一次，缺失地址、非文本地址和未知类型均未触发转交。复制样本仅写入 `document A`。可随正常开发板复测检查入口互不干扰。助手外部服务的响应未验证。
- **[S018](../../p3-2/0.1.9-beta.1/scenarios.md#s018) 受控通过，真实宿主补证通过。** [开发板](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/board-docs/board-docs-webview.provider.ts#L30-L44)、[首页](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/home/home-webview.provider.ts#L40-L50)、[新闻](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/news/news-webview.provider.ts#L213-L232)各测英中两种语言。替身第一次拒写，原值 `original` 保留，仅报一次带原因的本地化错误。再次选取后写入 `second`。首轮宿主仅英文 3 组通过，中文宿主实际为 `en`，3 组未执行。复测的 `zh-cn-start-1.json` 仍记录 `en` 和零次业务动作，注册语言包并重启后 `zh-cn-start-2.json` 记录 `zh-cn`，最终 **6/6**。两批共 18 张 PNG 的摘要、窗口标记、空白基线和通知文本记录均已核对，可查看 `en-home-error.png` 和 `zh-cn-news-error.png`。真实 VS Code 1.149.0 转呈受控错误，未在该试验中安装目标 VSIX 或触发系统权限拒绝。同批 S016 的真实新闻 UI 使用本地文章副本和受控双行文本，可支持正常复制，不能证明拒写恢复。
- **[S053](../../p3-2/0.1.9-beta.1/scenarios.md#s053) 受控通过，后续已补真实宿主。** 模拟当前版本 0.55.0，候选稳定版 0.56.0，另有 0.58.0-beta.1。关闭初次提示后，静默检查和进入[安装管理](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/setup/manage.command.ts#L80-L103)时累计通知仍为一次。[更新项分支](https://github.com/ruyisdk/ruyisdk-vscode-extension/blob/b4c2e41986f11ec2824f10dd62154e07a3a31f66/src/setup/manage.command.ts#L129-L141)进入 pip/pipx 选择，替身只记录一次 pipx 更新，原路径 `/path/a/ruyi` 保持不变。模拟结果仍显示 0.55.0，不能据此认定真实升级成功。建议使用原版 VSIX、受控发行数据和隔离配置，实际关闭通知，再从管理入口选择更新、检查方式列表并取消，核对没有重复提示且配置未改。实际版本升级需要另行核对安装前后的可执行文件和版本。

## 审计文件摘要

按上表顺序列出三份 JSON 的 SHA-256，便于校验留存副本。

|批次|SHA-256|
|---|---|
|51947571104|`f27d8989a04a4d4ba2a3dd704c64b068dbfd37c3c2fcc16a00091315647a0033`|
|51948419157|`c32c3dc5d11bd390d26c9df8f338cc04520e2fdb3763d89be62f69083e2a34c0`|
|51949103759|`1baa3bcdd15458fa69bc2d74a8f7bacd0197c160e8de62128e87caa4db4a6794`|
