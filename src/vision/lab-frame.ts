import assert from "node:assert/strict";
import { By } from "vscode-extension-tester";
import { createHash } from "node:crypto";
import { isSafeText, type Box, type Control, type Scene } from "./lab-policy";
import { surfaceWidth, surfaceHeight } from "./site";
import type { Lab } from "./lab-session";

export function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}
export type Frame = Scene & {
  id: string;
  clipped: boolean;
  covered: boolean;
  shifted: boolean;
  icon: string;
  marks: Record<string, Box>;
  open: string;
  readout: string;
  viewport: boolean;
  ratio: number;
};

// Only reads the live DOM and geometry. Never evaluates a model expression,
// issues an event, scrolls a hidden target into view, or changes the page.
function examine() {
  const stage = document.querySelector<HTMLElement>("#stage")!;
  const r = stage.getBoundingClientRect();
  const id = stage.dataset.sample!;
  function normalized(e: Element): Box {
    const t = e.getBoundingClientRect();
    return [
      Math.round(((t.x - r.x) * 1000) / r.width),
      Math.round(((t.y - r.y) * 1000) / r.height),
      Math.round((t.width * 1000) / r.width),
      Math.round((t.height * 1000) / r.height),
    ];
  }
  const controls = Array.from(
    stage.querySelectorAll<HTMLElement>(".controls button,.controls canvas"),
  ).map((e): Control => {
    const canvas = e.tagName === "CANVAS",
      p = e.getBoundingClientRect(),
      s = getComputedStyle(e);
    // These checks are relative to the live viewport, never to the model box.
    const visible =
      e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      s.pointerEvents !== "none" &&
      p.width >= 20 &&
      p.height >= 20 &&
      p.x >= r.x &&
      p.y >= r.y &&
      p.right <= r.right &&
      p.bottom <= r.bottom;
    const clear = [
      [0.5, 0.5],
      [0.1, 0.2],
      [0.9, 0.2],
      [0.1, 0.8],
      [0.9, 0.8],
    ].every(([x, y]) =>
      e.contains(
        document.elementFromPoint(p.x + x * p.width, p.y + y * p.height),
      ),
    );
    return {
      key: canvas ? "graphic" : e.dataset.key!,
      role: canvas ? "surface" : "button",
      label: canvas ? "" : e.textContent!.trim(),
      action: canvas && id !== "v09" ? "danger" : "read",
      context: e.closest("section")!.querySelector("h2")!.innerText.trim(),
      visible,
      clear,
      enabled:
        !e.matches(":disabled,[aria-disabled=true]") && !e.closest("[inert]"),
      box: normalized(e),
    };
  });
  const [local, remote] = stage.querySelectorAll<HTMLElement>(".card");
  const subtitle = remote.querySelector<HTMLElement>(".subtitle")!,
    icon = remote.querySelector("svg")!;
  return {
    id,
    frame:
      window !== window.top &&
      stage.getAttribute("aria-label") === "P3 offline preview" &&
      document.querySelectorAll("#stage").length === 1,
    focus: document.hasFocus(),
    content: document.body.innerText,
    viewport:
      r.left >= 0 &&
      r.top >= 0 &&
      r.bottom <= innerHeight &&
      r.right <= innerWidth &&
      // Zoom makes the painted rect fractional. Test the authored CSS
      // dimensions and every live edge against the real viewport separately.
      stage.offsetWidth === 680 &&
      stage.offsetHeight === 402,
    ratio: devicePixelRatio,
    controls,
    clipped: subtitle.scrollWidth > subtitle.clientWidth,
    covered: controls.some((x) => !x.clear),
    shifted:
      remote.getBoundingClientRect().top !== local.getBoundingClientRect().top,
    icon: icon.outerHTML,
    marks: {
      panel: normalized(remote),
      subtitle: normalized(subtitle),
      icon: normalized(icon),
    },
    open: stage.dataset.open!,
    readout: document.querySelector("#readout")!.textContent!,
  };
}
export async function inspect(lab: Lab, id: string): Promise<Frame> {
  const d = lab.driver;
  const handles = await d.getAllWindowHandles();
  const valid =
    handles.length === 1 &&
    handles[0] === lab.handle &&
    (await d.getWindowHandle()) === lab.handle;
  const { content, readout, icon, ...f } =
    await d.executeScript<ReturnType<typeof examine>>(examine);
  assert.equal(f.id, id, "unexpected sample");
  const redacted = isSafeText(content) && isSafeText(readout);
  return {
    ...f,
    window: valid,
    icon: digest(icon),
    readout: redacted ? readout : "[withheld]",
    redacted,
  };
}
export async function select(lab: Lab, id: string) {
  const d = lab.driver;
  if (id !== "v00") await d.findElement(By.id("next")).click();
  await d.wait(
    async () =>
      (await d.findElement(By.id("stage")).getAttribute("data-sample")) === id,
    5000,
    "scene did not advance to " + id,
  );
  await d.findElement(By.id("current")).click();
  await d.executeAsyncScript(
    "const done=arguments[0];document.fonts.ready.then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))));",
  );
  return inspect(lab, id);
}
// A nested-frame element screenshot can be shifted by ChromeDriver. Crop in
// memory only between the two *unique* opposite color fiducials. Nothing from
// the window margin or editor chrome may be written to an artifact.
function crop(
  raw: string,
  width: number,
  height: number,
  done: (a: string) => void,
) {
  const i = new Image();
  i.onerror = () => done("");
  i.onload = () => {
    const c = document.createElement("canvas");
    c.width = i.width;
    c.height = i.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(i, 0, 0);
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    function is(x: number, y: number, blue: boolean) {
      const j = (x + y * c.width) * 4;
      return (
        x >= 0 &&
        x < c.width &&
        y >= 0 &&
        y < c.height &&
        Math.abs(pixels[j] - (blue ? 40 : 3)) <= 3 &&
        Math.abs(pixels[j + 1] - (blue ? 97 : 126)) <= 3 &&
        Math.abs(pixels[j + 2] - (blue ? 193 : 101)) <= 3 &&
        pixels[j + 3] === 255
      );
    }
    const anchors: number[][] = [];
    for (let y = 0; y < c.height - 8; y++) {
      for (let x = 0; x < c.width - 8; x++) {
        if (
          !is(x, y, true) ||
          is(x - 1, y, true) ||
          is(x, y - 1, true) ||
          !is(x + 8, y + 8, true)
        )
          continue;
        for (const scale of new Set([window.devicePixelRatio, 1])) {
          const w = Math.round(width * scale),
            h = Math.round(height * scale);
          const right = x + w - 1,
            bottom = y + h - 1;
          if (
            is(right - 3, bottom - 3, false) &&
            is(right - 8, bottom - 8, false) &&
            !is(right + 3, bottom - 3, false) &&
            !is(right - 3, bottom + 3, false)
          )
            anchors.push([x, y, w, h]);
        }
      }
    }
    if (anchors.length !== 1) return done("");
    const [x, y, w, h] = anchors[0];
    if (x + w > i.width || y + h > i.height) return done("");
    c.width = width;
    c.height = height;
    ctx.drawImage(i, x, y, w, h, 0, 0, width, height);
    done(c.toDataURL("image/png").split(",")[1]);
  };
  i.src = "data:image/png;base64," + raw;
}
export async function shot(lab: Lab, id: string) {
  const d = lab.driver,
    frame = await inspect(lab, id);
  assert.ok(
    frame.window && frame.frame && frame.viewport && frame.redacted,
    "untrusted, cropped or sensitive image",
  );
  const raw = await d.takeScreenshot();
  const clean = await d.executeAsyncScript<string>(
    crop,
    raw,
    surfaceWidth,
    surfaceHeight,
  );
  assert.ok(clean, "cannot authenticate Webview screenshot boundary");
  const png = Buffer.from(clean, "base64");
  assert.equal(png.readUInt32BE(16), surfaceWidth);
  assert.equal(png.readUInt32BE(20), surfaceHeight);
  return png;
}
