import { execFileSync, spawn } from "node:child_process";
import { join } from "node:path";
import { hash } from "../target";
import { Blocked } from "../results";
import type { Video } from "./proof";

// Record only the disposable Xvfb display used by this single case. Start before
// opening the wizard, finish after the request or failure, never record audio.
export async function recordPicker(out: string) {
  const display = process.env.DISPLAY;
  if (
    process.platform !== "linux" ||
    !display ||
    !/^:\d+(\.0)?$/.test(display) ||
    process.env.GITHUB_ACTIONS !== "true"
  )
    throw new Blocked("S067 只允许在 Actions 的独立 Xvfb 中录屏");
  const file = join(out, "S067-selection.mp4");
  const proc = spawn(
    "ffmpeg",
    [
      "-nostdin",
      "-n",
      "-loglevel",
      "error",
      "-f",
      "x11grab",
      "-video_size",
      "1440x1000",
      "-framerate",
      "6",
      "-i",
      display,
      "-an",
      "-vcodec",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-t",
      "205",
      "-progress",
      "pipe:1",
      file,
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let error: Error | undefined;
  proc.on("error", (e) => {
    error = e;
  });
  const ended = new Promise<number | null>((resolve) =>
    proc.once("close", resolve),
  );
  const start = await new Promise<number>((resolve, reject) => {
    const onError = () => {
      proc.kill();
      reject(new Blocked("Xvfb 录屏未启动 " + String(error ?? "")));
    };
    const timer = setTimeout(onError, 10000);
    proc.stdout.once("data", () => {
      clearTimeout(timer);
      resolve(Date.now());
    });
    ended.then(() => {
      clearTimeout(timer);
      reject(new Blocked("录屏进程提前退出 " + String(error ?? "")));
    });
    proc.stdout.resume();
  });
  return async (): Promise<Video> => {
    const stop = Date.now();
    if (!proc.kill("SIGINT")) throw new Blocked("选择过程中录屏中断");
    const timer = setTimeout(() => proc.kill("SIGKILL"), 10000);
    const code = await ended;
    clearTimeout(timer);
    if (error || (code !== 255 && code !== 0))
      throw new Blocked("无法保存选择录屏 " + String(error ?? code));
    const info = JSON.parse(
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-select_streams",
          "v:0",
          "-count_frames",
          "-show_entries",
          "stream=width,height,nb_read_frames,duration",
          "-of",
          "json",
          file,
        ],
        { encoding: "utf8", timeout: 20000 },
      ),
    ).streams[0];
    return {
      start,
      stop,
      width: info.width,
      height: info.height,
      frames: Number(info.nb_read_frames),
      seconds: Number(info.duration),
      sha256: hash(file),
    };
  };
}
