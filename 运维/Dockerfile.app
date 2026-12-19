# 仅适用于依赖版本不变或移除依赖的发布，保留上一版公开资源。
ARG BASE_IMAGE=fengqi-admin-app:latest
FROM ${BASE_IMAGE}
USER root
WORKDIR /app
RUN rm -rf /app/server /app/shared /app/previous-assets && mv /app/dist/assets /app/previous-assets && rm -rf /app/dist
COPY --chown=node:node package.json package-lock.json ./
RUN npm prune --omit=dev --ignore-scripts --offline --no-fund --no-audit && npm ls --omit=dev --depth=0 >/dev/null
# prune 会根据容器平台重写锁文件。重新放入 CI 核对过的跨平台原件。
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node server ./server
COPY --chown=node:node shared ./shared
COPY --chown=node:node dist ./dist
ARG REVISION
LABEL org.opencontainers.image.revision=${REVISION}
USER node
