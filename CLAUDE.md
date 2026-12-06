# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A single-page app that rolls random set prompts for a spray wall or training board, for example "Set a climb on pinches that tests compression, with a big vertical deadpoint to a pinch." The whole app is `index.html`: inline CSS and one inline `<script>`. Its self-tests are in `tests.js`, which the page loads only for `#selftest`, so people using the app never download them. There is no build step, no dependencies and no package manager. The only external resource is Google Fonts.

## Commands

- **Run locally:** open `index.html` in a browser. Any static server also works (`python3 -m http.server`).
- **Self-test in a browser:** add `#selftest` to the URL. The page then loads `tests.js` and runs `runSelfTest()`, which does 10,000 seeded rolls per spice preset plus the validation cases, and prints the results on the page. A hash is used rather than `?test` because the claude.ai artifact viewer strips query strings. Since the tests moved to `tests.js`, `#selftest` doesn't run in the claude.ai artifact (it shows no error and runs nothing). Run it on the GitHub Pages site, which is the primary deployment. From the console, `runSelfTest(rolls, seed)` returns `{text, failures}`.
- **Self-test headless:** `node selftest.js`. It stubs the browser globals, runs the app's script and then `tests.js`, and exits 1 if any check fails. `--seed S` runs with seed S, `--seeds N` runs seeds 1 to N and lists the ones that fail, and `--n R` sets the rolls per preset. It depends on the script ending with `start();` followed by the closing `}` of the wrapping block. Keep that shape, or update `selftest.js`.
- **Deploy:** `./deploy.sh "message"` runs the self-test (seed 42, then seeds 1–20), then commits all changes, pushes to `main`, waits for the Actions run and prints the live URL (https://arienmalec.github.io/spray-wall-prompts/). Any push to `main` deploys through `.github/workflows/pages.yml`, which runs the same self-tests first and does not publish if they fail. It publishes `index.html` and `tests.js`. If you add another file the page needs, also copy it in the workflow's "Stage site" step. If the Pages deploy step fails for a temporary reason, start a new run (Actions → Run workflow, or `gh workflow run pages.yml`). "Re-run failed jobs" fails again, because it finds two uploaded copies of the site.

## Architecture

The script is wrapped in one `{ ... }` block and split into 11 numbered sections, each opened by a `// ===== N. NAME =====` banner. Each section is an IIFE namespace that uses only what earlier sections expose. Keep that ordering and the boundaries below.

1. **CONFIG**: data only. It holds `DEFAULT_CONFIG` (categories, items, weights, pick ranges, `excludes`, `affinities`, `combos`, `complexity`), `SPICE_PRESETS`, `LIMITS` (size caps), `RANGES` (min/max/step of every user-editable number, shared by Valid and the settings UI), the `DEFAULT_*` fallback values, the category id map `CAT` and `CUSTOM_ID_START`. Vocabulary changes go here.
2. **Rand**: weighted sampling, plus a seeded RNG for tests.
3. **Gen**: the pure function `generate(config, {locks, prev}, rng)` and `rerollOne`. It has no DOM access.
4. **Fmt**: pure; turns a prompt into sentence segments and chips.
5. **Valid**: pure; repairs rather than rejects.
6. **Store**: the only code that touches `localStorage`.
7. **State**: the single `state` object and `setState`. This is the only mutable state.
8. **Render**: writes the DOM through `textContent`/`createElement` only, never `innerHTML` with data.
9. **Events**: handlers validate input, then call `setState`.
10. **Dev checks**, in `tests.js`: `runSelfTest`, which runs the named tests in `SELF_TESTS` with shared fixtures (`badConfigs`, `tunedFixture`, `v1Fixture`, `withFakeStorage`, ...). In `index.html` this section only exposes, as the frozen global `window.SprayApp`, what the tests use from earlier sections. App code must never read `SprayApp`. When a test needs another name, add it there and to the destructuring at the top of `tests.js`.
11. **Init**: loads state and renders. On first load it rolls a prompt immediately.

**No magic numbers.** A number that means something gets a name and a comment. Values used by more than one section go in CONFIG: size caps in `LIMITS`, the range and step of anything the user can edit in `RANGES`, and fallback values as `DEFAULT_*`. A value only one section uses is a named constant at the top of that section's IIFE (for example `MAX_AFFINITY_MULTIPLIER` in Gen, `RESET_CONFIRM_MS` in Events). Published algorithm constants, such as mulberry32's shifts, stay inline with a comment saying what they are.

### Concepts that span sections

- **Category `role`** (`holds`, `qualities`, `moves`, `scale`, `line`, `twist`, `extra`) drives the sentence structure in Fmt and the special handling in Gen. Behaviour hangs on the role, not the id. `free: true` (the twist category) doesn't count toward `complexity.maxAttributes`.
- **How many picks a category gets** depends on `complexity`. Required categories (`min > 0`) take `min` picks. An optional category appears with probability `optionalCategoryChance[id]`. Each further pick happens with `extraPickChance`. The total is capped by `maxAttributes`, with room held back for later required categories. Category order in the config therefore matters.
- **Rarity, combos and affinities:** items marked `rare` are eligible only on rolls where `rareChance` succeeds. `comboChance` makes a two-move "A, then B" prompt, taken either from the curated `combos` list or as two moves of contrasting `kind`. `affinities` multiply the weights of related items by `coherenceBoost`.
- **Target holds:** moves with `hold: true` get a target hold ("pogo to a crimp"). Targets are resolved in a final pass, after every category is picked. Holds with `foot: true` are never used as targets. A target is one of the prompt's rolled holds. If no usable hold was rolled (for example only a foot-only one), it is a weighted pick from all usable holds. Re-rolling a hold in `rerollOne` re-targets the unlocked moves that pointed at it. Locked moves keep their target.
- **Weight 0 means "never"**, the same as disabled. It doesn't mean "equal odds when every weight is 0". A category with nothing it can pick is skipped, not repaired. `validateConfig` warns when a required category has no enabled, non-rare item with weight above 0. It also warns when an optional category is set to appear more than 0% of the time but has no enabled item with weight above 0.
- **Ids:** categories and items have positive integer ids, which never change and are never reused. `excludes`, `affinities`, `combos`, locks, picks and `optionalCategoryChance` all refer to ids, never to names, so names and wording can change freely. Default item ids are grouped by category (1xx holds, 2xx qualities, 3xx moves, ...) and must stay below `CUSTOM_ID_START` (10000). Custom items get the next id at or above it (`Valid.nextItemId`). Ids are unique across all categories. Names need not be unique, though the Add form refuses duplicates. In `DEFAULT_CONFIG`, rules are written as ids with the item names in a trailing comment. Keep those comments accurate.
- **Pick records** are `{cat, item, name, text, target?, targetItem?}`. The name and text are a snapshot. `Gen.livePick` (used by Fmt) replaces them with the current config's text wherever the ids still resolve, so rewording an item also rewords history. The snapshot is the fallback for removed items. Locked picks keep their record, target included, across rolls.

### Validation and storage invariants

- `validateConfig` must be idempotent. Validating its own output must give `errors: []`, because `Store.saveConfig` refuses to save a config that needed repairs. When you add a config field, add it to `validateConfig`, which drops unknown keys, and add a bad-input case to the self-test's `badConfigs` fixture.
- **Saved settings hold only what the user changed (schema v3).** The stored form is `{schemaVersion, overrides}`; see `Valid.validateOverrides` for the shape. It holds the spice name, odds that differ from the chosen preset, `enabled`/`min`/`max` per category id and `enabled`/`weight` per item id where they differ from the defaults, the custom items (each with its `cat`), and rules that mention a custom item. Everything else comes from `DEFAULT_CONFIG` and `SPICE_PRESETS` on every load: text, flags, which category an item is in, item order, rules, and every value the user never changed. A value set back to its default isn't saved, so it follows later code changes too. In memory the config stays complete. `Store.toOverrides` and `Store.fromOverrides` convert between the two forms; both take `defaults` and `presets` arguments so the self-test can simulate code changes.
- **Changing the defaults:** adding, rewording, moving an item between categories, and changing weights, pick counts, odds or rules all reach existing users without a migration. **To delete an item or category, move its id into `RETIRED_IDS`.** Never reuse an id; the self-test fails if a default uses a retired id. Overrides naming a deleted id are ignored. A custom item whose category is deleted is lost.
- Stored state is `{schemaVersion: 2, history, locks}` (`STATE_VERSION` in Store, separate from `SCHEMA_VERSION`). A change to either stored shape needs a version bump and a conversion step: in `Store.fromStored` for settings, in `Store.loadState` for state. When you bump `STATE_VERSION`, update the list of known old versions in `loadState`. v0/v1 used text category ids (the keys of `CAT`) and name references: `Store.fromNames` and `Store.historyFromNames` convert them by matching today's default item names, and old locks are dropped. v0–v2 stored the full config, which is validated and then reduced to overrides. Unparseable settings, an unknown version, or a current version without readable overrides fall back to the defaults, keep the raw text under `sprayPrompt.config_corrupt_backup`, and show a notice. Stored state with an unknown version (anything other than none, 1 or 2) or unreadable data clears history and locks with a notice; there's no backup, because history is cheap to lose. Loading never throws.
- If a save fails (storage full or blocked), `setState` adds a warning to the settings screen; it isn't silent. Tests must never touch real `localStorage`. Swap in a fake with `Store.useStorage(fake)` and restore the previous one in a `finally`.
- `validateOverrides` follows the same rules as `validateConfig`: it repairs, drops unknown keys, and is idempotent. When you add a config field, handle it in `validateConfig`, in `validateOverrides` if users can change it, and in `toOverrides`/`fromOverrides`, and add a bad-input case to the `bad overrides` self-test. Only items with `custom: true` can be removed in the UI.
- Booleans that are missing take their default; booleans of the wrong type are reported as repairs.

## Code style

- **Standard:** new and changed code follows the [Google JavaScript Style Guide](https://google.github.io/styleguide/jsguide.html). The existing code already matches it on 2-space indent, single quotes, semicolons, `===` and template literals. It uses `const` by default, `let` only when a variable is reassigned, and never `var`. Names are lowerCamelCase, constants are CONSTANT_CASE, and JSDoc is required. No tool enforces this; follow it when you write code.
- **Where this project differs from the guide, on purpose:**
  - **One inline script, no modules.** Sections are IIFE namespaces named in UpperCamelCase (`Gen`, `Valid`, `Store`), with no `import` or `export`, because the app is one HTML file with no build step. `tests.js` follows the same pattern. The only globals are `window.SprayApp` and `window.runSelfTest`.
  - **Line length:** a soft limit of 140 columns, not 80. Some existing lines are longer. Reflow a line when you change it, not otherwise.
  - **One statement per line** in new code. A short guard such as `if (!x) return;` may share its line. Existing code often packs several short statements onto one line; split them when you touch that code.
  - **Trailing commas** in multi-line literals are optional.
  - **Browser baseline:** browsers from 2022 or later (Safari 15.4, Chrome 98), with no transpiling. `structuredClone`, `Object.hasOwn`, `??` and `?.` are fine to use.
- **Project rules on top of the guide:**
  - No dependencies and no build step.
  - Deep-copy shared data with `structuredClone` before editing it, with a comment saying what the copy protects. Never mutate `state` outside `setState`, and never mutate the defaults.
  - User-facing text is plain English in sentence case, with typographic apostrophes (’).
  - Bad data never throws. Repair it and report it (see the storage invariants).
- **Document every major function with JSDoc.** Every function a section exports, every function longer than a few lines, and every self-test gets a `/** */` comment. Write a one-line summary first. Add `@param`/`@returns` where the type or meaning isn't obvious. State side effects: whether it mutates an argument, reads or writes storage or the DOM, or draws from `rng`. Note rules that aren't obvious from the code. Explain why; don't restate the code. Shared shapes are `@typedef`s at the top of CONFIG (`Config`, `Category`, `Item`, `Pick`, `Prompt`, `Overrides`, `Rng`); refer to them instead of re-describing a shape. Small one-line helpers nested inside a documented function don't need their own comment.
- **Keep functions short and cohesive.** A function does one thing. When one grows past about 25 lines, or has distinct phases, split it into named helpers by meaning, not by line count. `generate`, for example, is `collectLocked`, then `pickCount` and `fillCategory` per category, then `resolveTargets`. Helpers stay private inside their section's IIFE unless another section needs them, and the section boundaries above still apply. Pure code stays pure. State shared by the steps of one operation goes in one explicit context object (like Gen's `RollContext`), not in module-level variables. Don't meet the limit by packing several statements onto one line. Event handlers are small named functions in an action table (`clickActions`, `changeActions`), not long `switch` or `if` chains.
- **Self-tests follow the same rules.** Each test is a named entry in `SELF_TESTS` that checks one behaviour. Test data and repeated setup go in documented fixture functions next to it.
- **Refactors don't change behaviour,** including the order of `rng` calls. Seeded output must stay identical: compare `node selftest.js` output (its stats lines) before and after.

## Deterministic tests

**Every test must be deterministic and must pass for every seed.** Run twice with the same seed, the self-test gives the same result. The seed is there to make a failure reproducible, not to make a test pass. CI and `deploy.sh` enforce this by running seeds 1–20 as well as 42. A test that passes for only some seeds is a bug in the test.

- **All randomness goes through an `rng` argument.** `Gen.generate`, `Gen.rerollOne` and the `Rand` helpers take one and default to `Math.random` only for the app. Any new code that draws a random number must accept an `rng` and pass it down. While `runSelfTest` runs, `Math.random` throws, so a forgotten `rng` fails the test with "unseeded Math.random" instead of making it flaky.
- **One stream per test.** A test gets `rngFor` from its context; get a generator with `rngFor('a unique label')`. Never share one between test blocks. Each label is hashed with the seed, so adding, removing or reordering a test doesn't change the numbers any other test draws.
- **Assert properties, not outcomes.** Check what must be true for any draw: limits respected, excluded pairs never together, a target that exists. Don't check what one seed happened to produce. Statistical checks (average attributes, hold frequency) need bounds wide enough to pass for any seed at the default number of rolls. Remember edge cases the random draw can reach rarely, such as a foot-only hold that can't be a target.
- **Check new tests across seeds.** Run `node selftest.js --seeds 100` before committing a test that involves randomness. A failure prints its seed; reproduce it with `node selftest.js --seed S`. In the browser, use `runSelfTest(10000, S)`.
- **Tests are hermetic.** They never touch real `localStorage`: use `Store.useStorage(fake)` and restore it in a `finally`. They never make assertions about the current time.
- **What isn't seeded:** `generate` stamps `at` with `Date.now()`. Don't assert on it; the determinism test compares picks only.

## UI constraint

The app is used at the gym with chalky hands. The main screen has to stay a single huge Roll button plus one corner button that opens the secondary screens. Locking, re-rolling a single item, history and settings belong on those secondary screens, never on the main one.

## Other deployment

A separate copy is published as a private claude.ai artifact (slug `91b0de7e-48d7-4d0d-81c7-77afb37b992b`). It doesn't update from git. Republish it with the claude-artifacts `publish_files` tool if it should stay in sync, sending both `index.html` and `tests.js`.
