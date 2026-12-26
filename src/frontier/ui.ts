import { cfg, openPackages, stable } from "../pages";
import { Blocked } from "../results";
import { details, cliVersion } from "./catalog";
import assert from "node:assert/strict";
export async function frontUI(id: string, a: any) {
  const t = details(cfg.frontier.key);
  assert.deepEqual(t, cfg.frontier);
  assert.deepEqual(
    [id, cfg.version, cfg.ruyiVersion, cfg.locale, process.platform],
    [t.id, t.version, cliVersion(t.key), t.locale, t.platform],
  );
  if (cfg.setupError) throw new Blocked("前置安装失败 " + cfg.setupError);
  a.origin = { digest: t.digest, key: t.key };
  if (t.key === "S011-article") {
    await openPackages();
    await stable((s) => s.rows.length > 0);
    return (await import("./article.js")).articleUI(a);
  }
  if (t.key === "S017-edge") {
    await openPackages();
    await stable((s) => s.rows.length > 0);
    return (await import("./edge.js")).edgeUI(a);
  }
  if (t.key === "S043-index") {
    await openPackages();
    await stable((s) => s.rows.length > 0);
    return (await import("./index-fault.js")).indexFaultUI(a);
  }
  if (["S024-shell", "S024-diagnostic", "S024-base-diagnostic"].includes(t.key))
    return (await import("./fallback.js")).fallbackUI(a);
  if (t.key === "S053-real") return (await import("./defer.js")).deferUI(a);
  if (["S077-link", "S078-swap"].includes(t.key))
    return (await import("./roots.js")).rootsUI(id, a);
  if (id === "X001") {
    await openPackages();
    await stable((s) => s.rows.length > 0);
    return (await import("./repository.js")).repositoryUI(a);
  }
  if (id === "S001") return (await import("./minimum.js")).upgradeMinimum(a);
  if (id === "S007" || id === "S008")
    return (await import("./menu.js")).menuUI(id, a);
  if (id === "S016" || id === "S019" || id === "S020") {
    await openPackages();
    await stable((s) => s.rows.length > 0);
    return (await import("./news.js")).newsUI(id, a);
  }
  if (id === "S023" || id === "S025")
    return (await import("./build.js")).buildUI(id, a);
  if (id === "S039") return (await import("./duration.js")).durationUI(a);
  if (id === "S037") return (await import("./parallel.js")).parallelUI(a);
  if (id === "S048") {
    const { hoverSettings, verifyHoverSettings } =
      await import("./extract-settings.js");
    a.hoverSettings = hoverSettings(cfg);
    verifyHoverSettings(a.hoverSettings);
  }
  if (["S048", "S049", "S050"].includes(id))
    return (await import("./extract.js")).extractUI(id, a);
  if (id === "S051") return (await import("./versions.js")).versionsUI(a);
  if (id === "S079" && t.key.endsWith("-active"))
    return (await import("./status.js")).statusUI(a);
  if (["S074", "S075", "S077", "S078", "S079", "S081"].includes(id))
    return (await import("./venv.js")).venvUI(id, a);
  throw Error("没有对应的验收步骤 " + id);
}
