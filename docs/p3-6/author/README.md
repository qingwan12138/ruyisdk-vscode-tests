# S042 自主编写、真实执行与定位器修复

[最终验收](../../p3-final.md) · [六次判定与摘要](report.json) · [文件校验值](SHA256SUMS)

**当前索引上的首轮与复验均失败。** 生成的搜索断言全部通过，独立校验却发现 CLI 有 `editor/ruyisdk-ide`，插件的分类树没有 `editor`。定位器故障只在已通过的旧索引对照上注入。修复后通过的是演练，当前索引上的缺陷仍保留。

## 固定输入和判定

- 上游从 `0.1.8` 更新到 `0.1.9-beta.1`。[调度基线](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/a0a6199f01c954350bccf444908ff10146e1255d)使用 Ubuntu 24.04、Xvfb、VS Code 1.149.0、ExTester、官方 VSIX 和 Ruyi 0.55.0。VSIX、CLI 和每次运行的摘要见 [report.json](report.json)。
- [实际模型输出](original.json)生成[新增测试文件的原始补丁](candidate.patch)。本机 Codex CLI 编写 TypeScript，受信代码核对 API、控制流、字面量、断言和变更范围。候选补丁只增加 `src/generated/s042.ts`。受信控制器另行管理 Git 和 Actions。
- 输入带空格的 `QeMu`，检查大小写与去除首尾空格后的提示，用同一份真实索引动态计算匹配项，展开分类对比包名。输入全局无匹配词，检查空结果提示。清空搜索后恢复原列表。测试期间“没有结果”的错误闪现也会记录。
- 独立判定器对照[真实 CLI 索引](index-live.json)和[UI 观察](ui-live.json)，包括搜索前、展开后、清除后的分类与消息。按插件业务范围排除单独的源码包。不允许依据侧栏已显示的分类反向裁剪 CLI 预期。
- 13 条候选断言的 SHA-256 固定为 `a6186008329aa79423473e9c6a340d6e36992c7371586f05677301235d9a14af`。候选测试逻辑摘要为 `6fea5d7b1a00d8d16ffd20cddd316f42e872fb4d798b94bf4536c4cc94429081`。每轮保留校验值，任一业务约束失败就保留失败。

## 六次实际运行

|目的|Actions|索引提交|候选断言满足|独立结果|
|---|---|---|---:|---|
|真实首轮|[51882538512](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51882538512)|4e5bfe5|13/13|缺少 editor|
|全新环境复验|[51882718103](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51882718103)|4e5bfe5|13/13|同样缺失|
|引入 editor 当次|[51882911740](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51882911740)|290dcdb|13/13|同样缺失|
|引入前的父提交|[51883066790](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51883066790)|9ed3ff5|13/13|通过|
|**隔离的脚本故障演练**|[51883251714](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51883251714)|9ed3ff5|1/13|定位失败，其余未完成|
|**演练修复后复测**|[51883431070](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51883431070)|9ed3ff5|13/13|通过|

首轮和三次业务对照使用[同一测试提交](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/7dae350003d3cebe550dfe7f9e85a280c3d27719)。在这一插件版本下，新分类进入索引触发了缺口。缺少 `editor` 与历史 [#272](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/272) 涉及的分类不同。[查重记录](issue-review.json)保留人工复核，未发布 Issue。

[首轮分类截图](live-categories.png) · [搜索截图](live-search.png)

## 演练限定范围

1. [故障补丁](fault.patch)仅将两处输入框选择器换成不匹配的 `input[role=searchbox]`。[演练提交](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/909e16d065d56a419b4c31c727c29bd3995b7b1a)的[故障记录](ui-fault.json)与[首轮截图](fault.png)表明输入框可见，类型为 text，未匹配预设角色。调度器据此受理脚本错误。
2. 本机 Codex CLI 根据脱敏证据给出[修复响应](repair.json)。[实际修复差异](repair.patch)只将两处选择器改为 `input[type=text]`。输入、业务断言、真实后端和索引保持不变。
3. [复测提交](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/1f72e27a693bef7091a24366faa69a68671e7480)通过了本轮全部检查，见[观察记录](ui-retest.json)和[复测截图](retest.png)。修复使用 1/3 轮。真实首轮失败没有触发脚本修复。

原始生成消耗 11,991 个输入 token 和 537 个输出 token，修复消耗 9,977 个输入 token 和 528 个输出 token。这里仅列该任务的两次调用，本地 CLI 未提供单次实际金额。未接入视觉模型或另购 API。
