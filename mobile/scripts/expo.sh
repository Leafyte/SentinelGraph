#!/bin/sh
# Expo SDK 58 requires Node >= 22.13 (for Promise.withResolvers, Metro 0.88, etc.).
# Automatically prefer Homebrew Node 22+/24+ when the shell defaults to an older Node (e.g. Node 20).

NODE_MAJOR=$(node -p "parseInt(process.versions.node.split('.')[0], 10)" 2>/dev/null || echo 0)

if [ "$NODE_MAJOR" -lt 22 ]; then
  if [ -x "/opt/homebrew/bin/node" ]; then
    HB_MAJOR=$(/opt/homebrew/bin/node -p "parseInt(process.versions.node.split('.')[0], 10)" 2>/dev/null || echo 0)
    if [ "$HB_MAJOR" -ge 22 ]; then
      OLD_VER=$(node -v 2>/dev/null || echo "v20")
      export PATH="/opt/homebrew/bin:$PATH"
      echo "[SentinelGraph Mobile] Using Homebrew Node $(/opt/homebrew/bin/node -v) (shell default was $OLD_VER) for Expo SDK 58"
    fi
  fi
fi

exec ./node_modules/.bin/expo "$@"
