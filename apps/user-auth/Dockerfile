FROM node:24-slim
WORKDIR /repo
COPY package.json package-lock.json ./
COPY libs/common/package.json libs/common/
COPY apps/user-auth/package.json apps/user-auth/
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci
COPY libs/common libs/common
COPY apps/user-auth apps/user-auth
RUN npm run build -w apps/user-auth
USER node
WORKDIR /repo/apps/user-auth
CMD ["node", "dist/main.js"]
