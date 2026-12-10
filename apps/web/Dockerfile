FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/web/package.json ./apps/web/package.json

RUN npm install --workspace=@omniplay/shared --workspace=@omniplay/web --include-workspace-root

COPY apps/web ./apps/web

ARG VITE_COLYSEUS_URL=/ws
ENV VITE_COLYSEUS_URL=$VITE_COLYSEUS_URL

RUN npm --workspace=@omniplay/web run build

FROM nginx:1.27-alpine AS runner

COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
