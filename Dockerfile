FROM node:20-slim AS base
WORKDIR /app

# ---- Server Build ----
FROM base AS server-build
COPY server/package*.json ./server/
RUN cd server && npm ci
COPY server/ ./server/
RUN cd server && npx prisma generate && npx tsc

# ---- Client Build ----
FROM base AS client-build
COPY client/package*.json ./client/
RUN cd client && npm ci
COPY client/ ./client/
RUN cd client && npm run build

# ---- Production ----
FROM base AS production
ENV NODE_ENV=production

# Copy server build
COPY --from=server-build /app/server/dist ./server/dist
COPY --from=server-build /app/server/node_modules ./server/node_modules
COPY --from=server-build /app/server/package.json ./server/
COPY --from=server-build /app/server/prisma ./server/prisma

# Copy client build into server static directory
COPY --from=client-build /app/client/dist ./server/public

EXPOSE 3001

# Run Prisma migrations and start server
CMD ["sh", "-c", "cd server && npx prisma migrate deploy && node dist/index.js"]
