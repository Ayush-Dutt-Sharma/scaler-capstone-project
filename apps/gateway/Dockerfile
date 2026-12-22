FROM node:24-slim
WORKDIR /repo
COPY package.json package-lock.json ./
COPY libs/common/package.json libs/common/
COPY apps/gateway/package.json apps/gateway/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci
COPY libs/common libs/common
COPY apps/gateway apps/gateway
RUN npm run build -w apps/gateway
USER node
WORKDIR /repo/apps/gateway
CMD ["node", "dist/main.js"]
