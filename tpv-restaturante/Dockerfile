FROM node:20-alpine AS deps
WORKDIR /app
# Monorepo: el lock vive en la raíz (npm workspaces). Copiamos el root y los
# manifiestos de los workspaces para que npm ci instale todo el árbol.
COPY package.json package-lock.json ./
COPY tpv-restaturante/package.json tpv-restaturante/package.json
COPY packages/core/package.json packages/core/package.json
RUN npm ci --include=dev --ignore-scripts
RUN rm -rf tpv-restaturante && mkdir tpv-restaturante && cp package.json tpv-restaturante/package.json

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY tpv-restaturante/ ./
COPY packages/core ./packages/core
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build --prefix packages/core
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOST=0.0.0.0

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/packages/core ./packages/core
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/server.js ./server.js

COPY --from=builder --chown=nextjs:nodejs /app/drizzle.config.ts ./
COPY --from=builder --chown=nextjs:nodejs /app/db ./db
COPY --from=builder --chown=nextjs:nodejs /app/scripts/docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh

USER nextjs
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
