#!/usr/bin/env bash
# Builds pest-crm-reader.mcpb: the one-click install file for Claude Desktop.
# Usage: npm run pack:desktop   (building needs Node 22 or newer; npm needs internet access)
# It holds the built server and its two runtime packages, nothing else. No keys: Claude Desktop asks for them at install.
set -euo pipefail
cd "$(dirname "$0")/.."
MCPB="@anthropic-ai/mcpb@2.1.2"
npm run build
rm -rf bundle pest-crm-reader.mcpb
mkdir bundle
cp -R manifest.json icon.png package.json package-lock.json LICENSE README.md dist bundle/
(cd bundle && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
npx --yes "$MCPB" validate bundle/manifest.json
npx --yes "$MCPB" pack bundle pest-crm-reader.mcpb
echo "Built pest-crm-reader.mcpb"
