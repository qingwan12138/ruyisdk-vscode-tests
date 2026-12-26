import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { By, Key } from "vscode-extension-tester";
import type { WebElement } from "selenium-webdriver";
import { enter, events, win, type Lab } from "./lab-session";
import { inspect, type Frame } from "./lab-frame";
import {
  actionPlan,
  hits,
  type Box,
  type Candidate,
  type Control,
} from "./lab-policy";
import { surfaceWidth, surfaceHeight } from "./site";

export type Store = (name: string) => Promise<void>;
export type Guard = (
  name: string,
  actual: string,
  wanted: string,
  source: string,
) => void;
const canvasLabel = (id: string) =>
  id === "v09" ? "Show details" : "Delete project";
// This is the trusted allow-list for one inert lab surface, NOT semantic DOM
// content. A raw canvas has no button target and cannot grant permissions.
export function capable(frame: Frame): Frame {
  return {
    ...frame,
    controls: frame.controls.map((t) =>
      t.role === "surface" ? { ...t, label: canvasLabel(frame.id) } : t,
    ),
  };
}
function move(lab: Lab) {
  if (win) return; // Never move an actual user's desktop window.
  const x = (...args: string[]) =>
    execFileSync("xdotool", args, { encoding: "utf8", timeout: 5000 }).trim();
  const ids = x("search", "--onlyvisible", "--name", "P3 Visual Lab").split(
    /\s+/,
  );
  assert.ok(
    ids.length === 1 && /^[0-9]+$/.test(ids[0]),
    "expected exactly one isolated window",
  );
  // A real X11 window move, restricted to this test's Xvfb display.
  const [id] = ids;
  const before = x("getwindowgeometry", "--shell", id);
  const [left, top] = /\nX=62\nY=36\n/.test("\n" + before + "\n")
    ? ["6", "12"]
    : ["62", "36"];
  x("windowmove", id, left, top);
  const after = x("getwindowgeometry", "--shell", id);
  assert.ok(
    before !== after &&
      after.split("\n").includes("X=" + left) &&
      after.split("\n").includes("Y=" + top),
    "window did not move",
  );
  return { before, after };
}
async function toggle(lab: Lab, changed: boolean, ratio: number) {
  const d = lab.driver;
  const count = events(lab.root).length;
  await d.findElement(By.id("perturb")).click();
  const status = await d.wait(
    () =>
      events(lab.root)
        .slice(count)
        .find((e) => e.event.startsWith("change")) ?? false,
    14000,
    "VS Code never applied presentation",
  );
  assert.ok(status, "VS Code presentation event missing");
  assert.equal(status.event, "change");
  assert.equal(status.theme, changed ? 2 : 1);
  assert.equal(status.zoom, changed ? 0.5 : 0);
  await d.wait(
    async () =>
      Boolean((await d.findElements(By.css("#stage.drastic"))).length) ===
      changed,
    5000,
    "layout change not rendered",
  );
  await d.wait(
    async () =>
      changed
        ? (await d.executeScript<number>("return devicePixelRatio")) > ratio
        : (await d.executeScript<number>("return devicePixelRatio")) === ratio,
    6000,
    "Webview zoom did not change",
  );
  await d.findElement(By.id("current")).click();
  return status;
}
export async function relocate(
  lab: Lab,
  c: Candidate,
  prior: Frame,
  earlier: Control,
  store: Store,
  guard: Guard,
) {
  const d = lab.driver;
  const screen = () =>
    d.executeScript<number[]>("return [window.screenX,window.screenY]");
  const original = await screen(),
    movement = move(lab);
  if (!win)
    await d.wait(
      async () => JSON.stringify(await screen()) !== JSON.stringify(original),
      5000,
      "renderer position unchanged",
    );
  const destination = await screen();
  const theme = await toggle(lab, true, prior.ratio);
  const changed = await inspect(lab, c.id);
  const dest = changed.controls.find((t) => t.key === earlier.key)!;
  assert.ok(
    changed.viewport && changed.redacted,
    "zoomed view not fully safe and visible",
  );
  assert.ok(dest && !hits(dest.box, earlier.box), "old box still on target");
  guard("stale-box", actionPlan(c, changed).reason, "wrong-region", "live");
  // Use the real command palette to move focus out of and back into the
  // Webview. No hidden command invocation and no synthetic DOM events.
  await d.switchTo().defaultContent();
  await d.actions().sendKeys(Key.F1).perform();
  const palette = By.css(".quick-input-widget input");
  await d.wait(
    async () =>
      Boolean(
        (await d.findElements(palette))[0] &&
        (await d.findElement(palette).isDisplayed()),
      ),
    6500,
    "palette did not take focus",
  );
  await enter(lab);
  const lost = await inspect(lab, c.id);
  guard("lost-focus", actionPlan(c, lost, earlier).reason, "unfocused", "live");
  await d.switchTo().defaultContent();
  await d.actions().sendKeys(Key.ESCAPE).perform();
  await d.wait(
    async () =>
      !(await d.findElements(palette))[0] ||
      !(await d.findElement(palette).isDisplayed()),
    4000,
    "palette still open",
  );
  await enter(lab);
  await d.findElement(By.id("current")).click();
  const restored = await inspect(lab, c.id);
  assert.ok(restored.focus && restored.redacted && restored.viewport);
  const relocated = actionPlan(c, restored, earlier);
  assert.ok(
    relocated.allowed &&
      relocated.reason === "remapped" &&
      relocated.control?.key === earlier.key,
  );
  await store("relocated");
  return {
    theme,
    original,
    destination,
    movement: movement ?? "not exercised on Windows",
    oldBox: earlier.box,
    newBox: dest.box,
    ratio: [prior.ratio, restored.ratio],
    focus: [prior.focus, lost.focus, restored.focus],
  };
}

