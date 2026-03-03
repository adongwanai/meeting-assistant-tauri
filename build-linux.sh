#!/bin/bash
set -e

# Define the image name
IMAGE_NAME="meeting-assistant-builder"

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
