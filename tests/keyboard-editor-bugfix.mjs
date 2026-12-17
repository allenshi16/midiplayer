import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

function extractLastScript(html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0, 'Expected inline script');
  return scripts.at(-1)[1];
}

// =========================================================================
// 1. /midi-keyboard-online/ — Black key visibility & seam alignment test
// =========================================================================
{
  const kbHtml = await read('midi-keyboard-online/index.html');
  assert.ok(kbHtml.includes('class="kb-shell"'), 'Container class typo .kbshell must be fixed to .kb-shell');
  assert.ok(kbHtml.includes('transform:translateX(-50%)'), 'Black keys must center on their white-key seams');
  const script = extractLastScript(kbHtml);

  const elements = new Map();
  function makeEl(tag = 'div') {
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      style: {},
      dataset: {},
      children: [],
      textContent: '',
      value: '3',
      listeners: {},
      classList: {
        set: new Set(),
        toggle(c, f) { f ? this.set.add(c) : this.set.delete(c); },
      },
      set innerHTML(v) { if (v === '') this.children = []; },
      appendChild(c) { this.children.push(c); return c; },
      addEventListener(t, fn) { this.listeners[t] = fn; },
      setAttribute() {},
    };
    return el;
  }
  const getById = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl());
    return elements.get(id);
  };
  getById('octaveSelect').value = '3';
  getById('soundSelect').value = 'triangle';
  getById('volumeSlider').value = '60';

  const ctx = vm.createContext({
    console,
    setTimeout: () => 0,
    document: {
      getElementById: getById,
      createElement: makeEl,
      querySelector: () => null,
      addEventListener: () => {},
    },
    window: {},
  });
  ctx.window = ctx;
  vm.runInContext(script, ctx);

  const expectedSeams = [1, 2, 4, 5, 6, 8, 9, 11, 12, 13];
  for (const baseOctave of ['2', '3', '4', '5']) {
    getById('octaveSelect').value = baseOctave;
    getById('octaveSelect').listeners.change({ target: { value: baseOctave } });
    const piano = getById('piano');
    assert.equal(piano.children.length, 1, 'Piano must wrap keys inside .piano-keys');
    const track = piano.children[0];
    assert.equal(track.className, 'piano-keys');
    const whites = track.children.filter((c) => c.className === 'white-key');
    const blacks = track.children.filter((c) => c.className === 'black-key');
    assert.equal(whites.length, 14, 'Expected 14 white keys');
    assert.equal(blacks.length, 10, 'Expected 10 black keys');

    let prevLeft = -1;
    let hintCount = 0;
    blacks.forEach((bk, idx) => {
      const leftPct = parseFloat(bk.style.left);
      const expectedPct = (expectedSeams[idx] / 14) * 100;
      assert.ok(leftPct > 0 && leftPct < 100, `Black key ${idx} left (${leftPct}%) must be visible inside (0%, 100%)`);
      assert.ok(leftPct > prevLeft, `Black key ${idx} must be strictly right of previous key`);
      assert.ok(Math.abs(leftPct - expectedPct) < 0.01, `Black key ${idx} expected ${expectedPct.toFixed(4)}%, got ${leftPct}%`);
      prevLeft = leftPct;
      if (bk.children.some((ch) => ch.className === 'kb-hint')) hintCount++;
    });
    assert.equal(hintCount, 5, 'Keyboard shortcut hints W/E/T/Y/U must only appear on octave-0 black keys');
  }
}

