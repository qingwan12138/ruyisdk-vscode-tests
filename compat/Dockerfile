ARG BASE=debian:12
FROM ${BASE}
RUN if [ -f /etc/arch-release ]; then \
      pacman -Syu --noconfirm --needed git unzip xz bzip2 python binutils procps-ng which \
        gtk3 nss libxss mesa libxkbcommon alsa-lib libsecret libnotify xorg-server-xvfb xorg-xauth ttf-dejavu; \
    elif [ -f /etc/debian_version ]; then \
      apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        ca-certificates curl git unzip xz-utils bzip2 python3 python3-venv binutils procps dbus-x11 \
        libgtk-3-0 libnss3 libxss1 libgbm1 libxkbcommon0 libxshmfence1 libasound2 \
        libx11-xcb1 libdrm2 libsecret-1-0 libnotify4 xvfb xauth fonts-dejavu-core passwd; \
    elif [ -f /etc/openEuler-release ] || grep -qi openeuler /etc/os-release; then \
      dnf -y --disablerepo='*' --enablerepo=OS --enablerepo=everything --setopt=max_parallel_downloads=10 --setopt=install_weak_deps=False install \
        ca-certificates curl git git-daemon unzip xz bzip2 tar gzip python3 binutils procps-ng which shadow \
        gtk3 nss libXScrnSaver mesa-libgbm libxkbcommon libxshmfence alsa-lib libdrm libsecret libnotify dejavu-fonts; \
    else \
      for attempt in 1 2 3; do \
      dnf -y install --setopt=install_weak_deps=False \
        ca-certificates git git-daemon unzip xz bzip2 tar gzip python3 binutils procps-ng which shadow-utils \
        gtk3 nss libXScrnSaver mesa-libgbm libxkbcommon libxshmfence alsa-lib libdrm \
        libsecret libnotify xorg-x11-server-Xvfb xorg-x11-xauth dejavu-sans-fonts \
        && (command -v curl || dnf -y install curl) && break; \
      [ "$attempt" -lt 3 ] || exit 1; \
      echo "Retry Fedora dependencies after dnf failure ($attempt/3)"; sleep $((attempt * 15)); \
      done; \
    fi
RUN test -x "$(git --exec-path)/git-daemon"
ARG RUN_UID
RUN useradd -m -o -u "$RUN_UID" -s /bin/bash tester
USER tester
ENV HOME=/home/tester PATH=/opt/node/bin:$PATH LANG=C.UTF-8
WORKDIR /workspace
