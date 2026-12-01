FROM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci --workspace apps/api

FROM dependencies AS build
COPY apps/api ./apps/api
WORKDIR /app/apps/api
# prisma generate no necesita BD ni secretos (DATABASE_URL no se usa al generar)
RUN /app/node_modules/.bin/prisma generate
RUN /app/node_modules/.bin/tsc -p tsconfig.build.json --incremental false && find dist -name main.js -print && test -f dist/src/main.js

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=build /app/apps/api/dist ./dist
COPY --from=build /app/apps/api/package.json ./package.json
EXPOSE 3000
CMD ["node", "dist/src/main.js"]
