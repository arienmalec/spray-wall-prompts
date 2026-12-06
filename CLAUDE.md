# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A single-page app that rolls random set prompts for a spray wall or training board, for example "Set a climb on pinches that tests compression, with a big vertical deadpoint to a pinch." The whole app is `index.html`: inline CSS and one inline `<script>`. There is no build step, no dependencies and no package manager. The only external resource is Google Fonts.

## Commands

- **Run locally:** open `index.html` in a browser. Any static server also works (`python3 -m http.server`).
- **Self-test in a browser:** add `#selftest` to the URL. It runs `runSelfTest()`, which does 10,000 seeded rolls per spice preset plus the validation cases, and prints the results on the page. A hash is used rather than `?test` because the claude.ai artifact viewer strips query strings. `window.runSelfTest()` can also be called from the console.
- **Self-test headless:** the command below stubs the browser globals. It exits 1 if any check fails.
  ```
  node -e '
  const s=require("fs").readFileSync("index.html","utf8").match(/<script>\n([\s\S]*)<\/script>/)[1].replace(/\nstart\(\);\n\}\s*$/,"\nconst r=runSelfTest();process.exitCode=r.failures.length?1:0;\n}");
  const m={};globalThis.localStorage={getItem:k=>m[k]??null,setItem:(k,v)=>m[k]=v,removeItem:k=>delete m[k]};
  globalThis.window=globalThis;globalThis.location={hash:""};globalThis.document={getElementById:()=>null,addEventListener(){}};
  new Function(s)();'
  ```
  It depends on the script ending with `start();` followed by the closing `}` of the wrapping block. Keep that shape, or update the command.
- **Deploy:** `./deploy.sh "message"` commits all changes, pushes to `main`, waits for the Actions run and prints the live URL (https://arienmalec.github.io/spray-wall-prompts/). Any push to `main` deploys through `.github/workflows/pages.yml`, which publishes only `index.html`. If you add another file the page needs, also copy it in the workflow's "Stage site" step.

## Architecture

The script is wrapped in one `{ ... }` block and split into 11 numbered sections, each opened by a `// ===== N. NAME =====` banner. Each section is an IIFE namespace that uses only what earlier sections expose. Keep that ordering and the boundaries below.

1. **CONFIG**: data only. It holds `DEFAULT_CONFIG` (categories, items, weights, pick ranges, `excludes`, `affinities`, `combos`, `complexity`), `SPICE_PRESETS`, `LIMITS`, the category id map `CAT` and `CUSTOM_ID_START`. Vocabulary changes go here.
2. **Rand**: weighted sampling, plus a seeded RNG for tests.
3. **Gen**: the pure function `generate(config, {locks, prev}, rng)` and `rerollOne`. It has no DOM access.
4. **Fmt**: pure; turns a prompt into sentence segments and chips.
5. **Valid**: pure; repairs rather than rejects.
6. **Store**: the only code that touches `localStorage`.
7. **State**: the single `state` object and `setState`. This is the only mutable state.
8. **Render**: writes the DOM through `textContent`/`createElement` only, never `innerHTML` with data.
9. **Events**: handlers validate input, then call `setState`.
10. **Dev checks**: `runSelfTest`.
11. **Init**: loads state and renders. On first load it rolls a prompt immediately.

### Concepts that span sections

- **Category `role`** (`holds`, `qualities`, `moves`, `scale`, `line`, `twist`, `extra`) drives the sentence structure in Fmt and the special handling in Gen. Behaviour hangs on the role, not the id. `free: true` (the twist category) doesn't count toward `complexity.maxAttributes`.
- **How many picks a category gets** depends on `complexity`. Required categories (`min > 0`) take `min` picks. An optional category appears with probability `optionalCategoryChance[id]`. Each further pick happens with `extraPickChance`. The total is capped by `maxAttributes`, with room held back for later required categories. Category order in the config therefore matters.
- **Rarity, combos and affinities:** items marked `rare` are eligible only on rolls where `rareChance` succeeds. `comboChance` makes a two-move "A, then B" prompt, taken either from the curated `combos` list or as two moves of contrasting `kind`. `affinities` multiply the weights of related items by `coherenceBoost`.
- **Target holds:** moves with `hold: true` get a target hold ("pogo to a crimp"). Targets are resolved in a final pass, after every category is picked. Holds with `foot: true` are never used as targets.
- **Ids:** categories and items have positive integer ids, which never change and are never reused. `excludes`, `affinities`, `combos`, locks, picks and `optionalCategoryChance` all refer to ids, never to names, so names and wording can change freely. Default item ids are grouped by category (1xx holds, 2xx qualities, 3xx moves, ...) and must stay below `CUSTOM_ID_START` (10000). Custom items get the next id at or above it (`Valid.nextItemId`). Ids are unique across all categories. Names need not be unique, though the Add form refuses duplicates. In `DEFAULT_CONFIG`, rules are written as ids with the item names in a trailing comment. Keep those comments accurate.
- **Pick records** are `{cat, item, name, text, target?, targetItem?}`. The name and text are a snapshot. `Gen.livePick` (used by Fmt) replaces them with the current config's text wherever the ids still resolve, so rewording an item also rewords history. The snapshot is the fallback for removed items. Locked picks keep their record, target included, across rolls.

### Validation and storage invariants

- `validateConfig` must be idempotent. Validating its own output must give `errors: []`, because `Store.saveConfig` refuses to save a config that needed repairs. When you add a config field, add it to `validateConfig`, which drops unknown keys, and add a bad-input case to `runSelfTest`.
- Stored config is wrapped as `{schemaVersion, config}`, and stored state as `{schemaVersion, history, locks}`. A shape change needs a `SCHEMA_VERSION` bump and a step in `Store` `migrate()`. Schema v0/v1 used text category ids (the keys of `CAT`) and name references. `Store.fromNames` and `Store.historyFromNames` convert them by matching today's default item names, and old locks are dropped. An unknown version or unparseable data falls back to the defaults and keeps the raw text under `sprayPrompt.config_corrupt_backup`.
- **Defaults own text; the user owns tuning.** On every load, `mergeWithDefaults` overwrites each default category's `label`/`role`/`free` and each default item's `name`/`say`/`one`/`many`/`rare`/`hold`/`foot`/`kind` from `DEFAULT_CONFIG`. It keeps the user's `enabled`, `weight`, `min`/`max` and odds. It also adds missing default items, drops saved non-custom items whose id is no longer a default, and rebuilds `excludes`/`affinities`/`combos` from the defaults plus any saved rule that mentions a custom item. So editing wording or rules in `DEFAULT_CONFIG` reaches existing users, and removing a default item removes it for them too. Never reuse a retired id. Only items with `custom: true` can be removed in the UI.
- Booleans that are missing take their default; booleans of the wrong type are reported as repairs.

## UI constraint

The app is used at the gym with chalky hands. The main screen has to stay a single huge Roll button plus one corner button that opens the secondary screens. Locking, re-rolling a single item, history and settings belong on those secondary screens, never on the main one.

## Other deployment

A separate copy is published as a private claude.ai artifact (slug `91b0de7e-48d7-4d0d-81c7-77afb37b992b`). It doesn't update from git. Republish it with the claude-artifacts `publish_files` tool if it should stay in sync.