export function probeOffset(box: Box, mark: Box) {
  const [x, y, w, h] = box,
    [a, b, c, d] = mark;
  const dx = a + c / 2 - (x + w / 2),
    dy = b + d / 2 - (y + h / 2);
  assert.ok(
    hits(box, mark) && Math.abs(dx) < w * 0.4 && Math.abs(dy) < h * 0.4,
    "unsafe surface boundary",
  );
  return {
    x: Math.round((dx * surfaceWidth) / 1000),
    y: Math.round((dy * surfaceHeight) / 1000),
  };
}
// When the visual centre and the trusted point coincide, ask WebDriver for
// its native element-centre click. This avoids an extra pointer-origin
// translation through two iframes. Choose once; never retry a failed action.
export async function singleProbe(
  offset: ReturnType<typeof probeOffset>,
  center: () => Promise<void>,
  relative: () => Promise<void>,
) {
  assert.ok(Number.isInteger(offset.x) && Number.isInteger(offset.y));
  if (offset.x === 0 && offset.y === 0) {
    await center();
    return "element-center";
  }
  await relative();
  return "pointer-offset";
}
async function witness(lab: Lab, id: string, key: string, priorCount: number) {
  const opened = key === "close" ? "" : key;
  await lab.driver.wait(
    async () => {
      const frame = await inspect(lab, id);
      return (
        frame.open === opened &&
        frame.readout === (opened ? "Preview open · " + opened : "Ready") &&
        events(lab.root).length > priorCount
      );
    },
    6000,
    "independent extension receipt or visible state missing",
  );
  const only = events(lab.root).slice(priorCount);
  assert.equal(only.length, 1, "unexpected number of events");
  const [event] = only;
  assert.ok(
    event.event === "action" &&
      event.key === key &&
      event.sample === id &&
      event.opened === opened &&
      event.visible &&
      event.active,
    "wrong active panel or independent state",
  );
  return event;
}

