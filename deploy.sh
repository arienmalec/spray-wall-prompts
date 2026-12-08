#!/usr/bin/env bash
# Run the tests, commit the project's files and push to main; the Pages workflow then deploys.
# Usage: ./deploy.sh ["commit message"]
# Stages only tracked files plus the project files named below, never other untracked files (so a stray
# secret or local settings file is never published).
set -euo pipefail
cd "$(dirname "$0")"

SITE_FILES=(index.html tests.js selftest.js uitest.js eslint.config.js deploy.sh CLAUDE.md .gitignore .github .claude/skills)
RUN_APPEAR_TIMEOUT_S=60   # how long to wait for GitHub to start the Actions run for the pushed commit

msg="${1:-Update app}"
branch="$(git branch --show-current)"
if [[ "$branch" != main ]]; then
  echo "On branch '$branch', not main; not deploying."
  exit 1
fi

node selftest.js > /dev/null || { node selftest.js | sed -n '/FAILED/,$p'; echo "Self-test failed; not deploying."; exit 1; }
node selftest.js --seeds 20 || { echo "Self-test failed for some seeds; not deploying."; exit 1; }
node uitest.js || { echo "UI tests failed; not deploying."; exit 1; }

git add -u
for f in "${SITE_FILES[@]}"; do
  if [[ -e "$f" ]]; then git add -- "$f"; fi
done
if git diff --cached --quiet; then
  echo "No changes to commit; pushing anyway."
else
  git commit -m "$msg"
fi
others="$(git status --porcelain --untracked-files=all | grep '^??' || true)"
if [[ -n "$others" ]]; then echo "Not committed (untracked):"; echo "$others"; fi
git push origin main

if command -v gh >/dev/null; then
  sha="$(git rev-parse HEAD)"
  echo "Waiting for the deploy of ${sha:0:7} to start..."
  run_id=""
  for ((waited = 0; waited < RUN_APPEAR_TIMEOUT_S; waited += 5)); do
    run_id="$(gh run list --workflow pages.yml --commit "$sha" --limit 1 --json databaseId -q '.[0].databaseId')"
    if [[ -n "$run_id" ]]; then break; fi
    sleep 5
  done
  if [[ -z "$run_id" ]]; then
    echo "No Actions run for ${sha:0:7} after ${RUN_APPEAR_TIMEOUT_S}s. If nothing new was pushed, no run starts; otherwise check the Actions tab."
    exit 1
  fi
  gh run watch "$run_id" --exit-status
  echo "Live at: $(gh api "repos/{owner}/{repo}/pages" -q .html_url)"
fi
