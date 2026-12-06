// Runs the page's self-test (runSelfTest in index.html) under node, with the browser globals stubbed.
// Usage: node selftest.js. Exits 1 if any check fails. The deploy workflow runs it before publishing.
// It relies on the script ending with `start();` followed by the closing `}` of the wrapping block.
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const m = html.match(/<script>\n([\s\S]*)<\/script>/);
if (!m || !/\nstart\(\);\n\}\s*$/.test(m[1])) { console.error('selftest: could not find the app script ending in start();'); process.exit(1); }
const src = m[1].replace(/\nstart\(\);\n\}\s*$/, '\nconst r = runSelfTest(); process.exitCode = r.failures.length ? 1 : 0;\n}');
const store = {};
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
globalThis.window = globalThis;
globalThis.location = { hash: '' };
globalThis.document = { getElementById: () => null, addEventListener() {} };
new Function(src)();
