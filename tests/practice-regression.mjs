import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
function harness() {
  const elements = new Map(), sources = [], intervals = new Map();
  let clock = 0, serial = 0;
  function element() {
    const classes = new Set();
    return {
      value: '0', max: '222', hidden: false, disabled: false, style: {}, dataset: {}, children: [], handlers: {},
      clientWidth: 900, clientHeight: 290, textContent: '',
      classList: { add: (...xs) => xs.forEach(x => classes.add(x)), remove: (...xs) => xs.forEach(x => classes.delete(x)),
        toggle(x, force = !classes.has(x)) { force ? classes.add(x) : classes.delete(x); return force; } },
      setAttribute(key, value) { this[key] = value; },
      addEventListener(type, fn) { this.handlers[type] = fn; },
      dispatchEvent(e) { return this.handlers[e.type]?.(e); },
      click() { return this.handlers.click?.({ target: this, currentTarget: this }); },
      append(...xs) { this.children.push(...xs); },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { width: 900, height: 290 }; },
      getContext() { return new Proxy({}, { get: () => () => {} }); },
    };
  }
  const get = key => { if (!elements.has(key)) elements.set(key, element()); return elements.get(key); };
  class AudioContext {
    constructor() { this.state = 'suspended'; this.currentTime = 0; }
    async resume() { this.state = 'running'; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect(x) { return x; } }; }
    createOscillator() {
      const source = { frequency: {}, stopped: false, connect(x) { return x; }, start(t) { this.startTime = t; }, stop(t) { if (t === undefined) this.stopped = true; } };
      sources.push(source); return source;
    }
  }
  const context = vm.createContext({ console, Event, URLSearchParams, DataView, File: globalThis.File,
    performance: { now: () => clock }, AudioContext, devicePixelRatio: 1,
    document: { querySelector: get, getElementById: id => get('#' + id), createElement: element, querySelectorAll: () => [], addEventListener() {} },
    addEventListener() {}, location: { search: '' },
    requestAnimationFrame: () => ++serial, cancelAnimationFrame() {},
    setInterval: fn => { intervals.set(++serial, fn); return serial; }, clearInterval: id => intervals.delete(id),
  });
  context.window = context;
  get('#tempo').value = '100';
  return { context, get, sources, intervals, advance(ms) { clock += ms; for (const fn of [...intervals.values()]) fn(); }, run: code => vm.runInContext(code, context) };
}

const demo = await read('songs/demo-player.js');
const generator = await read('scripts/generate-track-pages.mjs');
const literal = generator.slice(generator.indexOf('const demoPlayerJs = ') + 'const demoPlayerJs = '.length, generator.indexOf('// ---- write demo-player.js ----')).trim().replace(/;$/, '');
assert.equal(vm.runInNewContext(literal), demo, 'generator template must exactly match checked-in demo');

const d = harness();
d.context.TRACK_DATA = { bpm: 60, notes: [[0, 60, 1], [2, 64, 1], [4, 67, 1]] };
d.run(demo);
await d.get('#demoPlay').click();
await new Promise(setImmediate);
assert.equal(d.get('#demoPlay')['aria-label'], 'Pause');
assert.equal(d.sources.length, 3);
await d.get('#demoPlay').click();
await new Promise(setImmediate);
assert.ok(d.sources.every(s => s.stopped), 'pause stops all scheduled audio');
await d.get('#demoPlay').click();
await new Promise(setImmediate);
assert.equal(d.get('#demoPlay')['aria-label'], 'Pause', 'resume starts with existing AudioContext');
assert.equal(d.sources.length, 6);
d.get('#demoProgress').value = '70';
d.get('#demoProgress').dispatchEvent(new Event('input'));
assert.ok(d.sources.slice(0, 6).every(s => s.stopped), 'seek cancels old schedule');
assert.equal(d.sources.length, 7, 'seek does not replay past notes');
await d.get('#demoPlay').click();
await new Promise(setImmediate);
await d.get('#demoPlay').click();
await new Promise(setImmediate);
assert.equal(d.get('#demoPlay')['aria-label'], 'Pause', 'repeated playback works');
await d.get('#demoPlay').click();
await new Promise(setImmediate);

const bytes = await readFile(new URL('songs/twinkle-twinkle/melody.mid', root));
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const p = harness();
p.context.fetch = async () => ({ ok: true, arrayBuffer: async () => buffer });
p.run(await read('app.js'));
await p.get('#practiceStart').click();
assert.equal(p.run('practiceStep'), 1);
assert.equal(p.run('playing'), true);
assert.equal(p.run('activeData.tracks[0].notes[0].pitch'), 60);
await p.get('#practiceNext').click();
assert.equal(p.get('#tempo').value, '70');
assert.equal(p.run('loopA'), 0);
assert.equal(p.run('loopB'), 4.8);
p.advance(8000);
assert.equal(p.run('elapsed'), 0, 'existing A/B transport loops after B');
await p.get('#practiceNext').click();
assert.equal(p.get('#tempo').value, '100');
await p.get('#practiceNext').click();
assert.equal(p.get('#practiceNext').hidden, true);
assert.equal(p.run('playing'), false);
assert.deepEqual(Array.from(p.context.dataLayer, e => e.event), ['practice_start', 'practice_step_complete', 'practice_step_complete', 'practice_step_complete', 'practice_complete']);
await p.get('#practiceStart').click();
assert.equal(p.run('practiceStep'), 1, 'practice can restart');
p.context.upload = { name: 'my-song.mid', size: bytes.length, arrayBuffer: async () => buffer };
await p.run('loadFile(upload)');
assert.equal(p.run('practiceStep'), 0, 'upload exits guided practice');
assert.equal(p.get('#practiceNext').hidden, true);
assert.equal(p.get('#songName').textContent, 'my-song');
await p.run('setPlaying(true)');
assert.equal(p.run('playing'), true, 'uploaded MIDI still plays');
p.run('stopPlayback()');
// A pending example response must not replace a later upload.
let resolveFetch;
p.context.fetch = () => new Promise(resolve => { resolveFetch = resolve; });
const pending = p.get('#practiceStart').click();
await Promise.resolve(); await Promise.resolve();
await p.run('loadFile(upload)');
resolveFetch({ ok: true, arrayBuffer: async () => buffer });
await pending;
assert.equal(p.get('#songName').textContent, 'my-song');
assert.equal(p.run('practiceStep'), 0);
p.context.fetch = async () => ({ ok: false, status: 404 });
await p.get('#practiceStart').click();
assert.match(p.get('#practiceStatus').textContent, /HTTP 404/);
assert.equal(p.get('#practiceNext').hidden, true);
console.log('PASS: template parity; demo play/pause/resume/seek; practice steps, loop, restart, analytics; upload and loading race; fetch failure. Web Audio and DOM mocked.');
