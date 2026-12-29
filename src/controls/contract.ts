import assert from "node:assert/strict";
export const controls: Record<string, string> = {
  S064: "按主机可用性、多个必要特性筛选同名版本，核对实际选择器",
  S065: "区分空索引与无当前主机二进制，恢复后重新选择",
  S066: "不匹配时指明配置与缺失的特性，兼容路径可恢复",
  S067: "增选、筛选、反向切换同名版本，检查 CLI 收到的参数",
  S068: "批量选中后去重，取消或空选不会创建，下一次不继承",
  S069: "配置查询异常后有可追溯到原始原因的详情，恢复后可重新选择",
  S070: "工具链查询失败的原因在界面可见，不能误报空列表，恢复可用",
  S071: "模拟器查询失败保留诊断，恢复后可选择模拟器",
  S072: "系统根目录查询失败保留诊断，恢复后可选择其他选项",
  S073: "创建失败不会误报成功，旧通知未处理时可重新操作，详情仍对应原目标",
};
// A language variant is a second observation of the same case, not a new case.
export const bilingualControls = ["S065", "S066"];
export function wizardLanguage(id?: string, value?: string) {
  if (value === undefined) return "en";
  if (bilingualControls.some((k) => id === "P3-" + k) && value === "zh-cn")
    return value;
  throw Error("只有受控 P3-S065 和 P3-S066 支持中文变体");
}
export const prompts = {
  en: {
    command: "RuyiSDK: Create a New Venv",
    profile: "Select a profile",
    tools: "one or more toolchains",
    installed: "Installed",
    none: "No toolchains are available on the current host.",
    mismatch:
      'No toolchains provide required quirks for the selected profile "generic" are available for current host.',
  },
  "zh-cn": {
    command: "RuyiSDK: 创建新的虚拟环境",
    profile: "为新虚拟环境选择一个配置文件",
    tools: "为新虚拟环境选择一个或多个工具链",
    installed: "已安装",
    none: "当前主机没有可用的工具链。",
    mismatch: '当前主机上没有工具链提供配置文件 "generic" 所需的 quirks。',
  },
};
export function identifyControl(
  mode: string,
  opts: {
    backend: string;
    case?: string;
    version?: string;
    module?: string;
    vsix?: string;
    commit?: string;
  },
  conflict: boolean,
) {
  if (!opts.case?.startsWith("P3-S")) return;
  const key = opts.case.slice(3);
  if (
    (!Object.hasOwn(controls, key) && key !== "S043") ||
    mode !== "ui" ||
    conflict ||
    opts.backend !== "fixture" ||
    opts.version !== "0.1.9-beta.1" ||
    opts.module ||
    opts.commit ||
    opts.vsix
  )
    throw Error("增量受控输入仅支持目标 VSIX、单项 UI 和独立 fixture");
  return {
    id: opts.case,
    ...(key === "S043"
      ? {
          steps: [
            "搜索已知不匹配项",
            "让刷新后的 list 失败",
            "恢复索引并核对原搜索",
          ],
          checks: "区分无结果与加载失败，恢复后显示新包",
        }
      : {
          steps: ["打开真实创建向导", "核对控件、通知及模拟命令记录"],
          checks: controls[key],
        }),
  };
}
export function validateQueryFailure(
  id: string,
  message: string,
  details: string,
) {
  assert.doesNotMatch(message, /No toolchains|available on the current host/i);
  if (id === "S070") {
    // VS Code itself can display the error thrown by the registered command.
    // A generic failure or an error found only in the run log is insufficient.
    assert.match(
      message + "\n" + details,
      /Failed to get toolchains:\s*P3_QUERY_TOOLCHAIN/,
    );
    return;
  }
  assert.equal(message, "Failed to create venv");
  const pattern: Record<string, RegExp> = {
    S069: /Ruyi failed to list virtual environment profiles:\s*P3_QUERY_PROFILE/,
    S071: /Failed to get emulators:\s*P3_QUERY_EMULATOR/,
    S072: /Failed to get sysroot packages:[\s\S]*P3_QUERY_SYSROOT/,
    S073: /P3_CREATE_FAILURE.*p3-first/,
  };
  assert.match(details, pattern[id]);
}
export function validateSelection(args: string[]) {
  assert.ok(["venv", "generic", "./p3-venv"].every((s) => args.includes(s)));
  const specs = args.flatMap((key, i) =>
    key === "--toolchain" ? [args[i + 1]] : [],
  );
  assert.deepEqual(specs.sort(), ["gnu(==1.0.0)", "llvm(==7.0.0)"]);
}

// Chromium may join adjacent label and description nodes with no whitespace.
export function visibleVersion(label: string) {
  const m = /^(gnu|llvm|clang|partial)\s*v(\d+\.0\.0)(?=\s|$)/.exec(label);
  if (!m) throw Error("无法区分界面名称与版本 " + label);
  return m[1] + "@" + m[2];
}

export function judgeIndex(o: {
  empty: string;
  failed: string;
  recovered: string;
  rows: string[];
}) {
  assert.equal(o.empty, "Searching 'Forge': No results found.");
  assert.equal(o.recovered, "Searching 'Forge'");
  assert.deepEqual(o.rows, ["toolchain", "raven-forge-17"]);
  assert.equal(
    o.failed,
    "Failed to load packages.",
    "刷新后的 list 明确失败，不能将旧索引中的未命中报告为无结果",
  );
}
