#!/usr/bin/env bash
# Commit any changes and push to GitHub; the Pages workflow then deploys.
# Usage: ./deploy.sh ["commit message"]
set -euo pipefail
cd "$(dirname "$0")"

msg="${1:-Update app}"
node selftest.js > /dev/null || { node selftest.js | sed -n '/FAILED/,$p'; echo "Self-test failed; not deploying."; exit 1; }
node selftest.js --seeds 20 || { echo "Self-test failed for some seeds; not deploying."; exit 1; }
if [[ -n "$(git status --porcelain)" ]]; then
  git add -A
  git commit -m "$msg"
else
  echo "No changes to commit; pushing anyway."
fi
git push origin main

if command -v gh >/dev/null; then
  echo "Waiting for the deploy to finish..."
  sleep 5
  run_id=$(gh run list --workflow pages.yml --branch main --limit 1 --json databaseId -q '.[0].databaseId')
  gh run watch "$run_id" --exit-status
  echo "Live at: $(gh api "repos/{owner}/{repo}/pages" -q .html_url)"
fi
