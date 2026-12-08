// UI tests for the spray wall prompt app: runs index.html's whole script (Render, Events, Init included) on a
// small fake DOM under node, drives it the way a person would, and checks properties that must hold, not a
// snapshot. No dependencies. selftest.js covers the pure sections; this covers what it can't reach.
// Usage: node uitest.js     Exits 1 if any check fails. deploy.sh and the Pages workflow run it.
'use strict';
const fs = require('fs');
const path = require('path');

// ===== Fake DOM =====
// Just enough DOM for this app: elements, text, attributes, events that bubble, and the selectors the app and
// these tests use (tag, #id, .class, [attr], [attr=v], [attr^=v], descendant chains and comma lists).
// Not a general DOM.

/** Escape text for the innerHTML getter. */
const escapeHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An event with the fields the app reads. */
class FakeEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
    this.key = opts.key;
    this.target = null;
    this.defaultPrevented = false;
  }
  preventDefault() { this.defaultPrevented = true; }
}

/** A text node. */
class TextNode {
  constructor(text) {
    this.data = String(text);
    this.parentNode = null;
  }
  get textContent() { return this.data; }
  html() { return escapeHtml(this.data); }
}

/** Markup set through innerHTML, kept as-is (the app only does this for a constant icon). */
class RawHtml {
  constructor(html) {
    this.data = html;
    this.parentNode = null;
  }
  get textContent() { return ''; }
  html() { return this.data; }
}

/**
 * Parse a selector list into, per comma-separated selector, a chain of simple selectors (outermost first).
 * @returns {{tag: ?string, id: ?string, cls: string[], attrs: string[][]}[][]}
 */
