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
