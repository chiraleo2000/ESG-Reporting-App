# ================================
# Build Stage
# ================================
FROM node:26-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache python3 make g++

# Copy package files
COPY package*.json ./
COPY tsconfig*.json ./

# Install all dependencies (including devDependencies for build)
RUN npm install

# Copy source code
COPY . .

# Bundle CommonJS for Node. The typecheck config uses ES2022 + bundler resolution.
RUN npx esbuild src/server.ts --bundle --platform=node --outfile=dist/server.js --format=cjs --packages=external

# Prune dev dependencies
RUN npm prune --production

# ================================
# Development Stage
# ================================
FROM node:26-alpine AS development

WORKDIR /app

# Install development tools
RUN apk add --no-cache python3 make g++ curl

# Copy package files
COPY package*.json ./

# Install all dependencies
RUN npm install

# Copy source code
COPY . .

# Create uploads directory
RUN mkdir -p uploads logs

# Expose port
EXPOSE 2047

# Development command with hot reload
CMD ["npm", "run", "dev"]

# ================================
# Production Stage
# ================================
FROM node:26-alpine AS production

WORKDIR /app

# Install only production runtime dependencies (and pick up Alpine security fixes).
# npm/npx are not needed at runtime (CMD is plain node); removing them also drops the
# vulnerable `tar` bundled inside npm from the final image.
RUN apk upgrade --no-cache && apk add --no-cache curl tini && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# Create non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 -G nodejs

# Copy built files from builder
COPY --from=builder --chown=nodejs:nodejs /app/dist ./dist
COPY --from=builder --chown=nodejs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nodejs:nodejs /app/package*.json ./

# Create directories with proper permissions
RUN mkdir -p uploads logs reports && \
    chown -R nodejs:nodejs uploads logs reports

# Switch to non-root user
USER nodejs

# Expose port
EXPOSE 2047

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:2047/health || exit 1

# Use tini for proper signal handling
ENTRYPOINT ["/sbin/tini", "--"]

# Production command
CMD ["node", "dist/server.js"]