// =========================================================================
// 2. /midi-editor-online/ — Playhead & audio speed sync across 0.25x..2.0x
// =========================================================================
{
  const edHtml = await read('midi-editor-online/index.html');
  const script = extractLastScript(edHtml);

  const elements = new Map();
  let drawnPlayheadX = null;
  let audioTime = 0;
  let rafCb = null;
  const createdOscs = [];

  const mockCtx2d = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: '',
    textBaseline: '',
    setTransform() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    fillText() {},
    beginPath() {},
    moveTo(x, y) {
      if (this.strokeStyle === '#e76d52' && this.lineWidth === 2 && y === 22 && drawnPlayheadX === null) {
        drawnPlayheadX = x;
      }
    },
    lineTo() {},
    stroke() {},
    fill() {},
  };

  function makeEl(id) {
    return {
      id,
      style: { width: '1004px', height: '480px' },
      width: 1004,
      height: 480,
      value: '100',
      textContent: '',
      listeners: {},
      parentElement: { getBoundingClientRect: () => ({ width: 1004, height: 480 }) },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1004, height: 480 }),
      getContext: () => mockCtx2d,
      addEventListener(t, fn) { this.listeners[t] = fn; },
      click() {},
    };
  }
  const getById = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  };

  class MockAudioContext {
    constructor() { this.state = 'running'; }
    get currentTime() { return audioTime; }
    resume() {}
    createGain() {
      return { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect(x) { return x; } };
    }
    createOscillator() {
      const osc = {
        type: '',
        frequency: { value: 0 },
        startedAt: null,
        stoppedAt: null,
        stoppedManually: false,
        connect(x) { return x; },
        start(t) { this.startedAt = t; },
        stop(t) { if (t === undefined) this.stoppedManually = true; else this.stoppedAt = t; },
      };
      createdOscs.push(osc);
      return osc;
    }
  }

  const ctx = vm.createContext({
    console,
    Uint8Array,
    Blob: globalThis.Blob,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    AudioContext: MockAudioContext,
    devicePixelRatio: 1,
    innerHeight: 900,
    performance: { now: () => audioTime * 1000 },
    requestAnimationFrame: (fn) => { rafCb = fn; return 1; },
    cancelAnimationFrame: () => { rafCb = null; },
    addEventListener: () => {},
    document: {
      getElementById: getById,
      createElement: () => makeEl('tmp'),
      addEventListener: () => {},
    },
  });
  ctx.window = ctx;
  vm.runInContext(script, ctx);

  // Add a note at beat 0 and a note at beat 8 on the 32-beat grid (LABEL_W=44, width=1004 => gridW=960 => beatW=30px)
  const canvas = getById('editorCanvas');
  canvas.listeners.mousedown({ clientX: 44 + 0 * 30 + 5, clientY: 120 }); // beat 0
  canvas.listeners.mousedown({ clientX: 44 + 8 * 30 + 5, clientY: 120 }); // beat 8

  for (const speedPct of [25, 50, 75, 100, 125, 150, 200]) {
    const factor = speedPct / 100;
    createdOscs.length = 0;
    audioTime = 10.0;
    getById('tempoRange').value = String(speedPct);
    getById('tempoRange').listeners.input();
    getById('playBtn').listeners.click(); // startPlay

    assert.equal(createdOscs.length, 2, `Expected 2 scheduled oscillators at ${speedPct}%`);
    const note8AudioStart = createdOscs[1].startedAt; // exact Web Audio time when beat 8 sounds
    const expectedNote8AudioStart = 10.0 + 0.05 + 8 * (60 / (120 * factor));
    assert.ok(Math.abs(note8AudioStart - expectedNote8AudioStart) < 1e-6, `Audio schedule mismatch at ${speedPct}%`);

    // Advance Web Audio clock to the exact moment beat 8 triggers and render playhead
    audioTime = note8AudioStart;
    drawnPlayheadX = null;
    rafCb();
    const expectedPlayheadX = 44 + 8 * 30; // exact pixel of beat 8!
    assert.ok(
      Math.abs(drawnPlayheadX - expectedPlayheadX) < 0.01,
      `Playhead desync at ${speedPct}% speed: expected x=${expectedPlayheadX} (beat 8), got x=${drawnPlayheadX}`
    );

    // Stop playback and confirm all oscillators are stopped
    getById('playBtn').listeners.click();
    assert.ok(createdOscs.every((o) => o.stoppedManually), `Stop must silence oscillators at ${speedPct}%`);
  }

  // Live speed change mid-playback: start at 100%, advance to beat 4, switch to 50%, advance to beat 8
  createdOscs.length = 0;
  audioTime = 50.0;
  getById('tempoRange').value = '100';
  getById('tempoRange').listeners.input();
  getById('playBtn').listeners.click();
  audioTime = 50.05 + 4 * (60 / 120); // beat 4 at 100%
  drawnPlayheadX = null;
  rafCb();
  assert.ok(Math.abs(drawnPlayheadX - (44 + 4 * 30)) < 0.01, 'Playhead must sit at beat 4 before live tempo change');
  getById('tempoRange').value = '50';
  getById('tempoRange').listeners.input(); // reschedules remaining note (beat 8) from beat 4 at 50%
  const rescheduledBeat8 = createdOscs.at(-1);
  audioTime = rescheduledBeat8.startedAt;
  drawnPlayheadX = null;
  rafCb();
  assert.ok(Math.abs(drawnPlayheadX - (44 + 8 * 30)) < 0.01, 'Playhead must remain locked to beat 8 after live tempo change to 50%');
  getById('playBtn').listeners.click();
}

console.log('PASS: verified /midi-keyboard-online/ all 10 black keys across 4 octaves (C2–B6) and /midi-editor-online/ playhead-audio sync across 25%–200% speeds + live tempo change.');
