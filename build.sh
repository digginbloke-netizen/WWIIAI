#!/bin/sh
# Builds standalone executables that embed the whole game.
set -e
cd "$(dirname "$0")"
mkdir -p dist
# Windows: built with Go 1.20, the last release that runs on Windows 7 (Go 1.21+ binaries crash
# there at start-up). Point GO_WIN at a Go 1.20 "go" binary; GOROOT_WIN at its GOROOT if needed.
GO_WIN="${GO_WIN:-$(command -v go1.20 || true)}"
if [ -n "$GO_WIN" ]; then
  GOROOT="${GOROOT_WIN:-$("$GO_WIN" env GOROOT)}" GOTOOLCHAIN=local GOOS=windows GOARCH=amd64 "$GO_WIN" build -trimpath -ldflags "-s -w" -o "dist/RoadToBerlin44.exe" launcher.go
else
  echo "WARNING: no Go 1.20 found (set GO_WIN); the Windows exe will not run on Windows 7/8." >&2
  GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o "dist/RoadToBerlin44.exe" launcher.go
fi
GOOS=darwin  GOARCH=arm64 go build -trimpath -ldflags "-s -w" -o "dist/RoadToBerlin44-mac" launcher.go
GOOS=linux   GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o "dist/RoadToBerlin44-linux" launcher.go
ls -lh dist
