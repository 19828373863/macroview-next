#!/usr/bin/env bash
# MacroView Next — Local macOS Unattended Sync Runner (re-entrant lock + log rotation)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCK_DIR="/tmp/macroview-sync.lock"
LOG_DIR="${ROOT_DIR}/logs"
LOG_FILE="${LOG_DIR}/sync.log"
WITH_GLOBAL="false"

for arg in "$@"; do
  if [ "$arg" = "--with-global" ]; then
    WITH_GLOBAL="true"
  fi
done

mkdir -p "${LOG_DIR}"

# Rotate log if > 2MB
if [ -f "${LOG_FILE}" ] && [ "$(wc -c < "${LOG_FILE}")" -gt 2097152 ]; then
  mv "${LOG_FILE}" "${LOG_FILE}.1"
fi

# Atomic mkdir lock to prevent overlapping cron/launchd runs
if ! mkdir "${LOCK_DIR}" 2>/dev/null; then
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] [SKIP] Another sync process holds ${LOCK_DIR}" >> "${LOG_FILE}"
  exit 0
fi

cleanup() {
  rmdir "${LOCK_DIR}" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

{
  echo "============================================================"
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] Starting MacroView unattended sync (with_global=${WITH_GLOBAL})"
  cd "${ROOT_DIR}"

  python3 -m unittest discover -s tests -v
  python3 scripts/fetch_all.py --timeout 25

  if [ "${WITH_GLOBAL}" = "true" ]; then
    python3 scripts/build_global_economy.py --timeout 30
  fi

  python3 scripts/build_cn_cities_house.py --timeout 25
  python3 scripts/build_cn_provinces.py
  python3 scripts/build_cn_rates_curves.py --timeout 25
  python3 scripts/verify_release.py
  python3 scripts/notify_ops.py
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] Sync completed successfully."
} >> "${LOG_FILE}" 2>&1
