#!/usr/bin/env bash
set -euo pipefail

cd /srv/munin

echo "▶ pull";     git pull --ff-only
echo "▶ tools";    mise install
echo "▶ deps";     mise exec -- pnpm install --frozen-lockfile
echo "▶ typecheck"; mise exec -- pnpm exec tsc --noEmit
echo "▶ db up";    docker compose up -d --wait
echo "▶ migrate";  mise exec -- pnpm exec tsx scripts/migrate.ts push
echo "▶ reload";   sudo systemctl daemon-reload
echo "▶ restart";  sudo systemctl restart munin
echo "✓ deployed — logs: journalctl -u munin -f"
