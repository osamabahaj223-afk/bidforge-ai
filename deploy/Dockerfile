FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV STORAGE_ROOT=/app/storage
ENV ARABIC_FONT_PATH=/usr/share/fonts/noto/NotoSansArabic-Regular.ttf

# Install Arabic + Latin TrueType fonts for PDFKit Arabic RTL rendering inside container
RUN apk add --no-cache fontconfig font-noto-arabic ttf-dejavu \
  && fc-cache -f

RUN addgroup -g 1001 -S nodejs \
  && adduser -S nextjs -u 1001 -G nodejs \
  && mkdir -p /app/storage /app/data \
  && chown -R nextjs:nodejs /app/storage /app/data

COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/migrations ./migrations

USER nextjs
EXPOSE 3000
CMD ["npm", "run", "start"]
