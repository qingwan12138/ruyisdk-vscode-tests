import { once } from "node:events";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Snapshot } from "./content-host-judge";

// Called only on the ephemeral test-electron workbench. This function has
// no input from a message, a page, or the model and does not modify the DOM.
export function visibleNotices() {
  function visible(e: HTMLElement) {
    const r = e.getBoundingClientRect();
    const top = document.elementFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2,
    );
    return (
      e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      r.width > 0 &&
      r.height > 0 &&
      r.left >= 0 &&
      r.top >= 0 &&
      r.right <= innerWidth &&
      r.bottom <= innerHeight &&
      e.contains(top) &&
      e.scrollHeight <= e.clientHeight + 1 &&
      e.scrollWidth <= e.clientWidth + 1
    );
  }
  const texts = (sel: string) =>
    Array.from(document.querySelectorAll<HTMLElement>(sel))
      .filter(visible)
      .map((x) => x.innerText.trim());
  return {
    marker:
      texts(".statusbar-item .statusbar-item-label").find((s) =>
        s.startsWith("S018 "),
      ) ?? "",
    messages: texts(".notifications-toasts .notification-list-item-message"),
  };
}

export async function workbench(out: string, port: number) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("宿主调试端口无效");
  const origin = "127.0.0.1:" + port;
  const response = await fetch("http://" + origin + "/json/list", {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("无法定位测试窗口");
  const pages = (
    (await response.json()) as { type: string; url: string; id: string }[]
  ).filter(
    (x) =>
      x.type === "page" &&
      /^vscode-file:\/\/vscode-app\/.*\/workbench(?:\.[-a-z]+)?\.html(?:\?|$)/i.test(
        x.url,
      ),
  );
  if (pages.length !== 1 || !/^[A-F0-9-]+$/i.test(pages[0].id))
    throw Error("未能确认唯一测试宿主");
  const selenium = createRequire(require.resolve("selenium-webdriver"));
  const Socket = selenium("ws") as typeof import("ws");
  const { CdpConnection } = selenium("./devtools/CDPConnection");
  const socket = new Socket(
    "ws://" + origin + "/devtools/page/" + pages[0].id,
    { handshakeTimeout: 5000 },
  );
  await once(socket, "open");
  const cdp = new CdpConnection(socket);
  async function observe(): Promise<Pick<Snapshot, "marker" | "messages">> {
    const reply = await cdp.send("Runtime.evaluate", {
      expression: "(" + visibleNotices.toString() + ")()",
      returnByValue: true,
    });
    if (!reply.result?.result?.value) throw Error("通知可见性读取失败");
    return reply.result.result.value;
  }

  async function capture(
    file: string,
    marker: string,
    expectToast: boolean,
  ): Promise<Snapshot> {
    const until = Date.now() + 5500;
    let state = await observe();
    while (
      Date.now() < until &&
      (state.marker !== marker || state.messages.length > 0 !== expectToast)
    ) {
      await delay(120);
      state = await observe();
    }
    // Never take a screenshot from another window, even when the UI is slow.
    if (state.marker !== marker) throw Error("测试窗口标记缺失，拒绝截图");
    await delay(220);
    const before = await observe();
    if (before.marker !== marker) throw Error("测试窗口标记改变");
    const reply = await cdp.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    const png = Buffer.from(reply.result.data, "base64");
    if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
      throw Error("非 PNG 截图");
    writeFileSync(join(out, file), png);
    const after = await observe();
    if (
      before.marker !== after.marker ||
      JSON.stringify(before.messages) !== JSON.stringify(after.messages)
    )
      throw Error("截图期间通知或宿主标记改变，保留截图待查 " + file);
    return {
      ...before,
      file,
      sha256: createHash("sha256").update(png).digest("hex"),
    };
  }
  return { capture, close: () => socket.close() };
}
