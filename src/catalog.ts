const packages = [
  {
    id: "PKG-271",
    steps: "点击 Search Packages，输入 qemu，展开 emulator",
    expected: "显示 qemu-user-riscv-upstream，提示为 Searching 'qemu'",
  },
  {
    id: "PKG-272",
    steps: "核对 CLI，清空搜索，确认分类，搜索 wlink，展开分类和包",
    expected: "board-util/wlink 可见，版本集合为 0.1.0、0.2.0",
  },
];
const host = {
  id: "HOST",
  steps: "隔离安装、列出、激活、检查命令并执行清除搜索",
  expected: "ID、路径、版本、语言、配置正确，搜索和清除命令已注册",
};

const extra = [
  ["BUILD-307","explore","隔离 Bash 后激活真实环境构建 C 项目","sh 生成 RISC-V 产物或明确提示依赖 Bash","real"],
  ["SDK-308","explore","搜索激活和停用虚拟环境命令","侧栏操作不出现在命令面板","real"],
  ["VENV-309","explore","选择两种目标元组相同的已安装工具链","在选择阶段拒绝冲突","real"],
  ["PKG-310","explore","CLI 对照后在添加仓库向导留空 URL","成功注册仅本地路径的仓库","real"],
  ["SDK-311","explore","在开发板文档选择正文并右键复制","Copy 可见且粘贴结果与选区一致","real"],
  ["PKG-312","explore","取消真实软件包安装","明确反馈取消且未安装","real"],
  ["PKG-313","explore","对比安装前、安装中及安装后版本行","下载期间显示忙状态，结束后 CLI 和树均已安装","real"],
  ["PKG-ABORT", "explore", "搜索 qemu 后改写搜索框并取消，再次打开", "列表、提示和预填值保持原搜索", "real"],
  ["PKG-LITERAL", "explore", "搜索含空格、大小写和通配符的不存在包名，然后清空", "按字面匹配且去掉首尾空白，清空后恢复分类", "real"],
  ["BETA-EMPTY", "explore", "创建虚拟环境并选择 generic，无可用工具链", "显示无工具链错误并停止创建", "fixture"],
  ["BETA-CANCEL", "explore", "安装 gcc 后点击进度通知中的 Cancel", "模拟安装进程提前结束", "fixture"],
  ["BETA-COUNT", "explore", "展开 emulator 和 board-util", "英文包数和版本数使用正确单复数", "fixture"],
  [
    "PKG-MAC",
    "packages",
    "在 macOS ARM64 侧栏安装 gnu-ruyisdk，CLI 卸载",
    "通知、CLI、包树确认安装，卸载后 CLI 无已装版本",
    "real",
  ],
  [
    "BUILD-DESC",
    "build",
    "悬停真实 gnu-plct 最新版本",
    "说明等于实际 CLI metadata.desc",
    "real",
  ],
  ["SDK-10", "sdk", "输入 ABC 再次搜索", "提示和预填保留大小写"],
  [
    "PKG-CLEAR",
    "packages",
    "搜索不存在的包后清空",
    "无结果提示、树和预填均恢复",
  ],
  ["BUILD-04", "build", "空工作区构建，打开示例", "提示缺少构建规则并展示配置"],
  ["SDK-09", "sdk", "注入 update 错误并查看详情", "显示原始错误", "fixture"],
  [
    "BUILD-01",
    "build",
    "悬停 gcc-upstream 固定版本",
    "展示索引中的版本描述和大小",
    "fixture",
  ],
  [
    "BUILD-02",
    "build",
    "注入安装错误并查看详情",
    "显示原始安装错误",
    "fixture",
  ],
  [
    "PKG-04",
    "packages",
    "从搜索结果安装 wlink",
    "通知、CLI 与包树均已安装",
    "real",
  ],
  [
    "VENV-05",
    "venv",
    "新建环境，选择 generic 筛选 gnu-plct",
    "首个版本是 CLI 标记的 latest，同名工具链只能保留一个版本",
    "real",
  ],
  [
    "NEWS-03",
    "news",
    "依次搜索标题、日期、ID、无命中并清空",
    "卡片集合与过滤结果一致",
    "real",
  ],
  [
    "NEWS-02",
    "news",
    "状态栏打开新闻，阅读双语文章",
    "卡片与 CLI 一致，加载期间禁止重复点击，正文切换语言，CLI 已读",
    "real",
  ],
  ["NEWS-01", "news", "CLI 阅读后重新打开卡片", "已读标记同步", "real"],
  ["NEWS-07", "news", "切换仅未读后恢复", "过滤结果与真实 CLI 一致", "real"],
  [
    "VENV-01",
    "venv",
    "遍历全部模拟器，比较真实 CLI 版本集合与 UI 顺序",
    "名称升序、同名版本降序且不丢行（实现观察）",
    "real",
  ],
  [
    "VENV-07",
    "venv",
    "打开预置真实环境的工作区",
    "发现一层和二层，排除三层",
    "real",
  ],
  [
    "VENV-02",
    "venv",
    "点击加号并输入无效 sysroot 路径",
    "拒绝且无环境或创建调用",
    "real",
  ],
  [
    "VENV-SYSROOT",
    "venv",
    "向导选择复制和链接目录，修改源文件",
    "两个新环境分别保留原值、读取新值",
    "real",
  ],
  [
    "VENV-03",
    "venv",
    "向导选择 generic、已安装工具链、禁用 sysroot",
    "出现环境、激活脚本及编译器",
    "real",
  ],
  [
    "VENV-04",
    "venv",
    "激活后从插件构建 main.c",
    "成功通知与 RISC-V 目标文件",
    "real",
  ],
  [
    "SDK-DOWNLOAD",
    "packages",
    "按架构和索引选择真实下载包并悬停最新版本，安装并记录下载进度、通知、CLI 和树状态",
    "进度总量与悬浮提示相同，CLI 与树均显示已安装",
    "real",
  ],
  [
    "SDK-07",
    "sdk",
    "按安装参数模拟 JSON 或 curl，核对两次进度、索引和悬浮提示",
    "总量均为 1.99 MiB",
    "fixture",
  ],
  [
    "PKG-02",
    "packages",
    "管理仓库并设置优先级",
    "CLI 显示 17 并恢复原值",
    "real",
  ],
  [
    "BUILD-05",
    "build",
    "提取 ruyisdk-demo 到当前目录和新子目录",
    "两次均有非空示例源码",
    "real",
  ],
  [
    "VENV-06",
    "venv",
    "激活切换退出并删除临时环境",
    "状态栏、磁盘和环境树同步",
    "real",
  ],
  [
    "SDK-03",
    "sdk",
    "禁用并重新启用唯一仓库",
    "CLI 包清单和侧栏分类自动清空并完整恢复",
    "real",
  ],
  ["SDK-08", "sdk", "从首页重新打开引导", "显示 RuyiSDK 入门页和安装步骤"],
  ["SDK-04", "sdk", "从命令面板打开首页", "显示欢迎语与包管理入口"],
  [
    "SDK-11",
    "sdk",
    "从状态栏切换到模拟 0.44.0",
    "提示过期且路径切换",
    "fixture",
  ],
].map(([id, module, steps, expected, backend]) => ({
  id,
  module,
  steps,
  expected,
  backend,
  kind: "ui",
}));
export const catalog = [
  {
    id: "SDK-07-CURL",
    kind: "curl",
    module: "sdk",
    backend: "fixture",
    steps: "历史对照，固定插件 9c1d909 与模拟 0.45.0",
    expected: "复现 #270，悬浮提示 1.99 MiB，curl 进度 1.9 MiB",
  },
  {
    id: "SDK-13",
    issue: "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/231",
    module: "sdk",
    kind: "upgrade",
    backend: "fixture",
    steps: "中文界面从 0.1.5 切换到 0.1.6-beta.1，重启复查",
    expected: "虚拟环境标题、正文及管理仓库命令在重启前后保持中文",
  },
  {
    id: "SDK-BOUNDARY",
    module: "sdk",
    kind: "setup",
    backend: "fixture",
    steps: "0.50.0 与最低支持版本分别启动",
    expected: "过低时警告一次，最低支持版本无低版本警告且更新检查完成",
  },
  {
    id: "SDK-WELCOME",
    module: "sdk",
    kind: "setup",
    backend: "fixture",
    steps: "记录启动标签，执行 Help: Welcome，点击 More 后选择 RuyiSDK",
    expected:
      "欢迎页显示 RuyiSDK 卡片，更多列表可打开并有安装步骤。自动打开仅观察",
  },
  {
    id: "SDK-01",
    module: "sdk",
    kind: "setup",
    backend: "fixture",
    steps: "未安装目标扩展时搜索五个关键词",
    expected: "各搜索结果包含目标扩展 ID",
  },
  {
    id: "PKG-RETRY",
    kind: "recovery",
    backend: "real",
    module: "packages",
    steps: "拒绝下载代理连接后在原会话恢复并重试 wlink",
    expected: "真实错误详情一致且未安装，重试成功并更新树",
  },
  {
    id: "SDK-05",
    kind: "recovery",
    backend: "real",
    module: "sdk",
    steps: "从官方源与 Git 镜像依次安装同一版本 wlink",
    expected: "CLI 安装状态及刷新后的插件标记一致",
  },
  {
    id: "SDK-CHANNELS",
    module: "sdk",
    kind: "channels",
    backend: "real",
    steps: "PyPI 0.54.0 启动，加入官方二进制，重启并切换",
    expected: "仅旧版提示升级，共存时不提示，可切换并持久化",
  },
  {
    id: "SDK-06",
    module: "sdk",
    kind: "setup",
    backend: "fixture",
    steps: "仅旧版与另装最新版分别启动",
    expected: "仅旧版提示更新，另装最新版后无提示",
  },

  {
    id: "SDK-02",
    module: "sdk",
    kind: "setup",
    backend: "fixture",
    steps: "安装官方简中语言包并打开 RuyiSDK 侧栏",
    expected: "VS Code 菜单与软件包、虚拟环境视图均为中文",
  },
  {
    id: "SDK-14",
    module: "sdk",
    kind: "setup",
    backend: "fixture",
    steps: "无 Ruyi 启动，模拟 pip 系列安装失败",
    expected:
      "显示安装入口、实际尝试 pip/pipx，报错提供指南，点击后在 Chrome 验证官网地址、标题与正文",
  },

  {
    id: "OFFLINE-UPDATE",
    module: "sdk",
    kind: "offline",
    backend: "real",
    steps: "离线更新索引并查看详情",
    expected: "错误通知中的详情与 Ruyi 原始错误流一致",
  },
  {
    id: "NEWS-06",
    module: "news",
    kind: "offline",
    backend: "real",
    steps: "索引预热后在仅有回环的网络中打开新闻",
    expected: "真实双语正文与阅读标记可用",
  },
  {
    id: "PKG-03",
    module: "packages",
    kind: "offline",
    backend: "real",
    steps: "断网安装未缓存的 qemu-system-riscv-upstream，版本取自真实 CLI",
    expected: "安装失败可查看原始网络错误，包未安装",
  },
  {
    id: "SDK-15",
    module: "sdk",
    kind: "ui",
    steps: "启动后关闭路径提醒",
    expected: "显示配置的路径并持久化不再提示",
  },
  {
    id: "SDK-16",
    module: "sdk",
    kind: "ui",
    backend: "fixture",
    steps: "以带前缀的过低版本启动",
    expected: "显示低版本警告且不重复 Ruyi 前缀",
  },
  ...[
    [
      "CLI-REPO",
      "packages",
      "修改默认仓库优先级并恢复",
      "优先级 17 并恢复原值",
    ],
    [
      "CLI-CURL",
      "packages",
      "指定真实 curl 下载 QEMU，对照传输显示、索引及缓存字节数",
      "实际大小等于索引，保留原始 curl 总量用于诊断",
    ],
    ["CLI-PKG", "packages", "安装和卸载 wlink", "CLI 状态随安装和卸载变化"],
    ["CLI-SOURCE", "build", "提取 ruyisdk-demo", "目标目录出现文件"],
    [
      "CLI-MIRROR",
      "sdk",
      "安装 wlink，切到真实索引本地副本后再安装",
      "两个来源均可安装且版本标记一致",
    ],
    [
      "CLI-SYSROOT",
      "venv",
      "验证非法路径、复制和链接",
      "拒绝不存在路径，修改源文件后复制内容独立、链接同步",
    ],
    [
      "CLI-VENV",
      "venv",
      "安装 gnu-plct，创建激活环境并交叉编译",
      "产物为 RISC-V",
    ],
  ].map(([id, module, steps, expected]) => ({
    id,
    module,
    steps,
    expected,
    kind: "cli",
  })),
  { ...host, module: "host", kind: "host" },
  ...packages.map((c) => ({ ...c, module: "packages", kind: "ui" })),
  ...extra,
];
export function select(
  mode: string,
  o: { module?: string; case?: string; backend?: string },
) {
  const filtered = catalog.filter(
    (c) =>
      (c.module !== "explore" || o.module === "explore" || o.case === c.id) &&
      (c.id !== "PKG-MAC" || o.case === c.id) &&
      (mode === "baseline"
        ? ["PKG-271", "PKG-272"].includes(c.id)
        : mode === c.kind) &&
      (!("backend" in c) ||
        !c.backend ||
        c.backend === (o.backend ?? "fixture") ||
        !!o.case) &&
      (!o.module || o.module === "all" || o.module === c.module) &&
      (!o.case || o.case === c.id),
  );
  if (
    !filtered.length ||
    o.case === "" ||
    o.module === "" ||
    (mode === "baseline" && (o.case || o.module))
  )
    throw Error("无匹配用例或不支持的筛选条件");
  return filtered;
}
