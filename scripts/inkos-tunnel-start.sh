#!/bin/bash
# SSH tunnel: localhost:18081 -> h3family:8081 (gemma4 llama.cpp)
exec /usr/bin/ssh -N \
  -o BatchMode=yes \
  -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=30 \
  -o ServerAliveCountMax=6 \
  -L 18081:localhost:8081 h3family
