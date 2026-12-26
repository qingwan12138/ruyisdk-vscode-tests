import { need } from "../reach/judge";
import { discoveryFaults, matches, type TreeView } from "./venv-judge";

export type Identity = { real: string; inode: string; manifest: string };
export type Point = TreeView & { target: Identity };
type Creation = { warning: boolean; view: Point };

export function verifyOrder(explorer: string, reverse: boolean) {
  const names = explorer
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^p3-(first|second)$/.test(s));
  need(
    names.join(",") === (reverse ? "p3-second,p3-first" : "p3-first,p3-second"),
    "资源管理器未核对到指定的唯一双根顺序",
  );
  return names;
}

function unchanged(first: Identity, points: Point[]) {
  return points.every(
    ({ target }) =>
      target.real === first.real &&
      target.inode === first.inode &&
      target.manifest === first.manifest,
  );
}
function verified(points: Point[]) {
  need(
    points.every(
      (point, i) =>
        point?.target?.real &&
        /^\d+:\d+$/.test(point.target.inode) &&
        /^[0-9a-f]{64}$/.test(point.target.manifest) &&
        point.at > (points[i - 1]?.at ?? 0),
    ),
    "缺少连续的目录标识、文件摘要或时间证据",
  );
}
function faultsFor(points: Point[]) {
  const faults: string[] = [];
  if (!unchanged(points[0].target, points))
    faults.push("同一目标的真实路径、目录标识或文件内容发生改变");
  if (points.some((p) => p.active !== "No Active Venv"))
    faults.push("仅创建或扫描后出现未请求的激活");
  return faults;
}

export function swapReview(a: {
  created: Creation;
  refreshed: Point;
  reloaded: Point;
  swapped: Point;
  swappedRefresh: Point;
  restored: Point;
  restoredRefresh: Point;
}) {
  const original = [a.created.view, a.refreshed, a.reloaded];
  const reversed = [a.swapped, a.swappedRefresh];
  const restored = [a.restored, a.restoredRefresh];
  const all = [...original, ...reversed, ...restored];
  verified(all);
  const originalFaults = discoveryFaults(
    "S078",
    [a.created],
    a.refreshed,
    a.reloaded,
  );
  const faults = [...originalFaults, ...faultsFor(all)];
  const target = (p: Point) => matches(p, ["second-env"]);
  const blank = (p: Point) => matches(p, []);
  if (!reversed.every(target))
    faults.push("所属目录排首位时，重开或刷新后仍未准确显示 second-env");
  if (!restored.every(target))
    faults.push("还原双根顺序时，重开或刷新后未准确显示 second-env");
  const visibleOnlyWhenFirst =
    unchanged(original[0].target, all) &&
    original.every(blank) &&
    reversed.every(target) &&
    restored.every(blank);
  return { originalFaults, visibleOnlyWhenFirst, faults };
}

export function linkReview(a: {
  direct: Creation;
  directRefresh: Point;
  added: Point;
  created: Creation;
  refreshed: Point;
  retained: Point;
}) {
  const direct = [a.direct.view, a.directRefresh, a.added, a.retained];
  const linked = [a.created.view, a.refreshed];
  verified([...direct.slice(0, 3), ...linked]);
  verified(direct);
  need(
    a.retained.at === a.refreshed.at &&
      a.direct.view.target.inode !== a.created.view.target.inode &&
      a.direct.view.target.real !== a.created.view.target.real,
    "未核对两个独立环境或最终同屏复核",
  );
  const originalFaults = discoveryFaults("S077", [a.created], a.refreshed);
  const faults = [
    ...originalFaults,
    ...faultsFor(direct),
    ...faultsFor(linked),
  ];
  const directFaults = discoveryFaults("S077", [a.direct], a.directRefresh);
  faults.push(...directFaults.map((f) => "绝对路径对照 " + f));
  if (!matches(a.added, []))
    faults.push("只增加目录链接后，原有外部环境出现于工作区列表");
  const visibleViaLinkAlone =
    unchanged(direct[0].target, direct) &&
    matches(a.direct.view, []) &&
    matches(a.directRefresh, []) &&
    matches(a.added, ["link/control"]);
  return { originalFaults, directFaults, visibleViaLinkAlone, faults };
}
