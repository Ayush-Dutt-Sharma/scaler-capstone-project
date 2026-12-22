FROM node:24-slim
WORKDIR /repo
COPY package.json package-lock.json ./
COPY libs/common/package.json libs/common/
COPY apps/catalog/package.json apps/catalog/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci
COPY libs/common libs/common
COPY apps/catalog apps/catalog
RUN npm run build -w apps/catalog
USER node
WORKDIR /repo/apps/catalog
CMD ["node", "dist/main.js"]
