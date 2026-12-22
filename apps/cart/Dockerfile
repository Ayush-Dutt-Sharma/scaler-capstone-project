FROM node:24-slim
WORKDIR /repo
COPY package.json package-lock.json ./
COPY libs/common/package.json libs/common/
COPY apps/cart/package.json apps/cart/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci
COPY libs/common libs/common
COPY apps/cart apps/cart
RUN npm run build -w apps/cart
USER node
WORKDIR /repo/apps/cart
CMD ["node", "dist/main.js"]
