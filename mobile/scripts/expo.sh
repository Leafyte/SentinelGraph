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

# Auto-inject the Mac's active LAN IP so Expo Go on physical phones always knows the FastAPI backend URL
if [ -z "$EXPO_PUBLIC_API_URL" ]; then
  LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || ifconfig 2>/dev/null | awk '/inet / && $2 != "127.0.0.1" {print $2; exit}')
  if [ -n "$LAN_IP" ]; then
    export EXPO_PUBLIC_API_URL="http://${LAN_IP}:8000/api"
    echo "[SentinelGraph Mobile] Backend API URL auto-set to $EXPO_PUBLIC_API_URL"
  fi
fi

exec ./node_modules/.bin/expo "$@"
