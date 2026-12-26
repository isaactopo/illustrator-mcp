#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo 'Install Node.js 22 or newer from https://nodejs.org, then run this installer again.'
  read -r _answer
  exit 1
fi
npm ci --ignore-scripts
npm run setup
echo 'Press Return to close.'
read -r _answer
