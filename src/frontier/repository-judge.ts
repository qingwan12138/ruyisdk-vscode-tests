import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { roots } from "../sdk-evidence";

export type Repository = {
  id: string;
  active: boolean;
  priority: number;
  local_path: string | null;
  is_system: boolean;
};
export type Trace = { args: string[]; exit: number };
export type Change = ["enable" | "disable", "ruyisdk" | "xlocal"];

export function checkConfig(
  initial: Repository[],
  actual: Repository[],
  active: string | null,
) {
  const byId = (a: Repository, b: Repository) => a.id.localeCompare(b.id);
  const expected = initial
    .map((row) => ({ ...row, active: row.id === active }))
    .sort(byId);
  assert.deepEqual(
    expected.map((row) => row.id),
    ["ruyisdk", "xlocal"],
  );
  assert.deepEqual(
    [...actual].sort(byId),
    expected,
    "实际仓库位置、优先级、启用状态或其他配置变化",
  );
}

export function checkPicker(
  view: { selected: string; choices: string[] },
  repo: Repository,
) {
  const [label, detail] = view.selected.split("\n");
  assert.ok(label.includes("(" + repo.id + ")"), "仓库名称不对应真实配置");
  assert.equal(
    detail,
    "Local Path: " +
      (repo.local_path ?? "N/A") +
      " | Priority: " +
      repo.priority +
      " | " +
      (repo.active ? "Enabled" : "Disabled"),
  );
  const toggle = repo.active ? "Disable" : "Enable";
  assert.deepEqual(
    view.choices.filter((x) => x === "Enable" || x === "Disable"),
    [toggle],
  );
}

export function loaded(args: string[]) {
  return same(args, ["--porcelain", "list", "--name-contains", ""]);
}

export function checkSwitch(calls: Trace[], change: Change | null) {
  const read = calls.findIndex((c) =>
    same(c.args, ["--porcelain", "repo", "list"]),
  );
  const writes = calls.filter((c) => c.args[0] === "repo");
  assert.ok(
    read >= 0 && calls.every((c) => c.exit === 0),
    "未获取插件真实仓库选择或操作失败",
  );
  assert.deepEqual(
    writes.map((c) => c.args),
    change ? [["repo", ...change]] : [],
    "插件修改命令与本次用户操作不一致",
  );
  if (change) {
    const i = calls.indexOf(writes[0]);
    assert.ok(
      read < i && calls.slice(i + 1).some((c) => loaded(c.args)),
      "插件未按查询、修改、重载软件包的顺序调用 CLI",
    );
  } else {
    assert.ok(
      calls.slice(0, read).some((c) => loaded(c.args)),
      "重启后未重新查询包列表",
    );
  }
}

export function catalogProof(rows: any[]) {
  const items = rows
    .filter((p) => p.ty === "pkglistoutput-v1")
    .map((p) => {
      assert.ok(
        typeof p.name === "string" &&
          p.name &&
          typeof p.category === "string" &&
          p.category,
      );
      assert.ok(
        Array.isArray(p.vers) &&
          p.vers.length &&
          p.vers.every((v: any) => typeof v.semver === "string" && v.semver),
      );
      return {
        category: p.category as string,
        name: p.name as string,
        versions: p.vers.map((v: any) => v.semver as string).sort(),
      };
    })
    .sort((x, y) =>
      (x.category + "/" + x.name).localeCompare(y.category + "/" + y.name),
    );
  return {
    packages: items.length,
    groups: [...new Set(items.map((i) => i.category))].sort(),
    digest: createHash("sha256").update(JSON.stringify(items)).digest("hex"),
  };
}
type Panel = {
  catalog: ReturnType<typeof catalogProof>;
  ui: { rows: string[]; levels: number[]; busy: boolean; message: string };
};
export function checkPanel(initial: Panel, current: Panel, active: boolean) {
  assert.equal(current.ui.busy, false);
  assert.ok(
    initial.catalog.packages > 0 && initial.ui.rows.length > 0,
    "缺少新鲜基线",
  );
  assert.deepEqual(
    current.catalog,
    active ? initial.catalog : catalogProof([]),
    "CLI 包或版本清单不符合当前唯一启用源",
  );
  if (!active) {
    assert.deepEqual(current.ui.rows, [], "无启用源时仍展示旧软件包");
    return;
  }
  const groups = roots(current.ui);
  assert.ok(
    groups.length > 0 &&
      groups.every((s) => current.catalog.groups.includes(s)),
    "UI 分类未在 CLI 中出现",
  );
  assert.deepEqual(
    groups,
    roots(initial.ui),
    "切换后侧栏可见分类与初始界面不同",
  );
  assert.equal(current.ui.message, "", "侧栏意外遗留搜索或错误提示");
}

type Session = { session: string; config: string };
export function checkRestart(before: Session, after: Session) {
  for (const s of [before, after]) {
    assert.match(s.session, /^[a-f0-9]{64}$/);
    assert.match(s.config, /^[a-f0-9]{64}$/);
  }
  assert.notEqual(before.session, after.session, "未创建新的浏览器会话");
  assert.equal(after.config, before.config, "重启改变了 Ruyi 配置文件");
}
