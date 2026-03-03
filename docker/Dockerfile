# Use an image with Rust and Node.js pre-installed, or install them
FROM node:20-bullseye AS node_base
FROM rust:1-bullseye

# 1. Optimize APT sources (Use Tsinghua Mirrors explicitly to avoid timeouts)
RUN echo "Types: deb\n\
URIs: http://mirrors.tuna.tsinghua.edu.cn/debian\n\
Suites: bullseye bullseye-updates\n\
Components: main contrib non-free\n\
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg\n\
\n\
Types: deb\n\
URIs: http://mirrors.tuna.tsinghua.edu.cn/debian-security\n\
Suites: bullseye-security\n\
Components: main contrib non-free\n\
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg" > /etc/apt/sources.list.d/debian.sources

# 2. Install Node.js from the node image (Faster than curl/download)
COPY --from=node_base /usr/local /usr/local

# 3. Configure Cargo Mirror (Sjtu or Rsproxy)
RUN mkdir -p $HOME/.cargo && \
    echo '[source.crates-io]' > $HOME/.cargo/config && \
    echo 'replace-with = "rsproxy-sparse"' >> $HOME/.cargo/config && \
    echo '[source.rsproxy]' >> $HOME/.cargo/config && \
    echo 'registry = "https://rsproxy.cn/crates.io-index"' >> $HOME/.cargo/config && \
    echo '[source.rsproxy-sparse]' >> $HOME/.cargo/config && \
    echo 'registry = "sparse+https://rsproxy.cn/index/"' >> $HOME/.cargo/config && \
    echo '[registries.crates-io]' >> $HOME/.cargo/config && \
    echo 'protocol = "sparse"' >> $HOME/.cargo/config

# 4. Install Tauri system dependencies
# Clean apt cache first to ensure we use new sources
RUN rm -rf /var/lib/apt/lists/* && \
    apt-get update && apt-get install -y \
    libwebkit2gtk-4.0-dev \
    libjavascriptcoregtk-4.0-dev \
    libsoup2.4-dev \
    build-essential \
    pkg-config \
    curl \
    wget \
    file \
    libssl-dev \
    libgtk-3-dev \
    libayatana-appindicator3-dev \
    librsvg2-dev \
    libasound2-dev \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy package files first to leverage cache
COPY package*.json ./
COPY src-tauri/Cargo.toml src-tauri/Cargo.lock ./src-tauri/

# Configure npm mirror for China
RUN npm config set registry https://registry.npmmirror.com/ && \
    npm config set fetch-retry-maxtimeout 600000 && \
    npm config set fetch-retry-mintimeout 10000 && \
    npm config set fetch-retries 5

# Install frontend dependencies
RUN npm install

# Bootstrap Cargo (Fetch dependencies early to cache them)
WORKDIR /app/src-tauri
# Create a dummy main.rs to build dependencies only
RUN mkdir -p src && echo "fn main() {}" > src/main.rs
RUN cargo build --release || true
# Clean up dummy build
RUN rm -rf src target/release/deps/meeting_assistant*

WORKDIR /app

# Copy source code
COPY . .

# Build the application
# We use --bundles deb,appimage to generate standard Linux packages
CMD ["npm", "run", "tauri", "build", "--", "--bundles", "deb,appimage"]
