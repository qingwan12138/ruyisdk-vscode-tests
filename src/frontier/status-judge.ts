import { need } from "../reach/judge";
import { matches, type TreeView } from "./venv-judge";

export type Bar = {
  text: string;
  aria: string;
  check: boolean;
  slash: boolean;
  hover: boolean;
  hit: boolean;
};
export type Point = TreeView & {
  bar: Bar;
  targetExists: boolean;
  sibling: string | null;
  archived: string | null;
};
export type Stages = {
  before: Point;
  activated: Point;
  moved: Point;
  refreshed: Point;
  settled: Point;
  reopened: Point;
  refreshAt: number;
  targetBefore: string;
};

export function statusRoot(
  cfg: any,
  root: string | undefined,
  home: string | undefined,
) {
  const key = cfg.frontier?.key;
  need(
    root &&
      /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      home === root + "/home" &&
      cfg.workspace === root + "/workspace" &&
      cfg.binary === root + "/bin/ruyi" &&
      cfg.calls === root + "/trace/calls.jsonl" &&
      cfg.mode === "ui" &&
      cfg.backend === "real" &&
      cfg.selected?.length === 1 &&
      cfg.selected[0].id === "P3-FRONT-S079" &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.compiler === "gnu-plct-rv64ilp32-elf" &&
      ((key === "S079-active" && cfg.version === "0.1.9-beta.1") ||
        (key === "S079-base-active" && cfg.version === "0.1.8")),
    "活动环境独立复验必须使用指定变体、真实版本和隔离工作区",
  );
  return root;
}
export const inactive = "No Active Venv";
export function statusFaults(s: Stages) {
  const { before, activated, moved, refreshAt, refreshed, settled, reopened } =
    s;
  need(
    before.at < activated.at &&
      activated.at < moved.at &&
      moved.at <= refreshAt &&
      refreshAt < refreshed.at &&
      settled.at - refreshed.at >= 5 &&
      settled.at < reopened.at,
    "缺少刷新前、刷新后、延时复查或独立重开的状态栏证据",
  );
  need(
    matches(before, ["target", "sibling"]) &&
      before.active === inactive &&
      before.targetExists &&
      before.sibling &&
      matches(activated, ["target", "sibling"]) &&
      activated.active === "target" &&
      activated.targetExists &&
      !moved.targetExists,
    "未能确认全新双环境、初始激活或文件已移出工作区",
  );
  const faults: string[] = [];
  for (const [label, p] of [
    ["初始", before],
    ["激活", activated],
    ["移走", moved],
    ["刷新", refreshed],
    ["延时", settled],
    ["重开", reopened],
  ] as const) {
    const b = p.bar,
      off = p.active === inactive;
    need(
      b.text === p.active &&
        b.hit &&
        !b.hover &&
        b.check === !off &&
        b.slash === off &&
        b.aria.includes(
          off
            ? "No Ruyi virtual environment is currently active"
            : "Active Ruyi Venv: " + p.active,
        ),
      label + "时状态栏文字、无障碍标签、图标或无遮挡条件不成立",
    );
    if (p.sibling !== before.sibling) faults.push(label + "时相邻环境发生改变");
    if (p.at >= moved.at && (p.archived !== s.targetBefore || p.targetExists))
      faults.push(label + "时移走的文件有变");
    if (p.at > refreshAt) {
      if (!matches(p, ["sibling"]))
        faults.push(label + "后环境树与落盘状态不符");
      if (!off) faults.push(label + "后状态栏仍指示活动环境 " + p.active);
    }
  }
  return faults;
}
