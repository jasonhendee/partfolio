#!/bin/sh
# Double-click to start Garage on a Mac.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org, then try again."
  read -r _
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "Installing what Garage needs. This happens once and takes a minute."
  if ! npm ci; then
    echo "The install failed. Check your internet connection, then try again."
    read -r _
    exit 1
  fi
fi
node bin/garage.mjs ui
