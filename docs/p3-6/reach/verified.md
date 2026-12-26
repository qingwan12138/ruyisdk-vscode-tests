# S035、S038、S061 真实界面复验

按运行次数统计，包含未判定记录和旧版对照。初次失败独立保留。

共 15 条，2 通过，7 断言失败，5 阻塞，1 未执行，其他 0。

- **S035** 取消后仍启动官方安装进程，已在延迟版本响应的真实插件路径复现。
- **S038** 同包同版本的旧版对照只启动一次，测试版允许重复安装，确认插件回归。
- **S061** 普通检查乱序时已满足的升级建议重新出现。仅验证本机安装集合变化。

|用例|Actions|插件|原始状态|复核|
|---|---|---|---|---|
|S035|[51898433144](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898433144)|0.1.9-beta.1|blocked|脚本错误|
|S038|[51898433144](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898433144)|0.1.9-beta.1|blocked|脚本错误|
|S061|[51898433144](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898433144)|0.1.9-beta.1|not-run|脚本错误|
|S035|[51898722641](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898722641)|0.1.9-beta.1|failed|取消后调用 1 次，重试前官方二进制启动 0 次，重试成功|
|S038|[51898722641](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898722641)|0.1.9-beta.1|failed|暂停首次进程，启动 2 个进程，退出码按发起顺序为 1、0，发生同目录写入冲突|
|S061|[51898722641](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898722641)|0.1.9-beta.1|blocked|脚本错误|
|S038|[51898786894](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51898786894)|0.1.8|blocked|旧版缺少对照入口|
|S035|[51899319989](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899319989)|0.1.9-beta.1|failed|取消后调用 1 次，重试前官方二进制启动 1 次，重试成功|
|S038|[51899319989](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899319989)|0.1.9-beta.1|failed|暂停首次进程，启动 2 个进程，退出码按发起顺序为 0、1，发生同目录写入冲突|
|S061|[51899319989](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899319989)|0.1.9-beta.1|failed|升级建议依次为 有 → 无 → 有 → 无|
|S038|[51899344698](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899344698)|0.1.9-beta.1|failed|暂停首次进程，启动 2 个进程，退出码按发起顺序为 1、0，发生同目录写入冲突|
|S038|[51899370512](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899370512)|0.1.8|passed|暂停首次进程，启动 1 个进程，退出码按发起顺序为 0|
|S061|[51899481350](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899481350)|0.1.9-beta.1|failed|升级建议依次为 有 → 无 → 有 → 无|
|S038|[51899850750](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51899850750)|0.1.9-beta.1|blocked|自然并发双进程均失败，终态未判定。同一缓存文件校验失败后删除，随后报缺失|
|S038|[51900276595](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51900276595)|0.1.8|passed|自然运行，启动 1 个进程，退出码按发起顺序为 0|
