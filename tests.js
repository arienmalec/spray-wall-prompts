// Self-tests for the spray wall prompt app (index.html). Section 10 of the app's script, kept in its own
// file so the page people use doesn't download it: index.html loads this only when the URL has #selftest,
// and node selftest.js loads it after the app's script. It reaches the app through window.SprayApp.
{
'use strict';
const { Rand, Gen, Fmt, Valid, Store, DEFAULT_CONFIG, SPICE_PRESETS, CAT, LIMITS, RANGES, SCHEMA_VERSION, CUSTOM_ID_START, RETIRED_IDS } = window.SprayApp;

// ===== 10. DEV CHECKS =====
// Open the page with #selftest, or run node selftest.js.
/**
 * Run the self-tests (SELF_TESTS). Deterministic: every random draw comes from `seed`, so a failure reproduces
 * with runSelfTest(n, seed). Math.random throws while it runs, so code that forgets to pass its rng fails the
 * test instead of making it flaky. Assertions must hold for every seed (node selftest.js --seeds N checks many).
 * @param {number} [n]  rolls per spice preset
 * @param {number} [seed]
 * @returns {{text: string, failures: string[]}}
 */
function runSelfTest(n = 10000, seed = 42) {
  const realRandom = Math.random;
  Math.random = () => { throw new Error('unseeded Math.random: pass the rng through'); };
  try { return selfTestBody(n, seed); }
  catch (e) { const text = `seed ${seed}\nFAILED (1):\n  self-test threw ${e.message}`; return { text, failures: [text] }; }
  finally { Math.random = realRandom; }
}
/** FNV-1a: a stable 32-bit hash of a test's label, mixed into the seed by rngFor. */
const labelHash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return h >>> 0; };
/**
 * Build the helpers every self-test gets.
 * @returns {{ok: (cond: boolean, msg: string) => void, out: string[], fail: string[], rngFor: (label: string) => Rng,
 *   clone: <T>(x: T) => T, same: (a: *, b: *) => boolean, canon: (x: *) => string, base: Config, n: number}}
 */
function selfTestContext(n, seed) {
  const out = [`seed ${seed}`], fail = [];
  // One independent stream per test, keyed by label, so adding or reordering tests never shifts another's draws.
  const rngFor = label => Rand.seeded(seed ^ labelHash(label));
  const ok = (cond, msg) => { if (!cond) fail.push(msg); };
  // Deep copy: tests edit copies, so `base` and other fixtures are never mutated between tests.
  const clone = structuredClone;
  // Deep equality that ignores key order.
  const canon = x => JSON.stringify(x, (k, v) => Valid.isPlainObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : v);
  const same = (a, b) => canon(a) === canon(b);
  return { ok, out, fail, rngFor, clone, same, canon, base: Valid.validateConfig(DEFAULT_CONFIG).config, n };
}
// Default item ids the tests refer to.
const CRIMP = 101, SLOPER = 102;
/** Apply overrides to defaults `d` (and presets `pr`) the way a load does, and validate the result. */
const withOverrides = (base, clone) => (o, d = base, pr = SPICE_PRESETS) => Valid.validateConfig(Store.fromOverrides(Valid.validateOverrides(o).overrides, clone(d), pr));
/**
 * A tuned config with custom items and rules, and its saved overrides. Several override tests start from it.
 * @returns {{U: number, tv: {config: Config, errors: string[]}, to: Overrides}}
 */
function tunedFixture(base, clone) {
  const cfg = clone(base), U = CUSTOM_ID_START;
  cfg.categories[0].items.find(i => i.id === CRIMP).weight = 9; cfg.categories[0].items.find(i => i.id === SLOPER).enabled = false;
  cfg.categories[2].min = 2; cfg.categories[5].enabled = false;
  cfg.categories[0].items.push({ id: U, name: 'Tufa', weight: 4, enabled: true, custom: true });
  cfg.categories[2].items.push({ id: U + 1, name: 'Mega dyno', weight: 2, enabled: true, custom: true, kind: 'dynamic' });
  cfg.excludes.push([U, U + 1]); cfg.affinities[U] = [202]; cfg.affinities[CRIMP] = [...cfg.affinities[CRIMP], U]; cfg.combos.push({ a: U + 1, b: 305, weight: 2 });
  cfg.spice = 'custom'; cfg.complexity.maxAttributes = 5; cfg.complexity.optionalCategoryChance[CAT.scale] = 0.5;
  const tv = Valid.validateConfig(cfg);
  const to = Store.toOverrides(tv.config, clone(base));
  return { U, tv, to };
}
/**
 * Check one roll against the rules that hold for every draw: pick limits, maxAttributes, item ids, no disabled
 * (CRIMP) or zero-weight (SLOPER) item, no excluded pair, and well-formed targets.
 * @returns {number} the attributes the roll used, for the stats
 */
