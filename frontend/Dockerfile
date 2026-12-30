# Development stage
FROM node:26-alpine AS development

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install --legacy-peer-deps

# Copy source code
COPY . .

# Expose Vite dev server port
EXPOSE 2048

# Start development server
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "2048"]

# Build stage
FROM node:26-alpine AS builder

WORKDIR /app

# Build argument for API URL
ARG VITE_API_URL=/api/v1
ENV VITE_API_URL=$VITE_API_URL

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install --legacy-peer-deps

# Copy source code
COPY . .

# Build the application
RUN npm run build

# Production stage (pinned tag + non-root nginx user)
FROM nginx:1.27.4-alpine AS production

# Pick up Alpine security fixes published after the base image was built
RUN apk upgrade --no-cache \
    && sed -i 's|/var/run/nginx.pid|/tmp/nginx.pid|g; /^user /d' /etc/nginx/nginx.conf \
    && mkdir -p /var/cache/nginx /var/log/nginx /etc/nginx/conf.d /usr/share/nginx/html \
    && chown -R nginx:nginx /var/cache/nginx /var/log/nginx /etc/nginx/conf.d /usr/share/nginx/html

# Copy custom nginx config
COPY --chown=nginx:nginx nginx.conf /etc/nginx/conf.d/default.conf

# Copy built assets from builder stage
COPY --from=builder --chown=nginx:nginx /app/dist /usr/share/nginx/html

USER nginx

# Add healthcheck
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:2048/ || exit 1

# Expose port 2048
EXPOSE 2048

# Start nginx
CMD ["nginx", "-g", "daemon off;"]