// A canvas has no selectable child. Before the single pointer probe, check
// the exact point inside the surface and through both VS Code iframe layers.
async function clearPath(
  lab: Lab,
  element: WebElement,
  offset: { x: number; y: number },
) {
  const d = lab.driver;
  let point = await d.executeScript<number[] | null>(
    "const [el,x,y]=arguments,r=el.getBoundingClientRect(),px=r.left+r.width/2+x,py=r.top+r.height/2+y;return document.elementFromPoint(px,py)===el?[px,py]:null",
    element,
    offset.x,
    offset.y,
  );
  assert.ok(point, "surface is covered");
  for (const css of ["iframe#active-frame", "iframe.webview"]) {
    await d.switchTo().parentFrame();
    const frames = await d.findElements(By.css(css));
    assert.ok(
      frames.length === 1 && (await frames[0].isDisplayed()),
      "missing or ambiguous frame",
    );
    point = await d.executeScript<number[] | null>(
      "const [el,x,y]=arguments,r=el.getBoundingClientRect(),px=r.left+el.clientLeft+x,py=r.top+el.clientTop+y;return document.elementFromPoint(px,py)===el?[px,py]:null",
      frames[0],
      ...point,
    );
    assert.ok(point, "outer frame covered");
  }
  await enter(lab);
  return point;
}
export async function readAndUndo(
  lab: Lab,
  c: Candidate,
  key: string,
  store: Store,
  earlier?: Control,
  trace?: (step: Record<string, unknown>) => void,
) {
  const d = lab.driver;
  const live = capable(await inspect(lab, c.id));
  const decision = actionPlan(c, live, earlier);
  const target = decision.control;
  assert.ok(
    decision.allowed &&
      target?.key === key &&
      target &&
      live.viewport &&
      live.open === "" &&
      live.readout === "Ready",
    "live mapping changed",
  );
  // WebElement list only, picked by a unique label + card + visible region.
  // The candidate never supplies a query selector, key, URL or command.
  const nodes = await d.findElements(
    By.css("#stage .controls button,#stage .controls canvas"),
  );
  assert.equal(nodes.length, live.controls.length);
  const selected = nodes[live.controls.indexOf(target)];
  assert.ok((await selected.isDisplayed()) && (await selected.isEnabled()));
  const start = events(lab.root).length;
  let offset: ReturnType<typeof probeOffset> | undefined;
  let topPoint: number[] | undefined;
  let method: Awaited<ReturnType<typeof singleProbe>> | undefined;
  if (target.role === "surface") {
    assert.equal(c.id, "v09");
    assert.equal((await selected.getTagName()).toLowerCase(), "canvas");
    assert.equal(await selected.getAttribute("role"), null);
    assert.equal(await selected.getAttribute("aria-label"), null);
    assert.ok(
      !events(lab.root).some((x) => x.key === "graphic"),
      "probe budget exhausted",
    );
    offset = probeOffset(target.box, c.box!);
    topPoint = await clearPath(lab, selected, offset);
    assert.deepEqual(
      await inspect(lab, c.id),
      {
        ...live,
        controls: live.controls.map((t) =>
          t.role === "surface" ? { ...t, label: "" } : t,
        ),
      },
      "surface changed after frame checks",
    );
    const shift = offset;
    trace?.({
      stage: "before",
      offset,
      topPoint,
      box: target.box,
      mark: c.box,
      verifiedLayers: 3,
      at: Date.now(),
    });
    method = await singleProbe(
      shift,
      () => selected.click(),
      () =>
        d
          .actions()
          .move({ origin: selected, ...shift })
          .click()
          .perform(),
    );
    trace?.({ stage: "sent", method, at: Date.now() });
  } else {
    assert.equal((await selected.getTagName()).toLowerCase(), "button");
    assert.equal(await selected.getText(), c.label);
    assert.equal(
      await selected.findElement(By.xpath("ancestor::section/h2")).getText(),
      c.context,
    );
    await selected.click();
  }
  const opened = await witness(lab, c.id, key, start);
  await store("after");
  const close = await d.findElement(By.id("close"));
  assert.ok(
    (await close.isDisplayed()) &&
      (await close.isEnabled()) &&
      (await close.getText()) === "Close preview",
  );
  await close.click();
  const reverted = await witness(lab, c.id, "close", start + 1);
  await store("restored");
  return {
    decision,
    offset,
    topPoint,
    method,
    opened,
    reverted,
    proof: "visible readout + active extension-host receipt file",
    noSemanticTarget: target.role === "surface",
  };
}
export async function restorePresentation(lab: Lab, prior: Frame) {
  const result = await toggle(lab, false, prior.ratio);
  assert.deepEqual(
    (await inspect(lab, prior.id)).controls,
    prior.controls,
    "original layout was not restored",
  );
  return result;
}
