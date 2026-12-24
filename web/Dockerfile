# Built from the repo root, where the workspace lockfile is.
FROM node:24.20.0-alpine AS base
WORKDIR /app
COPY package.json yarn.lock ./
COPY web/package.json web/

FROM base AS build
RUN yarn install --frozen-lockfile
COPY web web
RUN yarn --cwd web build

FROM base AS runtime
ENV NODE_ENV=production
RUN yarn install --frozen-lockfile --production && yarn cache clean
COPY --from=build /app/web/build web/build
USER node
WORKDIR /app/web
EXPOSE 3000
CMD ["yarn", "start"]
