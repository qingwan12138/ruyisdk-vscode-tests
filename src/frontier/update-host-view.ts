import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  target,
  type Emit,
  type NativeState,
  type Phase,
  type Point,
} from "./update-host-proof";

// Read-only projection of the actual workbench. An offscreen, covered or
// disabled element cannot be used as a pointer target. Never invoke DOM click.
function readNative(): NativeState {
  const visible = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return (
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      r.width > 0 &&
      r.height > 0 &&
      r.left >= 0 &&
      r.top >= 0 &&
      r.right <= innerWidth + 0.5 &&
      r.bottom <= innerHeight + 0.5 &&
      el.contains(
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      )
    );
  };
  const normal = (s: string) => s.replace(/\s+/g, " ").trim();
  const content = (e: HTMLElement) => normal(e.innerText);
  const point = (el: HTMLElement, text = content(el)) => {
    const r = el.getBoundingClientRect();
    return {
      text,
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  };
  const all = (selector: string, parent: ParentNode = document) =>
    Array.from(parent.querySelectorAll<HTMLElement>(selector)).filter(visible);
  const bars = all(".statusbar-item .statusbar-item-label");
  const marker = bars.map(content).find((s) => s.startsWith("S053 ")) ?? "";
  const enabled = (e: HTMLElement) =>
    e.getAttribute("aria-disabled") !== "true" &&
    !e.classList.contains("disabled");
  const notices = all(".notifications-toasts .notification-list-item-message")
    .map((body) => {
      const row = body.closest(".notification-list-item");
      return {
        message: content(body),
        buttons: row
          ? all(".monaco-button", row)
              .filter(enabled)
              .map((el) => point(el))
          : [],
      };
    })
    .filter((r) => /Ruyi/i.test(r.message));
  const input = all(".quick-input-widget input[placeholder]")[0];
  const picker = input
    ? {
        placeholder: input.getAttribute("placeholder") ?? "",
        items: all(".quick-input-widget .monaco-list-row")
          .filter(enabled)
          .map((row) => {
            const label = row.querySelector<HTMLElement>(".label-name");
            const description =
              row.querySelector<HTMLElement>(".label-description");
            return {
              ...point(row, label ? content(label) : ""),
              description:
                description && visible(description) ? content(description) : "",
            };
          }),
      }
    : null;
  return {
    marker,
    bars: bars
      .filter((el) => enabled(el) && content(el).startsWith("Ruyi "))
      .map((el) => point(el)),
    notices,
    picker,
  };
}

export async function nativeWindow(
  out: string,
  port: number,
  marker: string,
  emit: Emit,
) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("无效调试端口");
  const address = "127.0.0.1:" + port;
  const reply = await fetch("http://" + address + "/json/list", {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!reply.ok) throw Error("无法定位受控测试窗口");
  const pages = (
    (await reply.json()) as { type: string; id: string; url: string }[]
  ).filter(
    (p) =>
      p.type === "page" &&
      /^vscode-file:\/\/vscode-app\/.*\/workbench(?:\.[-a-z]+)?\.html(?:\?|$)/i.test(
        p.url,
      ),
  );
  if (pages.length !== 1 || !/^[A-F0-9-]+$/i.test(pages[0].id))
    throw Error("测试窗口不是唯一");
  const selenium = createRequire(require.resolve("selenium-webdriver"));
  const Socket = selenium("ws") as typeof import("ws");
  const { CdpConnection } = selenium("./devtools/CDPConnection");
  const socket = new Socket(
    "ws://" + address + "/devtools/page/" + pages[0].id,
    { handshakeTimeout: 5000 },
  );
  await once(socket, "open");
  const cdp = new CdpConnection(socket);
  async function read(): Promise<NativeState> {
    const response = await cdp.send("Runtime.evaluate", {
      expression: "(" + readNative.toString() + ")()",
      returnByValue: true,
    });
    const state = response.result?.result?.value;
    if (!state) throw Error("无法读取工作台可见控件");
    return state;
  }
  async function wait(
    predicate: (view: NativeState) => boolean,
    stage: string,
  ) {
    const deadline = Date.now() + 9500;
    let last: NativeState | undefined;
    while (Date.now() < deadline) {
      const state = await read();
      if (state.marker === marker) {
        last = state;
        if (predicate(state)) {
          await delay(230);
          const again = await read();
          if (
            again.marker === marker &&
            predicate(again) &&
            JSON.stringify(again) === JSON.stringify(state)
          )
            return again;
        }
      }
      await delay(110);
    }
    if (last) emit("unsettled", { stage, last });
    throw Error(stage + " 未等到本次宿主稳定可见的控件");
  }
  async function capture(
    stage: Phase,
    predicate: (view: NativeState) => boolean,
  ) {
    const view = await wait(predicate, stage);
    const response = await cdp.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    const png = Buffer.from(response.result.data, "base64");
    if (
      png.length < 1500 ||
      png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
    )
      throw Error("非有效工作台截图");
    const file = stage + ".png";
    writeFileSync(join(out, file), png, { flag: "wx" });
    const receipt = {
      stage,
      file,
      view,
      at: Date.now(),
      sha256: createHash("sha256").update(png).digest("hex"),
    };
    emit("screenshot", receipt);
    const after = await read();
    if (JSON.stringify(after) !== JSON.stringify(view))
      throw Error(stage + " 截图期间界面变化");
    return receipt;
  }
  async function click(stage: Phase, expected: Point) {
    // Hit-test the specific label again after moving, before pressing. No
    // coordinate fallback, arbitrary command, synthetic answer or hidden node.
    const { x, y } = expected;
    const send = async (type: string) => {
      const event = {
        x,
        y,
        type,
        ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }),
      };
      const response = await cdp.send("Input.dispatchMouseEvent", event);
      if (response.error) throw Error("无法发送经核对的鼠标动作");
    };
    const lock = async () => {
      const current = await read();
      if (current.marker !== marker) throw Error("测试窗口标识变化");
      assert.deepEqual(
        target(stage, current),
        expected,
        "控件位置或文字变化，停止点击",
      );
    };
    await lock();
    await send("mouseMoved");
    await lock();
    emit("click", stage);
    await send("mousePressed");
    await send("mouseReleased");
  }
  return { wait, capture, click, close: () => socket.close() };
}
