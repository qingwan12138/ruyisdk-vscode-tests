#!/usr/bin/env bash
set -euo pipefail
mkdir -p reports/p3-frontier
if [[ "$VIDEO" == true ]]; then
  file=reports/p3-frontier/session.mp4
  ffmpeg -hide_banner -loglevel error -nostdin -f x11grab -framerate 3 -video_size 1440x1000 -i "$DISPLAY" -an -vcodec libx264 -preset ultrafast -crf 31 -pix_fmt yuv420p "$file" &
  pid=$!
  finish() {
    if kill -INT "$pid"; then wait "$pid" || [[ "$?" == 255 ]]; fi
    ffprobe -v error -show_entries stream=codec_type,width,height,nb_frames,duration -of json "$file" > reports/p3-frontier/video.json
  }
  trap finish EXIT
fi
node dist/frontier/runner.js "$KEYS"
