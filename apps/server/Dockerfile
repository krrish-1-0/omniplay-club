FROM node:20-alpine

WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/server/package.json apps/server/package.json

RUN npm install --workspace=@omniplay/shared --workspace=@omniplay/server

COPY packages/shared packages/shared
COPY apps/server apps/server

ENV NODE_ENV=production
ENV PORT=2567

EXPOSE 2567

CMD ["npm", "run", "start", "--workspace=@omniplay/server"]
