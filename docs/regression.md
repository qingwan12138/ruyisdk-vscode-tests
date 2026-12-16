# P1 回归与问题索引

[测试提交 72b9da6](https://github.com/qingwan12138/ruyisdk-vscode-tests/commit/72b9da67d6d6faa109ca025976fe2b826395ac87) · [完整矩阵](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49780530388) · [运行说明](stability.md) · [首轮记录](cases.md)

2026-12-16 快照。12 个 Linux 任务中普通回归 60/62 通过，另有 6 次历史检查符合预期。首轮有两项 GitHub 限流阻塞，重跑整个 fixture-setup 任务后 6 项均通过。Windows 另验三种升级路径，命令行安装通过，两个重启扩展按钮均复现中文异常。

42 份手测均有对应执行证据，按关联的矩阵与 Windows 断言核算，39 份完整通过。独立运行与整组一致性另算。下表是固定批次记录，不能代替后续版本实测。一个自动化用例可覆盖多份手测。运行前用 npm run cases 查询对应的 kind 与 backend。

## 待跟踪

- SDK-07 和 PKG-05 共享 SDK-DOWNLOAD 的进度断言。[上游 #304](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/304) 只跟踪实时进度缺失。curl 总量精度差异另见[已关闭的 #270](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/270)。
- SDK-13 已关联[上游已知限制 #231](https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/231)，按[历史对照](stability.md#补充验证)单独统计。原批次在 Windows 上从 0.1.5 升至 0.1.6-beta.1，点击扩展重启按钮后虚拟环境正文变为英文，完整重启恢复中文。
- SDK-08 矩阵通过，但[单独执行](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49780251160)首次打开 VS Code 自带引导。若要求两种运行方式都通过，最多 38/42。

## 下载进度对照

真实 Ubuntu 24.04、VS Code 1.149.0、QEMU 11.0.0-ruyi.20260421。四组安装均成功。UI 记录数是独立采样结果。

|插件|Ruyi CLI|UI 字节进度|显示总量|运行|
|---|---|---|---|---|
|0.1.8 正式版|0.55.0|39 条|91.2 MiB|[精度失败](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49785542323)|
|9c1d909|0.55.0|0 条|未显示|[进度失败](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49780530388)|
|0.1.8 正式版|0.56.0-alpha.20261123|53 条|91.2 MiB|[精度失败](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49788490520)|
|9c1d909|0.56.0-alpha.20261123|96 条|91.29 MiB|[通过](https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/49788486834)|

下列命令手动派发一次真实复验。插件可传正式版标签或完整提交 SHA，CLI 默认以 0.55.0 为准。SDK-07 固定样本另用 fixture 后端，不能作为真实下载证据。

```powershell
$ref = "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7"
gh workflow run p0.yml --ref codex/p1 -f mode=ui -f backend=real -f version=$ref -f ruyi_version=0.55.0 -f case_id=SDK-DOWNLOAD
```

## 手测与自动化编号

|手测原文|目的|自动化编号|批次结果|验证范围|
|---|---|---|---|---|
|[SDK-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/Marketplace%E6%90%9C%E7%B4%A2KeyWords.md)|市场搜索|`SDK-01`|完整通过|逐词搜索并核对目标 ID，不从商店执行安装|
|[SDK-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/i18n.md)|界面语言|`SDK-02`|完整通过|首次英文，载入语言包重启后菜单与视图同为中文|
|[SDK-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/ruyi%20package%20%E5%88%87%E6%8D%A2%E9%95%9C%E5%83%8F%E6%BA%90%E6%97%B6%EF%BC%8C%E9%9C%80%E6%89%8B%E5%8A%A8%E5%88%B7%E6%96%B0%E5%BD%93%E5%89%8D%E7%9A%84%E8%BD%AF%E4%BB%B6%E5%8C%85%E7%8A%B6%E6%80%81.md)|切换镜像后刷新|`SDK-03`|完整通过|禁用唯一源后包树清空，启用后恢复|
|[SDK-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/ruyisdk%20home%E7%95%8C%E9%9D%A2.md)|打开首页|`SDK-04`|完整通过|欢迎语与包入口|
|[SDK-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/ruyi%E5%AD%98%E5%9C%A8%E5%A4%9A%E4%B8%AA%E9%95%9C%E5%83%8F%E6%BA%90%E6%97%B6%EF%BC%8C%E5%AD%98%E5%9C%A8%E8%BD%AF%E4%BB%B6%E5%8C%85%E5%AE%89%E8%A3%85%E5%86%B2%E7%AA%81%EF%BC%88%E7%8A%B6%E6%80%81%E5%BC%82%E5%B8%B8%EF%BC%89.md)|多源安装状态|`CLI-MIRROR` · `SDK-05`|完整通过|官方源、独立 Git 远端与本地副本。同一索引提交，核对唯一启用源、同包重复安装与树标记。第二个远端在回环地址上|
|[SDK-06](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/ruyi%E7%89%88%E6%9C%AC%E6%9B%B4%E6%96%B0%E6%8F%90%E7%A4%BA.md)|更新提示|`SDK-06` · `SDK-CHANNELS`|完整通过|旧版 PyPI 单独启动、加入官方二进制后再次启动、切换并重启核对状态栏和路径|
|[SDK-07](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E4%B8%8B%E8%BD%BD%E8%BF%9B%E5%BA%A6%E6%98%BE%E7%A4%BA%E7%9A%84%E8%BD%AF%E4%BB%B6%E5%8C%85%E5%A4%A7%E5%B0%8F%E4%B8%8D%E4%B8%80%E8%87%B4.md)|下载大小一致性|`SDK-07` · `SDK-DOWNLOAD` · `CLI-CURL`|断言失败|核对下载进度、悬浮提示及 curl 字节数。CLI 成功不能抵消 UI 失败|
|[SDK-08](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E4%B8%BB%E9%A1%B5%E6%8F%92%E4%BB%B6%E5%BC%95%E5%AF%BC.md)|首次引导|`SDK-WELCOME` · `SDK-08`|完整通过|验证初始卡片，关闭后从 More 重新打开，首页另测两次导航|
|[SDK-09](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E5%8C%85%E6%9B%B4%E6%96%B0%E5%A4%B1%E8%B4%A5%E6%8F%90%E7%A4%BA%E6%94%B9%E7%89%88.md)|更新索引失败|`OFFLINE-UPDATE`|完整通过|详情全文与真实 stderr 一致，SDK-09 另测错误注入|
|[SDK-10](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E5%8C%85%E6%A0%91%E6%90%9C%E7%B4%A2%E4%BC%9A%E5%B0%86%E8%BE%93%E5%85%A5%E5%BC%BA%E5%88%B6%E8%BD%AC%E4%B8%BA%E5%B0%8F%E5%86%99.md)|搜索保留大小写|`SDK-10`|完整通过|提示和预填均为 ABC，另有 PKG-CLEAR|
|[SDK-11](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E5%A4%9A%E7%89%88%E6%9C%AC%E7%AE%A1%E7%90%86.md)|管理多个版本|`SDK-11`|完整通过|检查旧版本标签、写盘路径、同配置重启状态栏|
|[SDK-12](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E6%90%9C%E7%B4%A2%E6%9C%89%E7%BB%93%E6%9E%9C%E6%97%B6%E4%BB%8D%E6%8F%90%E7%A4%BA%E6%9C%AA%E6%89%BE%E5%88%B0%E7%BB%93%E6%9E%9C.md)|搜索有结果却报空|`PKG-271`|完整通过|对照提交通过，0.1.8 出现 #271|
|[SDK-13](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E7%89%88%E6%9C%AC%E5%88%87%E6%8D%A2%E8%BF%87%E7%A8%8B%E4%B8%AD%E4%B8%AD%E8%8B%B1%E6%96%87%E5%88%87%E6%8D%A2%E4%B8%8D%E7%81%B5%E6%B4%BB.md)|版本切换后的翻译|`SDK-13`|断言失败|分阶段核对虚拟环境标题与正文、仓库命令。任一路径失败即失败|
|[SDK-14](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E8%87%AA%E5%8A%A8%E6%A3%80%E6%B5%8B%E4%B8%8E%E5%AE%89%E8%A3%85.md)|自动检测与安装|`SDK-14`|完整通过|检查 pip/pipx 调用、错误通知、点击指南、实际 URL 与页面标题正文|
|[SDK-15](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E8%B7%AF%E5%BE%84%E5%BC%B9%E7%AA%97.md)|检测路径提示|`SDK-15`|完整通过|检查实际配置路径，关闭提示后复用配置重启并检查通知|
|[SDK-16](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/RuyiSDK%E7%AE%A1%E7%90%86/%E8%BF%87%E4%BD%8E%E7%9A%84%E5%A6%82%E6%84%8F%E7%89%88%E6%9C%AC%E6%97%B6%E6%98%BE%E7%A4%BA%E6%8F%90%E7%A4%BA.md)|低版本警告前缀|`SDK-16` · `SDK-BOUNDARY`|完整通过|对比 0.45.0、0.50.0 与当次最低版本，检查低版本前缀和更新提示|
|[PKG-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/wlink%E4%B8%8D%E5%8F%AF%E8%A7%81.md)|wlink 丢失|`PKG-272`|完整通过|两版本集合与 CLI 一致，0.1.8 出现 #272|
|[PKG-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/%E4%BB%93%E5%BA%93%E7%AE%A1%E7%90%86.md)|软件源管理|`PKG-02`|完整通过|设置优先级 17 后恢复，删除另由 CLI-MIRROR 清理|
|[PKG-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/%E5%AE%89%E8%A3%85%E5%A4%B1%E8%B4%A5%E7%9A%84%E9%94%99%E8%AF%AF%E6%8F%90%E7%A4%BA%E4%B8%8E%E9%87%8D%E8%AF%95.md)|安装失败与重试|`PKG-03` · `PKG-RETRY`|完整通过|独立断网桌面检查错误。另在原窗口解除真实下载代理故障，再点安装同一包，核对参数、通知及状态|
|[PKG-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/%E6%90%9C%E7%B4%A2%E5%B9%B6%E4%B8%80%E9%94%AE%E5%AE%89%E8%A3%85%E5%8C%85.md)|搜索并安装|`PKG-04`|完整通过|安装成功通知、已装版本与树标记|
|[PKG-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E5%8C%85%E7%AE%A1%E7%90%86/%E6%9F%A5%E7%9C%8B%E5%AE%89%E8%A3%85%E8%BF%9B%E5%BA%A6%E4%B8%8E%E7%BB%93%E6%9E%9C%E7%8A%B6%E6%80%81.md)|安装进度与结果|`PKG-04` · `SDK-DOWNLOAD`|断言失败|长下载进度、安装完成通知、侧栏及 CLI 状态|
|[BUILD-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E5%8C%85%E6%8F%8F%E8%BF%B0.md)|包描述|`BUILD-DESC`|完整通过|真实 gnu-plct 描述，BUILD-01 另测固定索引|
|[BUILD-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E5%AE%89%E8%A3%85%E5%A4%B1%E8%B4%A5%E6%8F%90%E7%A4%BA%E6%94%B9%E7%89%88.md)|安装失败详情|`PKG-03`|完整通过|错误详情比对，BUILD-02 另测固定错误|
|[BUILD-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E6%9E%84%E5%BB%BA%E5%B9%B6%E7%94%9F%E6%88%90%E4%BA%A7%E7%89%A9.md)|构建产物|`VENV-04`|完整通过|工作区规则编译，readelf 验证架构|
|[BUILD-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E6%9E%84%E5%BB%BA%E6%8F%90%E9%86%92.md)|构建提醒|`BUILD-04` · `VENV-04`|完整通过|警告类型、查看示例和有效规则编译，未做像素颜色比对|
|[BUILD-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%8F%90%E5%8F%96%E6%BA%90%E7%A0%81%E5%8C%85%E4%B8%8E%E7%BC%96%E8%AF%91/%E6%BA%90%E7%A0%81%E5%8C%85%E6%8F%90%E5%8F%96.md)|提取源码|`BUILD-05`|完整通过|右键当前目录、命令面板子目录，两处核验源码，不含另选位置的附图|
|[NEWS-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E4%B8%A4%E7%AB%AF%E6%96%B0%E9%97%BB%E9%98%85%E8%AF%BB%E7%8A%B6%E6%80%81%E4%B8%8D%E4%B8%80%E8%87%B4.md)|新闻已读同步|`NEWS-01`|完整通过|实际清空已读缓存后重新打开，对照全部卡片|
|[NEWS-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%89%93%E5%BC%80%E6%96%B0%E9%97%BB%E5%8D%A1%E7%89%87.md)|打开新闻卡片|`NEWS-02`|完整通过|状态栏进入卡片与正文|
|[NEWS-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%90%9C%E7%B4%A2%E5%85%B3%E9%94%AE%E8%AF%8D.md)|新闻搜索|`NEWS-03`|完整通过|标题、日期、ID、无结果与清除|
|[NEWS-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%96%B0%E9%97%BB%E4%B8%AD%E8%8B%B1%E6%96%87%E8%AF%AD%E8%A8%80%E5%88%87%E6%8D%A2.md)|新闻语言切换|`NEWS-02`|完整通过|中英文激活状态及非空差异正文|
|[NEWS-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%96%B0%E9%97%BB%E5%8A%A8%E7%94%BB.md)|新闻加载动画|`NEWS-02`|完整通过|点击同步观测旋转动画及全卡片指针禁用|
|[NEWS-06](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%96%B0%E9%97%BB%E7%BC%93%E5%AD%98.md)|离线新闻缓存|`NEWS-06`|完整通过|仅回环网络，读取本地索引双语正文|
|[NEWS-07](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E6%9F%A5%E7%9C%8B%E4%BB%85%E6%9C%AA%E8%AF%BB.md)|仅未读新闻|`NEWS-07`|完整通过|按 CLI 未读标记比对，NEWS-01 另验同步|
|[NEWS-08](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E6%96%B0%E9%97%BB/%E8%B7%9F%E8%B8%AA%E9%98%85%E8%AF%BB%E7%8A%B6%E6%80%81.md)|跟踪阅读状态|`NEWS-02`|完整通过|关闭阅读器和卡片，再打开已读|
|[VENV-01](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/emulator%E6%8E%92%E5%BA%8F%E6%84%8F%E4%B9%89%E4%B8%8D%E6%98%8E.md)|模拟器排序|`VENV-01`|完整通过|按行遍历全部名称和版本，与索引按名称升序及同名版本降序比较。手测未规定具体排序算法|
|[VENV-02](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/sysroot%E9%85%8D%E7%BD%AE%E8%BE%93%E5%85%A5%E9%9D%9E%E6%B3%95%E5%AD%97%E7%AC%A6.md)|非法 sysroot|`CLI-SYSROOT` · `VENV-02`|完整通过|从加号进入向导，拒绝含 *? 及超长组件的非法路径，无创建调用或残留。Linux 允许 *?，只验证无效路径的拒绝行为|
|[VENV-03](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E5%88%9B%E5%BB%BA%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83.md)|创建虚拟环境|`VENV-03`|完整通过|generic 向导创建，检查目录与编译器|
|[VENV-04](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E5%8F%AF%E8%A7%86%E5%8C%96build%20project%E7%BC%96%E8%AF%91.md)|可视化交叉编译|`VENV-04`|完整通过|从插件构建，ELF Machine 为 RISC-V|
|[VENV-05](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E6%9C%80%E6%96%B0%E7%89%88%E5%B7%A5%E5%85%B7%E9%93%BE%E6%8E%92%E5%BA%8F%E9%97%AE%E9%A2%98.md)|工具链版本顺序|`VENV-05`|完整通过|首项与 gnu-plct latest 一致|
|[VENV-06](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E7%AE%A1%E7%90%86%E5%92%8C%E6%BF%80%E6%B4%BB%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83.md)|环境生命周期|`VENV-06`|完整通过|切换与退出状态栏、删除后磁盘与列表同步|
|[VENV-07](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E8%87%AA%E5%8A%A8%E6%A3%80%E6%B5%8B%E5%B9%B6%E5%88%97%E5%87%BA%E7%8E%B0%E6%9C%89%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83.md)|环境自动发现|`VENV-07`|完整通过|一级、二级被发现，三级排除|
|[VENV-08](https://github.com/ruyisdk-test/ruyisdk-vscode-extension-test/blob/b59a10112ecbac22c0ebb5cf283c0fdb905c59d8/%E8%99%9A%E6%8B%9F%E7%8E%AF%E5%A2%83%E7%AE%A1%E7%90%86/%E9%85%8D%E7%BD%AEsysroot.md)|配置 sysroot|`VENV-SYSROOT` · `CLI-SYSROOT` · `VENV-03`|完整通过|向导禁用、复制、链接，修改头文件后核对文件值，不含每个发行版的所有提供者|
