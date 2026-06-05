#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "Installing SnapX 2026 for macOS..."
npm install
npm run dist:mac

DMG_PATH="$(ls -1 dist/*.dmg | head -n 1)"
echo ""
echo "Built: $DMG_PATH"
echo ""
echo "Next steps:"
echo "1. Open the DMG file"
echo "2. Drag SnapX 2026 into Applications"
echo "3. Open Applications → SnapX 2026"
echo "4. If macOS blocks it: right-click SnapX 2026 → Open → Open"
echo "5. Allow Screen Recording when prompted (System Settings → Privacy & Security)"

open "dist"
