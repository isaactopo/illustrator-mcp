#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v cloudflared >/dev/null 2>&1; then
  echo 'Install cloudflared from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'
  echo 'With Homebrew: brew install cloudflared'
  read -r _answer
  exit 1
fi
npm run start:remote
