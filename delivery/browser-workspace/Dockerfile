# SELKIES_BASE must be resolved to a digest by the qualification workflow before delivery.
ARG SELKIES_BASE=ghcr.io/linuxserver/webtop@sha256:fdb7f992a7b755fd9d41181f3a4c7d2da277b124c36f94f3553b753c0c8572ce
FROM ${SELKIES_BASE}
USER root
ARG OXCE_COMMIT=668880bb756852f0734cfe92e438e400080a2f4d
ENV TITLE="OXCE Workshop" \
    SELKIES_MODE=websockets \
    SELKIES_WAYLAND=false \
    SELKIES_USE_CPU=true \
    NO_GAMEPAD=true \
    NO_WEBCAM=true \
    START_DOCKER=false \
    SELKIES_COMMAND_ENABLED=false \
    DISPLAY=:1 \
    XDG_RUNTIME_DIR=/config/.XDG \
    XAUTHORITY=/config/.XDG/Xauthority
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    build-essential cmake ninja-build pkg-config ca-certificates curl \
    libsdl1.2-dev libsdl-image1.2-dev libsdl-gfx1.2-dev libsdl-mixer1.2-dev \
    libyaml-cpp-dev libboost-dev libgl1-mesa-dev golang-go \
    python3 python3-yaml nodejs zip unzip x11-utils xdotool pulseaudio-utils ffmpeg \
    && node --version && npm --version && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /opt/oxce/source /opt/oxce/data \
    && test "$(printf '%s' "$OXCE_COMMIT" | wc -c)" = 40 \
    && printf '%s' "$OXCE_COMMIT" | grep -Eq '^[0-9a-f]{40}$' \
    && curl --fail --location --proto '=https' --tlsv1.2 -o /opt/oxce/corresponding-source.tar.gz "https://github.com/MeridianOXC/OpenXcom/archive/$OXCE_COMMIT.tar.gz" \
    && tar -xzf /opt/oxce/corresponding-source.tar.gz --strip-components=1 -C /opt/oxce/source \
    && cmake -S /opt/oxce/source -B /opt/oxce/build -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_PACKAGE=OFF -DDEV_BUILD=OFF -DOPENXCOM_VERSION_GIT="stock-$OXCE_COMMIT" \
    && cmake --build /opt/oxce/build --parallel 4 \
    && install -m 755 /opt/oxce/build/bin/openxcom /opt/oxce/openxcom \
    && cp -a /opt/oxce/source/bin/common /opt/oxce/source/bin/standard /opt/oxce/data/ \
    && cd /opt/oxce && sha256sum openxcom corresponding-source.tar.gz > binary-source.sha256 \
    && printf '%s\n' "$OXCE_COMMIT" > upstream-commit.txt \
    && rm -rf /opt/oxce/build
COPY delivery/browser-workspace /opt/oxce/workspace-tool
RUN cd /opt/oxce/workspace-tool && go test ./... && go vet ./... \
    && go build -trimpath -o /usr/local/bin/oxce-workspace . \
    && install -m 644 oxce-workshop.desktop /usr/share/applications/oxce-workshop.desktop
RUN bash /opt/oxce/workspace-tool/bundle-products.sh
EXPOSE 3000
