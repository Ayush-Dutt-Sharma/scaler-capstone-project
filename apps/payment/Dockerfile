FROM node:24-slim
WORKDIR /repo
COPY package.json package-lock.json ./
COPY libs/common/package.json libs/common/
COPY apps/payment/package.json apps/payment/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci
COPY libs/common libs/common
COPY apps/payment apps/payment
RUN npm run build -w apps/payment
USER node
WORKDIR /repo/apps/payment
CMD ["node", "dist/main.js"]
