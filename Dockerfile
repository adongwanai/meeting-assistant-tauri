# Stage 1: Build the frontend
FROM node:20-bookworm AS frontend-builder

WORKDIR /app

# Copy frontend files
COPY package*.json ./
COPY tsconfig.json ./
COPY vite.config.ts ./
COPY index.html ./
COPY tailwind.config.js ./
COPY postcss.config.js ./
COPY src ./src
COPY public ./public

# Install dependencies and build
RUN npm install
RUN npm run build

# Stage 2: Build Tauri app for Linux
FROM rust:1.75-bookworm AS tauri-builder

# Install Tauri dependencies
RUN apt-get update && apt-get install -y \
    libwebkit2gtk-4.1-dev \
    libjavascriptcoregtk-4.1-dev \
    build-essential \
    curl \
    wget \
    file \
    libssl-dev \
    libgtk-3-dev \
    libayatana-appindicator3-dev \
    libsoup-3.0-dev \
    librsvg2-dev \
    pkg-config \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Cargo plugins for Tauri
RUN cargo install tauri-cli --version "^2.0.0"

# Copy frontend build
COPY --from=frontend-builder /app/dist ./dist

# Copy Tauri config and source
COPY src-tauri ./src-tauri
COPY package*.json ./

# Set environment
ENV NODE_ENV=production

# Build for Linux (AppImage and deb)
RUN cd src-tauri && \
    cargo tauri build --target x86_64-unknown-linux-gnu

# Move artifacts to output directory
RUN mkdir -p /output && \
    cp src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/deb/*.deb /output/ 2>/dev/null || true && \
    cp src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage/*.AppImage /output/ 2>/dev/null || true

# Output stage
FROM scratch
COPY --from=tauri-builder /output /
