#!/usr/bin/env bash
# Open an SSH tunnel to the local llama.cpp server (gemma4) on h3family.
# Usage: scripts/dev-tunnel.sh [local-port]   (default 18081)
set -euo pipefail

PORT="${1:-18081}"

if curl -s --max-time 2 "http://127.0.0.1:${PORT}/v1/models" > /dev/null 2>&1; then
  echo "Tunnel already up at http://127.0.0.1:${PORT}/v1"
  exit 0
fi

setsid nohup ssh -o BatchMode=yes \
  -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=30 \
  -N -L "${PORT}:localhost:8081" h3family </dev/null >/tmp/h3family-tunnel.log 2>&1 &

sleep 3
if curl -s --max-time 3 "http://127.0.0.1:${PORT}/v1/models" | grep -q gemma4; then
  echo "Tunnel up: http://127.0.0.1:${PORT}/v1 (model: gemma4)"
else
  echo "Failed to open tunnel. See /tmp/h3family-tunnel.log" >&2
  exit 1
fi
