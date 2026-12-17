# syntax=docker/dockerfile:1
# The site: a static Next.js build served by nginx, with /api passed to the API container.
FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY . .
ARG NEXT_PUBLIC_SITE_URL=https://craftik.app
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_TELEMETRY_DISABLED=1
RUN pnpm build \
    && node scripts/nginx-headers.mjs public/_headers > headers.conf \
    && rm out/_headers

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY nginx/site.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/headers.conf /etc/nginx/craftik/headers.conf
COPY --from=build /app/out /usr/share/nginx/html
EXPOSE 8080
