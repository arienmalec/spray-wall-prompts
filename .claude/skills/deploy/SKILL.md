---
name: deploy
description: Deploy the spray wall prompt app to GitHub Pages and republish its claude.ai artifact copy. Use when asked to deploy, ship, publish or push the app live, or to republish the artifact.
---

# Deploy

Rules for the code live in CLAUDE.md; this is only the procedure. Deploy only when the user asks.

1. **Test.** Run `node selftest.js`, `node selftest.js --seeds 20` and `node uitest.js`. If any fails, stop and
   report the failure; don't deploy.
2. **Deploy to GitHub Pages.** Run `./deploy.sh "<commit message>"` (end the message with the attribution
   line the session asks for). It refuses to run off `main`, runs the tests again, commits tracked files plus
   the project files it names, pushes, and watches the Actions run for that commit. Report the live URL it prints.
   - If it lists files under "Not committed (untracked)", tell the user. Don't add them unless they ask.
   - If the Pages deploy step fails for a temporary reason, start a new run with `gh workflow run pages.yml`.
     Never use "Re-run failed jobs": it fails, because it finds two uploaded copies of the site.
3. **Republish the claude.ai artifact** (slug `91b0de7e-48d7-4d0d-81c7-77afb37b992b`). Skip this step only
   if the commit changed docs alone (CLAUDE.md, this skill).
   - `get_artifact` to get the live version, then `list_files` to see the served paths.
   - `publish_files` with `index.html` and `tests.js` (absolute paths), `slug`, and `base_version` set to the
     live version. Report the new version id.
   - The artifact's `#selftest` doesn't run; that's known and not to be fixed. GitHub Pages is the primary copy.
