FROM node:24-alpine AS build
WORKDIR /app
RUN apk add --no-cache openssl
COPY package*.json ./
RUN npm ci
COPY prisma ./prisma
# generate needs the variable to exist but does not connect
RUN DATABASE_URL=postgresql://unused npx prisma generate
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3002
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s CMD wget -qO- http://127.0.0.1:3002/health || exit 1
# Applies pending migrations first. Prisma takes a database lock, so several replicas can start together.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node --require ./dist/tracing.js dist/server.js"]
