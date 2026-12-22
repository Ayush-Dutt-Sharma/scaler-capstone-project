FROM node:24-slim
WORKDIR /repo
COPY package.json package-lock.json ./
COPY libs/common/package.json libs/common/
COPY apps/notification/package.json apps/notification/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci
COPY libs/common libs/common
COPY apps/notification apps/notification
RUN npm run build -w apps/notification
USER node
WORKDIR /repo/apps/notification
CMD ["node", "dist/main.js"]
