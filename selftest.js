// Runs the self-test (runSelfTest in tests.js) against the app in index.html under node, with the browser
// globals stubbed: the app's script runs first (minus its start() call), then tests.js.
// Usage:
//   node selftest.js                 one run with the default seed (42)
//   node selftest.js --seed 7        one run with seed 7, to reproduce a failure
//   node selftest.js --seeds 20      runs seeds 1..20 and lists the ones that fail
//   --n 2000                         rolls per spice preset (default 10000)
// Exits 1 if any check fails. The deploy workflow runs it before publishing.
// It relies on index.html's script ending with `start();` followed by the closing `}` of the wrapping block.
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const m = html.match(/<script>\n([\s\S]*)<\/script>/);
if (!m || !/\nstart\(\);\n\}\s*$/.test(m[1])) { console.error('selftest: could not find the app script ending in start();'); process.exit(1); }
const src = m[1].replace(/\nstart\(\);\n\}\s*$/, '\n}');
const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
globalThis.window = globalThis;
globalThis.location = { hash: '' };
globalThis.document = { getElementById: () => null, addEventListener() {} };
new Function(src)();   // defines window.SprayApp
const testsFile = path.join(__dirname, 'tests.js');
if (!fs.existsSync(testsFile)) { console.error('selftest: tests.js is missing'); process.exit(1); }
new Function(fs.readFileSync(testsFile, 'utf8'))();   // defines window.runSelfTest

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i += 2) {
  const k = args[i].replace(/^--/, ''), v = Number(args[i + 1]);
  if (!['seed', 'seeds', 'n'].includes(k) || !Number.isInteger(v) || v < 1) { console.error(`selftest: bad option ${args[i]} ${args[i + 1] ?? ''}`); process.exit(2); }
  opt[k] = v;
}
const n = opt.n ?? 10000;
if (opt.seeds) {
  const failed = [];
  for (let s = 1; s <= opt.seeds; s++) { const r = window.runSelfTest(n, s); if (r.failures.length) failed.push(r.text.slice(r.text.indexOf('FAILED'))); }
  console.log(failed.length ? `${failed.length} of ${opt.seeds} seeds failed:\n` + failed.join('\n') : `All checks passed for seeds 1–${opt.seeds}.`);
  process.exitCode = failed.length ? 1 : 0;
} else {
  const r = window.runSelfTest(n, opt.seed ?? 42);
  console.log(r.text);
  process.exitCode = r.failures.length ? 1 : 0;
}
