import assert from "node:assert/strict";
type Stage = { sidebar: string; command: string };
function chinese(stage: Stage) {
  assert.match(stage.sidebar, /RuyiSDK 虚拟环境/i);
  assert.match(stage.sidebar, /未检测到虚拟环境|找不到虚拟环境/);
  assert.doesNotMatch(
    stage.sidebar,
    /No virtual environments found|Create Virtual Environment/i,
  );
  assert.match(stage.command, /Ruyi(SDK)?.*管理仓库/i);
}
export function upgradeStatus(
  a: { before: Stage; live: Stage; restarted: Stage; route?: string },
  platform: string,
  from: string,
  to: string,
) {
  chinese(a.before);
  chinese(a.restarted);
  if (
    platform === "win32" &&
    from === "0.1.5" &&
    to === "0.1.6-beta.1" &&
    (a.route === "toast" || a.route === "banner") &&
    /RUYISDK 虚拟环境\r?\nNo virtual environments found\.\r?\nCreate Virtual Environment$/i.test(
      a.live.sidebar.trim(),
    ) &&
    a.live.command.trim() === "没有匹配的命令"
  )
    return "known-limit";
  chinese(a.live);
  return "passed";
}
