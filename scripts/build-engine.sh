#!/bin/bash
# Build the IUMAN Rust engine

set -e

ENGINE_DIR="$(dirname "$0")/../engine"
cd "$ENGINE_DIR"

echo "🔧 Building IUMAN Engine..."

# Set C++ headers path for macOS
export CXXFLAGS="-I/Library/Developer/CommandLineTools/SDKs/MacOSX15.sdk/usr/include/c++/v1"
export CPPFLAGS="-I/Library/Developer/CommandLineTools/SDKs/MacOSX15.sdk/usr/include/c++/v1"

# Build release
cargo build --release

echo "✅ Engine built successfully!"
echo "   Binary: $ENGINE_DIR/target/release/iuman-engine"