function parseSelector(sel) {
  return sel.split(',').map(s => s.trim().split(/\s+/).map(part => {
    const m = { tag: null, id: null, cls: [], attrs: [] };
    part.replace(/\[([\w-]+)(?:(\^?=)"?([^\]"]*)"?)?\]/g, (_, k, op, v) => { m.attrs.push([k, op, v]); return ''; })
      .replace(/#([\w-]+)/g, (_, v) => { m.id = v; return ''; })
      .replace(/\.([\w-]+)/g, (_, v) => { m.cls.push(v); return ''; })
      .replace(/^([\w-]+)/, (_, v) => { m.tag = v.toLowerCase(); return ''; });
    return m;
  }));
}

/** Whether `el` matches one simple selector. */
function matchesSimple(el, m) {
  if (!(el instanceof FakeElement)) return false;
  if (m.tag && el.localName !== m.tag) return false;
  if (m.id && el.getAttribute('id') !== m.id) return false;
  if (!m.cls.every(c => el.className.split(/\s+/).includes(c))) return false;
  return m.attrs.every(([k, op, v]) => el.hasAttribute(k) && (!op || (op === '=' ? el.getAttribute(k) === v : el.getAttribute(k).startsWith(v))));
}

/** Whether `el` matches a descendant chain: its last selector, with the others matched by ancestors in order. */
function matchesChain(el, chain) {
  if (!matchesSimple(el, chain[chain.length - 1])) return false;
  let i = chain.length - 2;
  for (let n = el.parentNode; i >= 0 && n; n = n.parentNode) if (matchesSimple(n, chain[i])) i--;
  return i < 0;
}

/** An element. Form state (value, checked) lives in fields, like a real DOM's properties. */
class FakeElement {
  constructor(tag) {
    this.localName = tag.toLowerCase();
    this.attrs = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = {};
    this.classList = {
      add: c => { this.className = [...new Set([...this.classNames(), c])].join(' '); },
      remove: c => { this.className = this.classNames().filter(x => x !== c).join(' '); },
    };
  }
  classNames() { return this.className.split(/\s+/).filter(Boolean); }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get id() { return this.getAttribute('id') || ''; }
  get dataset() {
    const attr = k => 'data-' + String(k).replace(/[A-Z]/g, c => '-' + c.toLowerCase());
    return new Proxy({}, { get: (_, k) => this.getAttribute(attr(k)) ?? undefined });
  }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }
  get open() { return this.hasAttribute('open'); }
  set open(v) { if (v) this.setAttribute('open', ''); else this.removeAttribute('open'); }
  get value() { return this.formValue ?? this.getAttribute('value') ?? ''; }
  set value(v) { this.formValue = String(v); }
  get checked() { return this.formChecked ?? this.hasAttribute('checked'); }
  set checked(v) { this.formChecked = Boolean(v); }
  get min() { return this.getAttribute('min') ?? ''; }
  get max() { return this.getAttribute('max') ?? ''; }
  get offsetWidth() { return 0; }
  get textContent() { return this.childNodes.map(n => n.textContent).join(''); }
  set textContent(v) {
    this.replaceChildren();
    if (String(v) !== '') this.append(String(v));
  }
  get innerHTML() { return this.childNodes.map(n => n.html()).join(''); }
  set innerHTML(v) {
    this.replaceChildren();
    this.append(new RawHtml(v));
  }
  html() {
    const attrs = [...this.attrs].map(([k, v]) => v === '' ? ` ${k}` : ` ${k}="${escapeHtml(v)}"`).join('');
    return `<${this.localName}${attrs}>${this.innerHTML}</${this.localName}>`;
  }
  append(...nodes) {
    for (const x of nodes) {
      const n = typeof x === 'string' ? new TextNode(x) : x;
      if (n.parentNode) n.parentNode.childNodes.splice(n.parentNode.childNodes.indexOf(n), 1);
      n.parentNode = this;
      this.childNodes.push(n);
    }
  }
  replaceChildren(...nodes) {
    for (const n of this.childNodes) n.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  get children() { return this.childNodes.filter(n => n instanceof FakeElement); }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  /** Call the listeners on this element, then (if the event bubbles) on each ancestor. */
  dispatchEvent(ev) {
    if (!ev.target) ev.target = this;
    for (let n = this; n; n = ev.bubbles ? n.parentNode : null) for (const fn of n.listeners?.[ev.type] || []) fn.call(n, ev);
    return !ev.defaultPrevented;
  }
  click() { this.dispatchEvent(new FakeEvent('click', { bubbles: true })); }
  requestSubmit() { this.dispatchEvent(new FakeEvent('submit', { bubbles: true })); }
  matches(sel) { return parseSelector(sel).some(chain => matchesChain(this, chain)); }
  closest(sel) {
    for (let n = this; n instanceof FakeElement; n = n.parentNode) if (n.matches(sel)) return n;
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = n => {
      for (const c of n.children) {
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

/** Parse the page's static markup (well-formed, no comments) into `root`. */
function parseHtml(html, root) {
  const stack = [root];
  const re = /<(\/?)([a-zA-Z0-9]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[5] !== undefined) {
      if (m[5].trim()) stack[stack.length - 1].append(m[5]);
      continue;
    }
    if (m[1]) {
      stack.pop();
      continue;
    }
    const el = new FakeElement(m[2]);
    for (const a of m[3].matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) el.setAttribute(a[1], a[2] ?? '');
    stack[stack.length - 1].append(el);
    if (!m[4]) stack.push(el);
  }
}

/** A document whose body is `bodyHtml`. */
function makeDocument(bodyHtml) {
  const doc = new FakeElement('#document');
  const body = new FakeElement('body');
  doc.append(body);
  parseHtml(bodyHtml, body);
  return Object.assign(doc, {
    body,
    visibilityState: 'visible',
    getElementById: id => doc.querySelector('#' + id),
    createElement: t => new FakeElement(t),
    createElementNS: (_, t) => new FakeElement(t),
    createTextNode: t => new TextNode(t),
  });
}

// ===== Booting the app =====

const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const BODY = PAGE.slice(PAGE.indexOf('<body>') + '<body>'.length, PAGE.indexOf('<script>'));
const SCRIPT = PAGE.match(/<script>\n([\s\S]*)<\/script>/)[1];
const RESET_CONFIRM_MS = 4000;   // must match Events' RESET_CONFIRM_MS: the reset tests fire timers of this length

// mulberry32's published constants, as in index.html's Rand (which this can't reuse: Math.random must be
// seeded before the app's script runs). See Rand for what each one does.
const MULBERRY = Object.freeze({ weylIncrement: 0x6D2B79F5, shift1: 15, shift2: 7, shift3: 14, secondMultiplierBits: 61, twoPow32: 2 ** 32 });
/** mulberry32, so the app's Math.random rolls are the same on every run. */
function seededRandom(seed) {
  let s = seed;
  return () => {
    s = s + MULBERRY.weylIncrement | 0;
    let t = Math.imul(s ^ s >>> MULBERRY.shift1, 1 | s);
    t = t + Math.imul(t ^ t >>> MULBERRY.shift2, MULBERRY.secondMultiplierBits | t) ^ t;
    return ((t ^ t >>> MULBERRY.shift3) >>> 0) / MULBERRY.twoPow32;
  };
}

/**
 * Run the app's whole script on a fresh fake DOM, with `stored` as localStorage's contents.
 * Side effects: sets globalThis.localStorage (the app's Store reads it) and replaces Math.random with a
 * seeded generator, for the rest of this test.
 * @param {Object<string, string>} [stored]
 * @returns {object} the page and helpers to drive it: $, q, qa, click, change, toggle, key, add, saved, elapse, view
 */
function boot(stored = {}) {
  const store = new Map(Object.entries(stored));
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
  };
  globalThis.localStorage = localStorage;
  Math.random = seededRandom(1234);
  const timers = new Map();   // pending timers by id; nothing runs until a test calls elapse
  let nextTimerId = 1;
  const setTimeout = (fn, ms) => {
    timers.set(nextTimerId, { fn, ms });
    return nextTimerId++;
  };
  const clearTimeout = id => { timers.delete(id); };
  const document = makeDocument(BODY);
  const g = { document, localStorage, location: { hash: '' }, navigator: {}, Event: FakeEvent, KeyboardEvent: FakeEvent, setTimeout, clearTimeout };
  g.window = g;
  new Function(...Object.keys(g), SCRIPT)(...Object.values(g));
  const $ = id => document.getElementById(id);
  const must = el => { if (!el) throw new Error('missing element'); return el; };
  const fire = (el, type) => el.dispatchEvent(new FakeEvent(type, { bubbles: true }));
  return {
    document, $, store, localStorage, app: g.SprayApp,
    q: sel => document.querySelector(sel),
    qa: sel => document.querySelectorAll(sel),
    click: el => must(el).click(),
    /** Type `value` into input `id` and commit it, as a person would. */
    change: (id, value) => {
      const el = must($(id));
      el.value = value;
      fire(el, 'input');
      fire(el, 'change');
    },
    /** Flip checkbox `id`. */
    toggle: id => {
      const el = must($(id));
      el.checked = !el.checked;
      fire(el, 'change');
    },
    /** Press key `k` with focus on the page body. */
    key: k => {
      const ev = new FakeEvent('keydown', { bubbles: true, key: k });
      ev.target = document.body;
      document.dispatchEvent(ev);
    },
    /** Submit the Add form of category `cat` with `name`. */
    add: (cat, name) => {
      must($('add-' + cat)).value = name;
      must(document.querySelector(`form[data-act=add][data-cat="${cat}"]`)).requestSubmit();
    },
    /** Parsed stored settings and state (null when absent). */
    saved: () => ({
      config: store.has('sprayPrompt.config') ? JSON.parse(store.get('sprayPrompt.config')) : null,
      state: store.has('sprayPrompt.state') ? JSON.parse(store.get('sprayPrompt.state')) : null,
    }),
    /** Run the timers of length `ms` that are due, as if that much time had passed. */
    elapse: ms => {
      for (const [id, t] of [...timers]) {
        if (t.ms !== ms) continue;
        timers.delete(id);
        t.fn();
      }
    },
    /** How many timers are waiting to run. */
    pendingTimers: () => timers.size,
    view: () => ['tweak', 'settings'].find(v => !$(v).hidden) || 'main',
  };
}

// ===== Tests =====

/** The buttons on the main screen: everything in .app, outside the secondary sheets. */
const mainButtons = p => p.qa('.app button').map(b => b.id);

/** Go to the settings screen, the way a person does: corner button, then Settings. */
function openSettings(p) {
  p.click(p.$('openTweak'));
  p.click(p.$('openSettings'));
}

/** Problems with the saved data: settings that aren't clean overrides, or locks not on the newest prompt. */
function savedProblems(p) {
  const { config, state } = p.saved(), out = [];
  if (config) {
    const v = p.app.Valid.validateOverrides(config.overrides);
    if (config.schemaVersion !== p.app.SCHEMA_VERSION || v.errors.length) out.push(`settings: ${v.errors[0] || 'wrong version'}`);
  }
  if (state) {
    const picks = Object.values(state.history[0]?.picks || {}).flat().map(x => x.item);
    if (!state.locks.every(l => picks.includes(l.item))) out.push('a saved lock is not on screen');
  }
  return out;
}

/** A tour of every control, used to check that no action breaks the page or its saved data. */
const TOUR = [
  ['roll', p => p.click(p.$('roll'))],
  ['open tweak', p => p.click(p.$('openTweak'))],
  ['lock', p => p.click(p.q('#tweakRows [data-act=lock]'))],
  ['roll locked', p => p.click(p.$('roll'))],
  ['reroll each', p => { for (const b of p.qa('#tweakRows [data-act=reroll]')) b.click(); }],
  ['unlock all', p => p.click(p.$('unlockAll'))],
  ['restore history', p => p.click(p.q('#history .hist'))],
  ['open settings', p => p.click(p.$('openSettings'))],
  ['spice', p => p.click(p.q('[data-act=spice][data-v=spicy]'))],
  ['odds', p => p.change('cx-max', '5')],
  ['odds out of range', p => p.change('cx-max', '99')],
  ['odds blank', p => p.change('cx-rare', '')],
  ['category chance', p => p.change(p.q('[id^=cx-opt-]').id, '0.5')],
  ['category off and on', p => { p.toggle('cat-on-2'); p.toggle('cat-on-2'); }],
  ['item off', p => p.toggle('it-1-0')],
  ['weight', p => p.change('w-1-1', '7')],
  ['min above max', p => p.change('cat-min-2', '3')],
  ['add item', p => p.add(1, 'Tufa')],
  ['roll with it', p => { for (let i = 0; i < 5; i++) p.click(p.$('roll')); }],
  ['remove item', p => p.click(p.q('[data-act=del]'))],
  ['unknown action', p => { const b = p.document.createElement('button'); b.setAttribute('data-act', 'toString'); p.$('cats').append(b); b.click(); }],
  ['escape twice', p => { p.key('Escape'); p.key('Escape'); }],
  ['space rolls', p => p.key(' ')],
];

/** @type {[string, (ok: (cond: boolean, msg: string) => void) => void][]} */
const UI_TESTS = [
  /** A first visit rolls a prompt at once and saves it. */
  ['first load rolls', ok => {
    const p = boot();
    ok(p.$('say').textContent !== 'Rolling…' && p.$('chips').children.length > 0, 'no prompt shown on first load');
    ok(p.saved().state?.history.length === 1, 'the first prompt was not saved');
  }],
  /** The main screen is only the Roll button and the corner button, before and after using every control. */
  ['main screen stays two buttons', ok => {
    const p = boot();
    const expected = 'openTweak,roll';
    ok(mainButtons(p).join() === expected, `main screen buttons on load: ${mainButtons(p)}`);
    for (const [, step] of TOUR) step(p);
    ok(mainButtons(p).join() === expected, `main screen buttons after the tour: ${mainButtons(p)}`);
  }],
  /** Every control works without throwing, and leaves clean saved data. */
  ['every action keeps saved data clean', ok => {
    const p = boot();
    for (const [name, step] of TOUR) {
      try { step(p); } catch (e) { ok(false, `${name}: threw ${e.message}`); continue; }
      for (const problem of savedProblems(p)) ok(false, `${name}: ${problem}`);
    }
  }],
  /** A locked pick stays in every new roll until it is unlocked. */
  ['locks survive rolls', ok => {
    const p = boot();
    p.click(p.$('openTweak'));
    p.click(p.q('#tweakRows [data-act=lock]'));
    const locked = p.saved().state.locks[0];
    ok(locked !== undefined, 'lock was not saved');
    for (let i = 0; i < 20; i++) {
      p.click(p.$('roll'));
      const picks = Object.values(p.saved().state.history[0].picks).flat();
      ok(picks.some(x => x.item === locked?.item), 'a locked pick was dropped by a roll');
    }
  }],
  /** Added items are saved; empty and repeated names are refused; a removed item's id is never handed out again. */
  ['custom items', ok => {
    const p = boot();
    openSettings(p);
    p.add(1, ' ');
    p.add(1, 'crimp');
    ok(p.saved().config === null || p.saved().config.overrides.custom.length === 0, 'an empty or repeated name was added');
    ok(p.$('add-1-err').textContent !== '', 'no message for a refused name');
    p.add(1, 'Tufa');
    const first = p.saved().config.overrides.custom[0];
    ok(first?.name === 'Tufa', 'added item not saved');
    p.click(p.q('[data-act=del]'));
    ok(p.saved().config.overrides.custom.length === 0, 'removed item still saved');
    p.add(1, 'Arete');
    ok(p.saved().config.overrides.custom[0]?.id > first?.id, 'a removed item’s id was handed out again');
  }],
  /** Reset needs a second tap within the confirm window; the window closing disarms it. */
  ['reset needs two taps', ok => {
    const p = boot();
    openSettings(p);
    p.click(p.q('[data-act=spice][data-v=spicy]'));
    p.click(p.$('reset'));
    ok(p.saved().config.overrides.spice === 'spicy', 'one tap reset the settings');
    p.elapse(RESET_CONFIRM_MS);
    ok(p.$('reset').textContent === 'Reset to defaults', 'Reset still armed after the window');
    p.click(p.$('reset'));
    p.click(p.$('reset'));
    ok(p.saved().config.overrides.spice === p.app.DEFAULT_CONFIG.spice, 'two taps did not reset');
    p.click(p.$('reset'));
    ok(p.pendingTimers() === 1, 'the confirmed reset left its window timer running, which would cut the next window short');
  }],
  /** Damaged saved settings load as repaired defaults with a notice, which can be dismissed. */
  ['damaged settings notice', ok => {
    const bad = JSON.stringify({ schemaVersion: 3, overrides: { items: { 101: { weight: 99 } }, spice: 'nope' } });
    let p;
    try { p = boot({ 'sprayPrompt.config': bad }); } catch (e) { ok(false, `boot threw ${e.message}`); return; }
    openSettings(p);
    ok(p.q('#notices [data-act=dismiss]') !== null, 'no dismissable notice for damaged settings');
    p.click(p.q('#notices [data-act=dismiss]'));
    ok(p.q('#notices [data-act=dismiss]') === null, 'notice not dismissed');
  }],
  /** A save that fails is reported on the settings screen. */
  ['failed save warns', ok => {
    const p = boot();
    openSettings(p);
    p.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    p.click(p.q('[data-act=spice][data-v=spicy]'));
    ok(/couldn’t|could not|save/i.test(p.$('notices').textContent), 'a failed save was not reported');
  }],
  /** Space and Enter roll on the main screen only; Escape steps back one screen. */
  ['keyboard', ok => {
    const p = boot();
    const newest = () => p.saved().state.history[0].at;
    let at = newest();
    p.key(' ');
    ok(newest() !== at, 'Space did not roll on the main screen');
    at = newest();
    p.key('Enter');
    ok(newest() !== at, 'Enter did not roll on the main screen');
    openSettings(p);
    at = newest();
    p.key(' ');
    ok(newest() === at, 'Space rolled behind the settings screen');
    p.key('Escape');
    ok(p.view() === 'tweak', 'Escape from settings did not go back to the prompt screen');
    p.key('Escape');
    ok(p.view() === 'main', 'Escape from the prompt screen did not go back to the main screen');
  }],
];

/** Run every UI test, print the failures, and set the exit code. */
function main() {
  const realRandom = Math.random;
  const realNow = Date.now;
  let now = 1700000000000;
  Date.now = () => (now += 60000);   // every roll gets a later time, so a new roll is visible in history
  const failures = [];
  for (const [name, test] of UI_TESTS) {
    const ok = (cond, msg) => { if (!cond) failures.push(`${name}: ${msg}`); };
    try { test(ok); } catch (e) { failures.push(`${name}: threw ${e.message}`); }
  }
  Math.random = realRandom;
  Date.now = realNow;
  console.log(`${UI_TESTS.length} UI tests`);
  console.log(failures.length ? `FAILED (${failures.length}):\n  ${failures.join('\n  ')}` : 'All UI checks passed.');
  process.exitCode = failures.length ? 1 : 0;
}

main();
