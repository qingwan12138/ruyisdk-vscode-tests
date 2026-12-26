# macOS ARM64 定向补测

[返回 P3 验收](../p3-final.md) · [复核程序](../../src/accept/mac.ts) · [平台清单](../../src/platformPlan.ts)

## 首轮中断与定位

[首轮矩阵 51888510757](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888510757) 使用测试仓库提交 [dce4e103](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/dce4e103bee7d40ac630b659a88014d229e02ff2)。macOS 15 ARM64 的两个任务都在执行框架自身检查时中断，未进入插件业务用例。首轮保留 **52 项未执行**。原始任务见 [任务一](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888510757/job/160424408208) 和 [任务二](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51888510757/job/160424404647)。

[路径对照实验](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51893540171/job/160440345884) 发现，同一候选文件通过临时目录别名加载时，受限 Node 子进程报 `ERR_ACCESS_DENIED`。换成规范路径后可以加载。macOS 的 `/var` 可解析为 `/private/var`，框架给出的文件读取许可与模块加载器使用的路径不一致。

[修复 f39e123](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/f39e1237218dcaa9e5ff6952dbcefc7b5d3cfc28) 用 [realpathSync.native](https://nodejs.org/docs/latest-v24.x/api/fs.html#fsrealpathsyncnativepath-options) 规范化文件路径，校验文件类型和权限参数，再把同一路径同时传给加载器与 [Node 文件读取许可](https://nodejs.org/api/cli.html#--allow-fs-read)。补充检查确保候选文件可读、父目录和相邻文件不可读。没有放宽目录权限或更改插件断言。

## 独立复测

两个任务使用 [linux.yml](../../.github/workflows/linux.yml) 中的原生 macOS runner，选择 `distro=macos-15-arm64`、`profile=full`、`version=0.1.9-beta.1`，每项跑一次。每组计划 26 项，含 1 项扩展宿主、23 项真实界面和 2 项纯 CLI。纯 CLI 项不安装 VSIX。两组均使用真实 Ruyi，按版本核对 PyPI wheel 摘要。这里只补测首轮遗漏的内容，补测与首轮分开统计。

|Ruyi 版本|补测任务|计划|通过|断言失败|阻塞或未执行|
|---|---|---:|---:|---:|---:|
|0.55.0|[51893699385](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51893699385/job/160440866951)|26|23|3|0|
|0.56.0-beta.20261217|[51893714445](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/51893714445/job/160440930018)|26|23|3|0|

实测系统均为 macOS 15.8.3（24H241），VS Code 1.149.0。**52 项都有业务判定，46 项通过，6 项断言失败**。两组均通过框架的启动检查，未遇到环境阻塞。三项失败在两个 CLI 版本上分别出现，均保留原断言。仅凭这两个版本组合无法确定引入问题的具体提交。

|失败用例|实际观察|0.55.0 附件目录|0.56 预发布版附件目录|
|---|---|---|---|
|[SDK-308](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/308)|侧栏专用命令出现在命令面板|`p1-ui-O0bqsa`|`p1-ui-gD2zyT`|
|[PKG-310](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/310)|URL 留空后未能添加本地仓库|`p1-ui-zuqxME`|`p1-ui-NK8agh`|
|[SDK-311](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/311)|开发板正文右键菜单缺少 Copy|`p1-ui-xtkkUW`|`p1-ui-PCp6fq`|

在对应运行的 `macos-15-arm64` 产物中打开上述目录，可见 `report.json`、截图、命令记录和原始日志。两个 `compatibility.json` 的 SHA-256 分别为 `bf342eabfb9c4ed15c0be8a01c32a0fbe9a2c26567b0f631af5bf69f478ec3a6` 和 `7bd549ab241960c7e2f40c57155d580afd0ce4e5d3e63c536b3e778e596ac648`。

## 从 GitHub 原始产物复核

在测试仓库根目录使用项目指定的 Node 版本和已登录的 GitHub CLI。在空的本地报告目录执行下列 PowerShell 命令，或使用已下载的同批次目录。该操作只下载既有产物，不触发新的 Actions。GitHub 的平台附件保留期为 14 天，过期后需要已有的本地归档。

```powershell
npm ci --ignore-scripts
npm run build
$repo = 'qingwan12138/ruyisdk-vscode-tests'
gh run download 51888510757 --repo $repo --name p2-verdict --dir reports/p3-actions/51888510757/p2-verdict
foreach ($run in '51893699385','51893714445') {
  gh run view $run --repo $repo --json headSha,headBranch,event,attempt,status,conclusion,url
  gh run download $run --repo $repo --name macos-15-arm64 --dir "reports/p3-actions/$run/macos-15-arm64"
}
node -e "const rows=require('./dist/accept/mac').macRecheck(['51893699385','51893714445']); for(const x of rows) console.log(x.run,x.cli,x.counts,x.cases.filter(c=>c.status!=='passed'))"
```

程序核对首轮未执行清单、两份计划文件和平台汇总，逐项查找唯一的原始报告，核对运行编号、提交、版本、系统和架构。业务判定还需核实实际 CLI 版本、wheel 摘要、命令退出码、用例结果文件。扩展测试另核 VS Code、VSIX 摘要、已安装版本和 `calls.jsonl` 中 VS Code 调用真实 Ruyi 的记录，界面测试还检查 PNG 截图。缺项、重复、混入其他批次、模拟后端或结果不匹配会中止汇总。附件来自对应的 Actions 运行，复核程序只读取本地文件，不认证离线归档的来源。
