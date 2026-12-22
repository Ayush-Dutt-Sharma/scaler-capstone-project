FROM node:24-slim
WORKDIR /repo
COPY package.json package-lock.json ./
COPY libs/common/package.json libs/common/
COPY apps/order/package.json apps/order/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci
COPY libs/common libs/common
COPY apps/order apps/order
RUN npm run build -w apps/order
USER node
WORKDIR /repo/apps/order
CMD ["node", "dist/main.js"]
