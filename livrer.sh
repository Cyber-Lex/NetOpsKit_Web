#!/bin/sh
# Kits pour les serveurs sans Internet, construits dans dist/ :   sh livrer.sh [amd64] [arm64]     (les deux par défaut)
set -e
cd "$(dirname "$0")"
[ $# -gt 0 ] || set -- amd64 arm64
for arch in "$@"; do
  kit=dist/netopskit
  rm -rf "$kit" && mkdir -p "$kit"
  docker buildx build -q --platform "linux/$arch" -t ghcr.io/cyber-lex/netopskit_web:latest -o "type=docker,dest=$kit/image.tar" .
  gzip "$kit/image.tar"
  cp compose.yaml .env.example installer.sh LICENSE NOTICE docs/guide.md "$kit/"
  COPYFILE_DISABLE=1 tar -C dist --no-xattrs -cf "dist/netopskit-$arch.tar" netopskit
  rm -rf "$kit"
  echo "dist/netopskit-$arch.tar"
done
