#!/bin/bash
set -e

# Define the image name
IMAGE_NAME="meeting-assistant-builder-kylin"

echo "Cleaning previous release artifacts..."
rm -rf src-tauri/target/release

# Build the Docker image (force rebuild to ensure clean node_modules)
echo "Building Docker image (this may take a while)..."
docker build --platform linux/amd64 -t $IMAGE_NAME -f docker/Dockerfile .

# Create output directory for artifacts
mkdir -p src-tauri/target/release/bundle

# Run the container to build the app
echo "Running build inside Docker..."
docker run --rm --platform linux/amd64 \
  -v "$(pwd)/src-tauri/target:/app/src-tauri/target" \
  -v "$(pwd)/src-tauri/gen:/app/src-tauri/gen" \
  $IMAGE_NAME npm run tauri build -- --bundles deb

echo "Build complete! Check src-tauri/target/release/bundle/deb/ for the .deb file."

DEB_FILE="$(ls -t src-tauri/target/release/bundle/deb/*_amd64.deb 2>/dev/null | head -n 1 || true)"
if [ -n "$DEB_FILE" ]; then
  echo "Detected package: $DEB_FILE"
  if command -v dpkg-deb >/dev/null 2>&1; then
    echo "Package dependencies:"
    dpkg-deb -I "$DEB_FILE" | sed -n '/Depends:/p'

    if command -v ldd >/dev/null 2>&1; then
      CHECK_DIR="$(mktemp -d)"
      trap 'rm -rf "$CHECK_DIR"' EXIT
      dpkg-deb -x "$DEB_FILE" "$CHECK_DIR"
      BIN_PATH="$CHECK_DIR/usr/bin/meeting-assistant"
      if [ -x "$BIN_PATH" ]; then
        echo "Linked runtime libraries (webkit/javascriptcore/soup):"
        ldd "$BIN_PATH" | sed -n '/webkit\|javascriptcore\|soup/p'
        if ldd "$BIN_PATH" | grep -q 'webkit2gtk-4.0'; then
          echo "ERROR: Binary still links against webkit2gtk-4.0, not suitable for Kylin V11."
          exit 1
        fi
      fi
    fi
  else
    echo "dpkg-deb not found on host; skip dependency inspection."
  fi
else
  echo "No .deb artifact found under src-tauri/target/release/bundle/deb/"
fi
