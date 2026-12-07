# docker build --build-arg APP=gateway -t mcphub-gateway .   (APP = gateway | worker)
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
ARG APP=gateway
RUN pnpm --filter "@mcphub/${APP}..." build
RUN pnpm --filter "@mcphub/${APP}" deploy --prod --legacy /out

FROM node:22-slim
WORKDIR /app
COPY --from=build /out .
COPY --from=build /repo/packages/db/drizzle ./node_modules/@mcphub/db/drizzle
ENV NODE_ENV=production
EXPOSE 8787
CMD ["node", "dist/index.js"]
