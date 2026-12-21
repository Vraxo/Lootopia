#!/usr/bin/env bash
# Double-click / run-me launcher for macOS and Linux.
# Windows users: use launch.cmd instead.
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js was not found. Install Node.js 20 or newer from https://nodejs.org then run this file again."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "First run: installing dependencies with npm ci..."
  npm ci
fi

echo "Starting the game server and dev server..."
echo "The game will open in your browser at http://localhost:5173"
echo "Press Ctrl+C to stop the game."
(
  sleep 6
  if command -v open >/dev/null 2>&1; then
    open http://localhost:5173
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open http://localhost:5173
  fi
) &

exec npm run launch
