#!/bin/sh
# Double-click to start Garage on a Mac.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org, then try again."
  read -r _
  exit 1
fi
node bin/garage.mjs ui
