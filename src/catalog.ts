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

export const catalog = [
  ...[
    [
      "CLI-REPO",
      "packages",
      "修改默认仓库优先级并恢复",
      "优先级 17 并恢复原值",
    ],
    ["CLI-PKG", "packages", "安装和卸载 wlink", "CLI 状态随安装和卸载变化"],
    ["CLI-SOURCE", "build", "提取 ruyisdk-demo", "目标目录出现文件"],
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
];
export function select(mode: string, o: { module?: string; case?: string }) {
  const filtered = catalog.filter(
    (c) =>
      (mode === "baseline"
        ? ["PKG-271", "PKG-272"].includes(c.id)
        : mode === c.kind) &&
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