function checkRoll(ok, cfg, p, name) {
  const all = Object.values(p.picks).flat(), ids = new Set(all.map(x => x.item));
  let a = 0;
  for (const c of cfg.categories) {
    const k = (p.picks[c.id] || []).length;
    ok(k <= c.max, `${name}: ${c.label} over max`);
    if (c.min > 0) ok(k >= c.min, `${name}: ${c.label} under min`);
    if (!c.free) a += k;
  }
  ok(a <= cfg.complexity.maxAttributes, `${name}: over maxAttributes`);
  ok(all.every(x => Number.isInteger(x.item)), `${name}: pick without an item id`);
  ok(!ids.has(CRIMP) && !ids.has(SLOPER), `${name}: disabled or zero-weight item rolled`);
  for (const [x, y] of cfg.excludes) ok(!(ids.has(x) && ids.has(y)), `${name}: excluded pair ${x} + ${y}`);
  for (const m of p.picks[CAT.moves] || []) if (m.target) ok(!/crimp|sloper/.test(m.target) && Number.isInteger(m.targetItem), `${name}: bad target ${m.target}`);
  return a;
}
/** Report lines: each non-rare hold's share of the rolled holds against its share of the weight. */
function holdFrequencyLines(cfg, freq) {
  const hs = cfg.categories[0].items.filter(i => i.enabled && i.weight > 0 && !i.rare), tw = hs.reduce((s, i) => s + i.weight, 0), tot = hs.reduce((s, i) => s + (freq[i.name] || 0), 0);
  return ['  hold frequency (medium, non-rare): observed vs weight share',
    ...hs.map(i => `    ${i.name.padEnd(12)} ${(100 * (freq[i.name] || 0) / tot).toFixed(1).padStart(5)}%  vs ${(100 * i.weight / tw).toFixed(1).padStart(5)}%`)];
}
/** Configs broken in every way validation must repair: the result must be valid, clean and rollable. */
function badConfigs(base) {
  const huge = 'x'.repeat(10240);
  const holds = base.categories[0];
  return {
    null: null, string: 'hello', nanWeights: { ...base, categories: base.categories.map(c => ({ ...c, items: c.items.map((it, i) => ({ ...it, weight: [NaN, -5, 1e9, 'abc'][i % 4] })) })) },
    minOverMax: { ...base, categories: base.categories.map(c => ({ ...c, min: 9, max: 1 })) },
    emptyName: { ...base, categories: [{ ...holds, items: [{ id: 1, name: '' }, { id: 2, name: '  ' }, { id: CRIMP, name: 'Crimp', weight: 2 }] }] },
    hugeName: { ...base, categories: [{ ...holds, items: [{ id: 1, name: huge, weight: 2 }] }] },
    danglingExclude: { ...base, excludes: [[99999, CRIMP], [CRIMP], ['Crimp', 'Sloper']], affinities: { 99999: [CRIMP], [CRIMP]: [99999, 'x'], junk: [CRIMP] }, combos: [{ a: 99999, b: 305 }, { a: 'Dyno', b: 'Pogo' }] },
    allDisabled: { ...base, categories: base.categories.map(c => c.id === CAT.holds ? { ...c, items: c.items.map(i => ({ ...i, enabled: false })) } : c) },
    badTypes: { ...base, spice: 7, complexity: { maxAttributes: 'many', extraPickChance: 4, optionalCategoryChance: { 999: 1, [CAT.scale]: -1 } }, categories: [{ id: 'holds', items: [] }, { id: 1.5, items: [] }, ...base.categories, 'junk', { ...holds }] },
    missingIds: { ...base, categories: [{ ...holds, items: [{ name: 'A' }, { name: 'B', id: 'x' }, { name: 'C', id: -3 }, ...holds.items] }, ...base.categories.slice(1)] },
    badNextId: { ...base, nextCustomId: 'soon' },
    duplicateIds: { ...base, categories: [{ ...holds, items: [...holds.items, { id: CRIMP, name: 'Crimp again' }] }, { ...base.categories[1], items: [...base.categories[1].items, { id: 305, name: 'Not pogo' }] }, ...base.categories.slice(2)] }
  };
}
/**
 * The defaults as schema v1 stored them (text category ids, rules by item name), plus a changed weight,
 * custom items and rules, and a default item that no longer exists.
 */
function v1Fixture(base) {
  const nameOf = new Map(base.categories.flatMap(c => c.items.map(i => [i.id, i.name])));
  const oldId = Object.fromEntries(Object.entries(CAT).map(([k, v]) => [v, k]));
  const v1 = {
    spice: 'custom',
    categories: base.categories.map(c => ({ ...c, id: oldId[c.id], items: c.items.map(({ id, ...it }) => it) })),
    complexity: { ...base.complexity, optionalCategoryChance: { qualities: 0.9, scale: 0.35, line: 0.3, twist: 0.12 } },
    excludes: base.excludes.map(e => e.map(i => nameOf.get(i))),
    affinities: Object.fromEntries(Object.entries(base.affinities).map(([k, v]) => [nameOf.get(Number(k)), v.map(i => nameOf.get(i))])),
    combos: base.combos.map(x => ({ ...x, a: nameOf.get(x.a), b: nameOf.get(x.b) }))
  };
  v1.categories[0].items.find(i => i.name === 'Pinch').weight = 8;
  v1.categories[0].items.push({ name: 'Tufa', weight: 4, enabled: true, custom: true }, { name: 'Long gone', weight: 4, enabled: true });
  v1.categories[2].items.push({ name: 'Mega dyno', weight: 4, enabled: true, custom: true });
  v1.excludes.push(['Tufa', 'Mega dyno']); v1.affinities.Tufa = ['Compression'];
  return v1;
}
/**
 * An in-memory stand-in for localStorage. `m` is its Map, for inspecting what was written.
 * @param {boolean} [failWrites]  every setItem throws, like a full or blocked storage
 */
