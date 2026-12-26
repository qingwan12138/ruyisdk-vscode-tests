# S039 · 五分钟后完成或取消下载

[原定场景](../../../p3-2/0.1.9-beta.1/scenarios.md#s039) · [双分支运行 51959987231](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51959987231) · [固定测试提交](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/b09853f865c48c9039e0542f5af7db545a526ff8) · [终态断言](../../../../src/frontier/duration-judge.ts)

两个独立的 Ubuntu 24.04 x86_64 作业都跨过了五分钟。**自然完成通过，主动取消的提示断言失败。** 取消确实生效，界面却报安装失败。该观察与 [#312](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/312) 的用户可见症状相符，建议追加到现有问题的验证记录。

## 运行条件

- Xvfb 与真实 VS Code 1.149.0，官方插件 VSIX 0.1.9-beta.1，Ruyi 0.55.0。目标为 `wlink 0.1.2-ruyi.20260501`。
- 预取官方包并核对 SHA-256。仅在临时索引副本中将目标下载地址改为隔离回环服务，传输原始字节，控制发送速度。外部服务可用性不在验证范围内。
- 通过真实侧栏启动安装，实际经过插件、CLI 与文件系统。按真实时间采样通知、取消按钮、服务端已发送量及客户端临时文件增长。两个作业使用各自独立状态。

|分支|传输与操作|独立核验|原始判定|
|---|---|---|---|
|完成|约 345 秒后看到成功提示|CLI 返回 0。归档 883,939 字节，摘要一致。可执行文件、安装清单及刷新后的版本行一致|通过|
|取消|约 313 秒后点击仍可用的 Cancel。客户端已收到 770,048 字节|进程停止，无完整包、无可执行文件、未安装。通知显示 `Failed to install package "wlink".`|失败|

[完成提示](finish-terminal.png) · [超过五分钟](cancel-t301.png) · [点击前](cancel-cancel-ready.png) · [取消后通知](cancel-terminal.png)

下载 Actions 的 `p3-front-S039-finish` 与 `p3-front-S039-cancel`。每项的 `report.json` 内可查 `actual.edge`、`client`、`mirror`、`terminal`、`installCalls` 与 `outcome`。原来 15 秒及 206 秒左右的传输，只能用于观察短下载。

## 与其他取消问题的区别

[#312 的原条件](../../original.md)使用 VS Code 1.134.0、Ruyi 0.56.0-beta.20261217 与 QEMU，见 [51939670702](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51939670702)。本次长下载使用另一种包和 CLI 版本，未打开详情，不能推断内部错误完全相同。[S035](../../reach/verified.md) 验证版本探测尚未返回时的取消，必须另行判定。
