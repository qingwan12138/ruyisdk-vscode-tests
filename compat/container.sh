#!/usr/bin/env bash
set -euo pipefail
extra=()
if [[ "$DISTRO" == openeuler-* ]]; then
  # Xauth local cookies are scoped to the hostname. Share only the X socket and cookie.
  extra=(--hostname "$(hostname)" -e DISPLAY -e XAUTHORITY=/tmp/test.xauth
    -v "$XAUTHORITY:/tmp/test.xauth:ro" -v /tmp/.X11-unix:/tmp/.X11-unix:ro)
fi
docker run --rm --init --shm-size=1g -v "$PWD:/workspace" \
  -v "$(dirname "$(dirname "$(which node)")"):/opt/node:ro" \
  -e DISTRO -e RUYI_SOURCE -e VERSION -e RUYI -e PROFILE -e CASE_ID -e TRIALS -e GITHUB_RUN_ID -e GITHUB_SHA \
  "${extra[@]}" compat bash compat/run.sh