const fakeStorage = (failWrites = false) => { const m = new Map(); return { m,
  getItem: k => m.has(k) ? m.get(k) : null, removeItem: k => { m.delete(k); },
  setItem: (k, v) => { if (failWrites) throw new Error('QuotaExceededError'); m.set(k, String(v)); } }; };
/**
 * Run `fn` with Store on fake storage, so the user's real data is never touched, and always restore it.
 * `fn` gets loadWith(key, raw?): a fresh fake holding `raw` under `key`, which Store then uses.
 */
function withFakeStorage(fn) {
  const prev = Store.useStorage(null);
  try { fn((key, raw) => { const f = fakeStorage(); if (raw !== undefined) f.m.set(key, raw); Store.useStorage(f); return f; }); }
  finally { Store.useStorage(prev); }
}
/**
 * The self-tests, in order: [name, test]. Each test gets the context from selfTestContext and reports through
 * `ok`. Use `rngFor` for any randomness, never a shared generator (see "Deterministic tests" in CLAUDE.md).
 * @type {[string, (t: ReturnType<typeof selfTestContext>) => void][]}
 */
const SELF_TESTS = [
  /** The default config is valid, its rules name real ids, and ids are unique, in range and never retired. */
  ['default config', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    ok(Valid.validateConfig(DEFAULT_CONFIG).errors.length === 0, `DEFAULT_CONFIG needs repair: ${Valid.validateConfig(DEFAULT_CONFIG).errors[0]}`);
    ok(base.excludes.length === DEFAULT_CONFIG.excludes.length && base.combos.length === DEFAULT_CONFIG.combos.length, 'DEFAULT_CONFIG has rules naming missing ids');
    // Ids: unique, below CUSTOM_ID_START, never a retired one.
    /** What is wrong with a config's ids, given the retired ones; [] when nothing is. */
    const idProblems = (raw, retired) => {
      const cats = raw.categories.map(c => c.id), items = raw.categories.flatMap(c => c.items.map(i => i.id)), p = [];
      if (new Set(cats).size !== cats.length || new Set(items).size !== items.length) p.push('duplicate id');
      if (cats.concat(items).some(i => !Number.isInteger(i) || i < 1 || i >= CUSTOM_ID_START)) p.push(`id outside 1–${CUSTOM_ID_START - 1}`);
      const reused = [...cats.filter(i => retired.categories.includes(i)), ...items.filter(i => retired.items.includes(i))];
      if (reused.length) p.push(`reuses retired id ${reused.join(', ')}`);
      return p;
    };
    ok(idProblems(DEFAULT_CONFIG, RETIRED_IDS).length === 0, `DEFAULT_CONFIG ids: ${idProblems(DEFAULT_CONFIG, RETIRED_IDS).join('; ')}`);
    ok(idProblems(DEFAULT_CONFIG, { categories: [CAT.line], items: [101] }).length === 1, 'retired id check does not fire');
    ok(Valid.validateConfig(DEFAULT_CONFIG).warnings.length === 0, `DEFAULT_CONFIG warns: ${Valid.validateConfig(DEFAULT_CONFIG).warnings[0]}`);
  }],
  /** Every roll respects pick limits, maxAttributes, excludes and disabled items; prints the stats per preset. */
  ['rolls per spice preset', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    for (const [name, pr] of Object.entries(SPICE_PRESETS)) {
      const rng = rngFor('spice ' + name), cfg = clone(base);
      Object.assign(cfg.complexity, pr, { optionalCategoryChance: pr.optionalCategoryChance });
      cfg.categories[0].items.find(x => x.id === CRIMP).enabled = false;   // disabled never appears
      cfg.categories[0].items.find(x => x.id === SLOPER).weight = 0;       // zero weight never appears
      let attrs = 0, combos = 0, rares = 0, twists = 0; const freq = {};
      const rareIds = new Set(cfg.categories.flatMap(c => c.items.filter(i => i.rare).map(i => i.id)));
      for (let i = 0; i < n; i++) {
        const p = Gen.generate(cfg, {}, rng), all = Object.values(p.picks).flat();
        attrs += checkRoll(ok, cfg, p, name);
        if (p.combo) combos++; if (all.some(x => rareIds.has(x.item))) rares++; if (p.picks[CAT.twist]) twists++;
        for (const h of p.picks[CAT.holds] || []) freq[h.name] = (freq[h.name] || 0) + 1;
      }
      out.push(`${name.padEnd(7)} avg attributes ${(attrs / n).toFixed(2)}  combo ${(100 * combos / n).toFixed(1)}%  rare ${(100 * rares / n).toFixed(1)}%  twist ${(100 * twists / n).toFixed(1)}%`);
      if (name === 'mild') ok(attrs / n >= 2 && attrs / n <= 3.2, `mild avg attributes ${(attrs / n).toFixed(2)} outside 2–3.2`);
      if (name === 'medium') out.push(...holdFrequencyLines(cfg, freq));
    }
  }],
  /** Validation cases: the result must always be valid (re-validates clean) and rollable. */
  ['bad configs', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const bad = badConfigs(base);
    for (const [k, raw] of Object.entries(bad)) {
      let r; try { r = Valid.validateConfig(raw); } catch (e) { fail.push(`validate threw on ${k}: ${e.message}`); continue; }
      const again = Valid.validateConfig(r.config);
      ok(again.errors.length === 0, `${k}: repaired config not clean (${again.errors[0]})`);
      try { const rng = rngFor('bad config ' + k); for (let i = 0; i < 200; i++) Gen.generate(r.config, {}, rng); } catch (e) { fail.push(`${k}: generate threw ${e.message}`); }
      ok(r.config.categories.every(c => c.items.every(i => i.name.length <= LIMITS.name && i.weight >= RANGES.weight.min && i.weight <= RANGES.weight.max)), `${k}: out-of-range values survived`);
      const ids = r.config.categories.flatMap(c => c.items.map(i => i.id));
      ok(ids.every(i => Number.isInteger(i) && i > 0) && new Set(ids).size === ids.length, `${k}: item ids not unique positive integers`);
    }
    ok(Valid.validateConfig(bad.allDisabled).warnings.length > 0, 'allDisabled: no warning');
    { const r = Valid.validateConfig(bad.missingIds); ok(r.errors.filter(e => /had no id/.test(e)).length === 3 && r.config.categories[0].items.slice(0, 3).every(i => i.id >= CUSTOM_ID_START), 'missingIds: ids not assigned from the custom range'); }
    { const r = Valid.validateConfig(bad.badNextId); ok(r.errors.length === 1 && r.config.nextCustomId === CUSTOM_ID_START, 'badNextId: not reported or not recomputed'); }
    { const r = Valid.validateConfig(bad.danglingExclude).config; ok(r.excludes.length === 0 && r.combos.length === 0 && Object.keys(r.affinities).length === 0, 'danglingExclude: dangling or name-based rules survived'); }
  }],
  /** An optional category whose items all have weight 0 warns while it is set to appear, and never appears. */
  ['zero-weight optional', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const cfg = clone(base); cfg.complexity.optionalCategoryChance[CAT.scale] = 0.35;
    const scale = cfg.categories.find(c => c.id === CAT.scale); scale.items.forEach(i => { i.weight = 0; });
    const w = Valid.validateConfig(cfg).warnings;
    ok(w.length === 1 && w[0].startsWith(`${scale.label} is set to appear 35%`), `zero-weight optional: warnings ${JSON.stringify(w)}`);
    const rng = rngFor('zero-weight optional'); let seen = 0; for (let i = 0; i < 500; i++) if (Gen.generate(cfg, {}, rng).picks[CAT.scale]) seen++;
    ok(seen === 0, `zero-weight optional: appeared in ${seen} of 500 rolls`);
    cfg.complexity.optionalCategoryChance[CAT.scale] = 0;
    ok(Valid.validateConfig(cfg).warnings.length === 0, 'zero-weight optional: warns although set to 0%');
    scale.enabled = false; cfg.complexity.optionalCategoryChance[CAT.scale] = 0.35;
    ok(Valid.validateConfig(cfg).warnings.length === 0, 'zero-weight optional: warns although the category is off');
  }],
  /** Required picks that add up to more than maxAttributes warn, and rolls give the required picks anyway. */
  ['required picks over maxAttributes', ({ ok, rngFor, clone, base }) => {
    const cfg = clone(base);
    cfg.complexity.maxAttributes = 1;
    const w = Valid.validateConfig(cfg).warnings;
    ok(w.length === 1 && /need 2 picks/.test(w[0]), `no warning, or the wrong one: ${JSON.stringify(w)}`);
    const rng = rngFor('required picks over maxAttributes');
    for (let i = 0; i < 100; i++) {
      const p = Gen.generate(cfg, {}, rng);
      ok((p.picks[CAT.holds] || []).length === 1 && (p.picks[CAT.moves] || []).length === 1, 'a required category was skipped');
    }
  }],
  /** Saved settings are overrides only: untouched defaults save nothing, and a tuned config round-trips saving only its changes. */
  ['overrides round-trip', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const F = withOverrides(base, clone);
    const { U, tv, to } = tunedFixture(base, clone);
    const empty = Store.toOverrides(clone(base), clone(base));
    ok(same(empty, Valid.emptyOverrides()), `untouched defaults saved as ${canon(empty).slice(0, 80)}`);
    ok(same(F(empty).config, base) && F(empty).errors.length === 0, 'empty overrides do not give the defaults');
    ok(tv.errors.length === 0, `tuned config needs repair: ${tv.errors[0]}`);
    ok(same(F(to).config, tv.config) && F(to).errors.length === 0, 'tuned config does not round-trip');
    ok(Valid.validateOverrides(to).errors.length === 0 && same(Valid.validateOverrides(to).overrides, to), 'saved overrides are not clean');
    ok(Object.keys(to.items).length === 2 && Object.keys(to.categories).length === 2 && to.custom.length === 2 && to.complexity.maxAttributes === 5
      && to.complexity.optionalCategoryChance[CAT.scale] === 0.5 && Object.keys(to.complexity).length === 2
      && to.excludes.length === 1 && to.combos.length === 1 && same(to.affinities, { [U]: [202], [CRIMP]: [U] }), `overrides hold more than the changes: ${canon(to).slice(0, 200)}`);
  }],
  /** Later changes to the code reach the saved settings. */
  ['overrides follow code changes', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const F = withOverrides(base, clone);
    const { U, tv, to } = tunedFixture(base, clone);
    const d2 = clone(base), h2 = d2.categories[0];
    h2.items.find(i => i.id === CRIMP).weight = 2;                          // user changed it: keeps 9
    h2.items.find(i => i.id === 103).weight = 1;                            // untouched: follows the code
    h2.items = h2.items.filter(i => i.id !== SLOPER);                       // deleted (the user had it off)
    h2.items.push({ id: 112, name: 'Arete', weight: 3, enabled: true });    // added
    const moved = d2.categories[1].items.splice(0, 1)[0]; h2.items.push(moved); // moved from qualities to holds
    d2.categories = d2.categories.filter(c => c.id !== CAT.line);           // deleted category
    d2.categories[2].max = 3;                                               // untouched pick count
    const d2v = Valid.validateConfig(d2).config, r = F(to, d2v).config, rh = r.categories[0];
    ok(rh.items.find(i => i.id === CRIMP).weight === 9, 'code change: user weight lost');
    ok(rh.items.find(i => i.id === 103).weight === 1, 'code change: untouched weight did not follow the code');
    ok(!rh.items.some(i => i.id === SLOPER) && rh.items.some(i => i.id === 112), 'code change: deleted item kept or new item missing');
    ok(rh.items.some(i => i.id === moved.id) && !r.categories[1].items.some(i => i.id === moved.id), 'code change: moved item not moved');
    ok(!r.categories.some(c => c.id === CAT.line), 'code change: deleted category kept');
    ok(r.categories[2].max === 3 && r.categories[2].min === 2, 'code change: pick counts wrong');
    ok(rh.items.some(i => i.id === U) && r.categories[2].items.some(i => i.id === U + 1), 'code change: custom item lost');
    ok(rh.items.findIndex(i => i.id === U) > rh.items.findIndex(i => i.id === 112), 'code change: custom items not after the defaults');
  }],
  /** Presets: odds follow the code while a preset is chosen, not once the user has custom odds. */
  ['overrides and presets', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const F = withOverrides(base, clone);
    const { U, tv, to } = tunedFixture(base, clone);
    const sp = clone(base), pr = SPICE_PRESETS.spicy;
    sp.spice = 'spicy'; Object.assign(sp.complexity, pr, { optionalCategoryChance: { ...sp.complexity.optionalCategoryChance, ...pr.optionalCategoryChance } });
    const so = Store.toOverrides(Valid.validateConfig(sp).config, clone(base));
    ok(so.spice === 'spicy' && Object.keys(so.complexity).length === 0, 'preset odds were saved');
    const p2 = { ...SPICE_PRESETS, spicy: { ...pr, maxAttributes: 7 }, medium: { ...SPICE_PRESETS.medium, maxAttributes: 2 } };
    ok(F(so, base, p2).config.complexity.maxAttributes === 7, 'preset change did not reach a preset user');
    ok(F(to, base, p2).config.complexity.maxAttributes === 5, 'preset change reached a custom user');
  }],
  /** Bad stored overrides are repaired, and the repair is clean and rollable. */
  ['bad overrides', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const F = withOverrides(base, clone);
    const { U, tv, to } = tunedFixture(base, clone);
    const badO = {
      notObject: 'x', nullish: null,
      badIds: JSON.parse('{"items":{"abc":{"weight":2},"__proto__":{"weight":1},"101":{"weight":"NaN","enabled":"yes"},"102":"no","103":{"weight":99}},"categories":{"1":{"min":-1,"max":2.5},"x":{}},"complexity":"no"}'),
      badCustom: { custom: [{ cat: 99, id: U, name: 'Lost' }, { cat: 1, name: 'No id' }, { cat: 1, id: U + 1, name: 'Heavy', weight: 99 }, { cat: 1, id: U + 1, name: 'Dup' }, 'junk', { cat: 1, id: U + 2, name: '' }] },
      badNextId: { nextCustomId: CUSTOM_ID_START - 1 },
      badOdds: { spice: 'hot', complexity: { maxAttributes: 99, comboChance: 'x', optionalCategoryChance: { 4: 'x', abc: 1, 5: 2 } }, excludes: [[1], ['a', 'b'], [U, U]], affinities: { x: [1], 101: 'no', 102: [102, 'a'] }, combos: [{ a: 1 }, 'x'], custom: {} }
    };
    for (const [k, raw] of Object.entries(badO)) {
      let r; try { r = Valid.validateOverrides(raw); } catch (e) { fail.push(`validateOverrides threw on ${k}: ${e.message}`); continue; }
      ok(r.errors.length > 0, `${k}: bad overrides not reported`);
      const again = Valid.validateOverrides(r.overrides);
      ok(again.errors.length === 0 && same(again.overrides, r.overrides), `${k}: repaired overrides not clean (${again.errors[0]})`);
      try { const c = F(r.overrides).config; ok(Valid.validateConfig(c).errors.length === 0, `${k}: config not clean`); const rng = rngFor('bad overrides ' + k); for (let i = 0; i < 100; i++) Gen.generate(c, {}, rng); } catch (e) { fail.push(`${k}: building or rolling threw ${e.message}`); }
    }
    { const r = Valid.validateOverrides(badO.badCustom).overrides; ok(r.custom.length === 2 && r.custom[1].weight === 10 && !F(r).config.categories.some(c => c.items.some(i => i.name === 'Lost')), 'badCustom: wrong items kept'); }
    { const r = Valid.validateOverrides(badO.badIds).overrides; ok(same(r.items, { 103: { weight: 10 } }) && same(r.categories, {}), `badIds: kept ${canon(r.items)}`); }
  }],
  /** Deleting a custom item never frees its id: not after a save and load, and not for ids history still names. */
  ['custom ids never reused', ({ ok, clone, base }) => {
    const cfg = clone(base), holds = cfg.categories[0];
    const id = Valid.nextItemId(cfg);
    holds.items.push({ id, name: 'Tufa', weight: 4, enabled: true, custom: true });
    cfg.nextCustomId = id + 1;
    holds.items.pop();
    const saved = Store.toOverrides(Valid.validateConfig(cfg).config, clone(base));
    const loaded = Valid.validateConfig(Store.fromOverrides(Valid.validateOverrides(saved).overrides, clone(base))).config;
    ok(Valid.nextItemId(loaded) > id, `custom ids: ${id} handed out again after a delete and reload`);
    const history = [{ at: 1, combo: false, picks: { [CAT.holds]: [{ cat: CAT.holds, item: id, name: 'Tufa', text: 'tufas' }] } }];
    ok(Valid.nextItemId(base, history) > id, `custom ids: ${id} reused while history names it`);
  }],
  /** Schema v2 stored the full config: it becomes overrides, with stale text dropped. */
  ['migrate v2', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const F = withOverrides(base, clone);
    const { U, tv, to } = tunedFixture(base, clone);
    const v2 = clone(base); Object.assign(v2.categories[0].items.find(i => i.id === CRIMP), { name: 'Old crimp', weight: 9 }); v2.categories[0].label = 'Old label';
    v2.categories[0].items.push({ id: 450, name: 'Retired default', weight: 3, enabled: true });
    const m2 = Store.fromStored({ schemaVersion: 2, config: v2 }, clone(base));
    ok(m2.errors.length === 0, `migrate v2: errors ${m2.errors[0]}`);
    ok(m2.config.categories[0].label === 'Hold types' && m2.config.categories[0].items[0].name === 'Crimp' && m2.config.categories[0].items[0].weight === 9 && !m2.config.categories[0].items.some(i => i.id === 450), 'migrate v2: wrong result');
    ok(same(Store.toOverrides(Store.fromStored({ schemaVersion: 2, config: clone(base) }, clone(base)).config, clone(base)), Valid.emptyOverrides()), 'migrate v2: untouched config not empty overrides');
    ok(Store.fromStored({ schemaVersion: 9 }).note && Store.fromStored([]).note, 'unknown version or shape not refused');
  }],
  /** Migration from schema v1 (text ids, references by name). */
  ['migrate v1', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const v1 = v1Fixture(base);
    const m = Store.fromStored({ schemaVersion: 1, config: clone(v1) }), cfg = m.config;
    ok(!m.note && m.errors.length === 0, `migrate v1: errors ${m.note || m.errors[0]}`);
    ok(cfg.categories.map(c => c.id).join() === base.categories.map(c => c.id).join(), 'migrate v1: category ids not mapped');
    const h = cfg.categories[0].items, tufa = h.find(i => i.name === 'Tufa'), mega = cfg.categories[2].items.find(i => i.name === 'Mega dyno');
    ok(h.find(i => i.id === 103).weight === 8, 'migrate v1: user weight lost');
    ok(tufa && tufa.id >= CUSTOM_ID_START && mega && mega.id >= CUSTOM_ID_START && tufa.id !== mega.id, 'migrate v1: custom items not given custom ids');
    ok(!h.some(i => i.name === 'Long gone'), 'migrate v1: unknown default item kept');
    ok(cfg.excludes.some(e => e[0] === tufa.id && e[1] === mega.id) && cfg.affinities[tufa.id]?.[0] === 202, 'migrate v1: custom rules not mapped to ids');
    ok(cfg.complexity.optionalCategoryChance[CAT.qualities] === 0.9, 'migrate v1: category odds not mapped');
  }],
  /** History from before state v2 is matched to item ids by name; unmatched picks keep their text. */
  ['migrate v1 history', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const cfg = Store.fromStored({ schemaVersion: 1, config: v1Fixture(base) }).config;
    const hist = Valid.validateHistory(Store.historyFromNames([{ at: 1, combo: false, picks: { holds: [{ cat: 'holds', name: 'Crimp', text: 'crimps' }], moves: [{ cat: 'moves', name: 'Ghost move', text: 'a ghost move' }], ghost: [{ cat: 'ghost', name: 'x', text: 'x' }] } }], cfg));
    const e = hist.history[0];
    ok(e && e.picks[CAT.holds][0].item === CRIMP && e.picks[CAT.moves][0].item === undefined && !e.picks.ghost, 'migrate v1: history not mapped to ids');
    ok(e && Fmt.toText(cfg, e).includes('a ghost move'), 'migrate v1: unmatched history pick lost its text');
  }],
  /** Re-rolling a hold re-targets the unlocked moves that pointed at it; a locked move keeps its target. */
  ['reroll hold targets', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const mv = (item, name) => ({ cat: CAT.moves, item, name, text: 'x', target: 'a crimp', targetItem: CRIMP });
    const p = { at: 1, combo: false, picks: { [CAT.holds]: [{ cat: CAT.holds, item: CRIMP, name: 'Crimp', text: 'crimps' }], [CAT.moves]: [mv(303, 'Dyno'), mv(305, 'Pogo')] } };
    const rng = rngFor('reroll hold');
    for (let i = 0; i < 50; i++) {
      const r = Gen.rerollOne(base, p, CAT.holds, 0, [{ cat: CAT.moves, item: 305 }], rng);
      const hold = r.picks[CAT.holds][0].item, [dyno, pogo] = r.picks[CAT.moves];
      const foot = Gen.findItem(base, hold).it.foot;   // never a target: the move falls back to any usable hold, crimp included
      ok(hold !== CRIMP && (foot || dyno.targetItem === hold), `reroll hold: unlocked move targets ${dyno.targetItem}, not the new hold ${hold}`);
      ok(pogo.targetItem === CRIMP && pogo.target === 'a crimp', 'reroll hold: locked move lost its target');
      ok(p.picks[CAT.moves][0].targetItem === CRIMP, 'reroll hold: input prompt was mutated');
    }
  }],
  /**
   * Locks in later categories hold back room: locking 2 moves and a scale pick (with the one required hold,
   * exactly maxAttributes at medium) never pushes a roll past the cap, and every lock is kept.
   */
  ['locks respect maxAttributes', ({ ok, rngFor, base, n }) => {
    const locks = [{ cat: CAT.moves, item: 303 }, { cat: CAT.moves, item: 305 }, { cat: CAT.scale, item: 403 }];
    const rng = rngFor('locks respect maxAttributes');
    for (let i = 0; i < n / 10; i++) {
      const p = Gen.generate(base, { locks }, rng);
      const ids = new Set(Object.values(p.picks).flat().map(x => x.item));
      const attrs = base.categories.filter(c => !c.free).reduce((s, c) => s + (p.picks[c.id] || []).length, 0);
      ok(attrs <= base.complexity.maxAttributes, `locked: ${attrs} attributes, over maxAttributes`);
      ok(base.categories.every(c => (p.picks[c.id] || []).length <= c.max), 'locked: a category over its max');
      ok(locks.every(l => ids.has(l.item)), 'locked: a lock was dropped');
    }
  }],
  /** Same seed, same prompts: generate and rerollOne draw only from the rng they are given. */
  ['determinism', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const roll = () => { const rng = rngFor('determinism'), ps = []; let p = null;
      for (let i = 0; i < 200; i++) { p = Gen.generate(base, { prev: p }, rng); ps.push(p.picks); const r = Gen.rerollOne(base, p, CAT.moves, 0, [], rng); if (r) ps.push(r.picks); }
      return JSON.stringify(ps); };
    ok(roll() === roll(), 'determinism: the same seed gave different prompts');
  }],
  /** Loading saved settings from raw stored text: bad text is backed up and reset; a saved config round-trips. */
  ['storage: settings', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => withFakeStorage(loadWith => {
    const K = Store.K, isDefaults = c => same(c, base);
    let f = loadWith(K.config, '{oops'), r = Store.loadConfig();
    ok(isDefaults(r.config) && r.errors.length === 1 && /not valid JSON/.test(r.errors[0]) && f.m.get(K.backup) === '{oops', 'load: invalid JSON not backed up and reset');
    const junk = JSON.stringify({ schemaVersion: SCHEMA_VERSION, overrides: 'junk' });
    f = loadWith(K.config, junk); r = Store.loadConfig();
    ok(isDefaults(r.config) && /no readable overrides/.test(r.errors[0]) && f.m.get(K.backup) === junk, 'load: unreadable overrides not backed up');
    f = loadWith(K.config); r = Store.loadConfig();
    ok(isDefaults(r.config) && r.errors.length === 0 && !f.m.has(K.backup), 'load: empty storage did not give clean defaults');
    const cfg = clone(base); cfg.categories[0].items[0].weight = 9; cfg.spice = 'spicy';
    Object.assign(cfg.complexity, SPICE_PRESETS.spicy, { optionalCategoryChance: { ...SPICE_PRESETS.spicy.optionalCategoryChance } });
    f = loadWith(K.config); ok(Store.saveConfig(cfg), 'save: valid config refused');
    r = Store.loadConfig(); ok(r.errors.length === 0 && same(r.config, Valid.validateConfig(cfg).config), 'save/load: config did not round-trip');
  })],
  /** Loading history: anything unreadable or from an unknown version clears it with one notice; failed saves are reported. */
  ['storage: history and failures', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => withFakeStorage(loadWith => {
    for (const [why, raw, msg] of [['garbage', '{oops', /unreadable/], ['not an object', '[1,2]', /unreadable/],
      ['future version', JSON.stringify({ schemaVersion: 99, history: [{ at: 1, picks: {} }] }), /unknown version/]]) {
      loadWith(Store.K.state, raw); let s = null;
      try { s = Store.loadState(base); } catch (e) { fail.push(`load state (${why}) threw ${e.message}`); continue; }
      ok(s.history.length === 0 && s.locks.length === 0 && s.errors.length === 1 && msg.test(s.errors[0]), `load state (${why}): got ${JSON.stringify(s.errors)}`);
    }
    const crimp = { cat: CAT.holds, item: CRIMP, name: 'Crimp', text: 'crimps' }, lock = { cat: CAT.holds, item: CRIMP };
    loadWith(Store.K.state, JSON.stringify({ schemaVersion: 2, history: [], locks: [{ cat: 4, item: 402 }, { cat: 4, item: 401 }] }));
    ok(Store.loadState(base).locks.length === 0, 'load state: locks kept with no prompt on screen');
    loadWith(Store.K.state, JSON.stringify({ schemaVersion: 2, history: [{ at: 1, picks: { [CAT.holds]: [crimp] } }], locks: [lock, lock] }));
    ok(Store.loadState(base).locks.length === 1, 'load state: a repeated lock was kept');
    Store.useStorage(fakeStorage(true));
    ok(Store.saveConfig(base) === false && Store.saveState([], []) === false, 'save: storage failure not reported');
  })],
  /** Display uses current text where the ids still exist, stored text otherwise. */
  ['live text', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const p = { at: 1, combo: false, picks: { [CAT.holds]: [{ cat: CAT.holds, item: CRIMP, name: 'Old', text: 'old crimps' }], [CAT.moves]: [{ cat: CAT.moves, item: 303, name: 'Dyno', text: 'a jump', target: 'an old crimp', targetItem: 103 }], 77: [{ cat: 77, item: 99999, name: 'Gone', text: 'gone thing' }] } };
    const t = Fmt.toText(base, p);
    ok(t.includes('on crimps') && t.includes('a dyno to a pinch') && t.includes('Also: gone thing.'), `live text: got "${t}"`);
    ok(Fmt.toChips(base, p, [{ cat: CAT.holds, item: CRIMP }])[0].locked, 'live text: lock by id not shown');
  }],
  /** Malformed history is cleaned, not kept. */
  ['history validation', ({ ok, out, fail, rngFor, clone, same, canon, base, n }) => {
    const fv = Valid.validateHistory([{ at: 'x' }, null, { at: 1, picks: { [CAT.holds]: [{ cat: CAT.holds, item: CRIMP, name: 'Crimp', text: 'crimps' }, 5], holds: [] } }, { at: 2, picks: 'no' }]);
    ok(fv.history.length === 1 && fv.history[0].picks[CAT.holds].length === 1, 'malformed history not cleaned');
    ok(Valid.validateHistory('nope').history.length === 0, 'non-array history kept');
    const combo = Valid.validateHistory([{ at: 1, combo: 'yes', picks: { [CAT.holds]: [{ cat: CAT.holds, item: CRIMP, name: 'Crimp', text: 'crimps' }] } }]);
    ok(combo.history[0].combo === false && combo.errors.length === 1, 'history combo of the wrong type not reported');
  }],
];

/**
 * Run every self-test and summarise. A test that throws is reported as a failure and the rest still run.
 * Failure messages are prefixed with the test's name.
 * @returns {{text: string, failures: string[]}}
 */
function selfTestBody(n, seed) {
  const t = selfTestContext(n, seed);
  for (const [name, test] of SELF_TESTS) {
    const before = t.fail.length;
    try { test(t); } catch (e) { t.fail.push(`threw ${e.message}`); }
    for (let i = before; i < t.fail.length; i++) if (!t.fail[i].startsWith(name + ':')) t.fail[i] = `${name}: ${t.fail[i]}`;
  }
  const fail = t.fail;
  t.out.push('', `${SELF_TESTS.length} tests`, fail.length ? `FAILED (${fail.length}):\n  ` + [...new Set(fail)].slice(0, 30).join('\n  ') : 'All checks passed.');
  return { text: t.out.join('\n'), failures: fail };
}

window.runSelfTest = runSelfTest;
}
