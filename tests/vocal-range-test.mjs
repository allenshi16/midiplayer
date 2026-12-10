import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const VocalEngine = require('../vocal-range-test/vocal-engine.js');

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

// 1. Known-pitch YIN detection verification (with realistic harmonics)
const knownPitches = [
  { note: 'E2', midi: 40, freq: 82.41 },
  { note: 'C3', midi: 48, freq: 130.81 },
  { note: 'A3', midi: 57, freq: 220.0 },
  { note: 'C4', midi: 60, freq: 261.63 },
  { note: 'A4', midi: 69, freq: 440.0 },
  { note: 'C5', midi: 72, freq: 523.25 },
  { note: 'G5', midi: 79, freq: 783.99 },
];

for (const tc of knownPitches) {
  const tone = VocalEngine.synthesizeTone(tc.freq, 0.1, 44100, 0.4);
  const det = VocalEngine.detectPitch(tone, 44100);
  assert.equal(det.status, 'pitched', `Expected pitched for ${tc.note}, got ${det.status}: ${det.message}`);
  assert.equal(det.midi, tc.midi, `Expected MIDI ${tc.midi} for ${tc.note}, got ${det.midi} (${det.freq} Hz)`);
  assert.equal(det.note, tc.note);
  assert.ok(Math.abs(det.cents) <= 10, `Expected <= 10 cents error for ${tc.note}, got ${det.cents}`);
  assert.ok(det.clarity >= 0.85, `Expected high clarity for ${tc.note}, got ${det.clarity}`);
}

// 2. Silence & background noise rejection
{
  const silence = new Float32Array(4096);
  const resSilent = VocalEngine.detectPitch(silence, 44100);
  assert.equal(resSilent.status, 'silent');
  assert.equal(resSilent.midi, null);

  const noise = VocalEngine.synthesizeNoise(0.1, 44100, 0.25);
  const resNoisy = VocalEngine.detectPitch(noise, 44100);
  assert.equal(resNoisy.status, 'noisy', `Expected noisy for white noise, got ${resNoisy.status} (${resNoisy.note})`);
  assert.equal(resNoisy.midi, null);
}

// 3. Stability tracker: filters transient spikes and locks sustained lowest/highest notes
{
  const tracker = VocalEngine.createStabilityTracker({ minStableFrames: 6, toleranceSemitones: 1 });
  // Inject a 2-frame transient spike at MIDI 38 (should NOT lock)
  for (let i = 0; i < 2; i++) {
    const r = tracker.push({ status: 'pitched', midi: 38 }, 'low');
    assert.equal(r.locked, false);
  }
  assert.equal(tracker.getState().lowestMidi, null, 'Transient 2-frame spike must not lock lowest note');

  // Inject 6 stable frames at C3 (MIDI 48)
  for (let i = 0; i < 6; i++) {
    tracker.push({ status: 'pitched', midi: 48 }, 'low');
  }
  assert.equal(tracker.getState().lowestMidi, 48);

  // Inject 6 noisy frames -> triggers noiseWarning without corrupting lowestMidi
  let lastNoise;
  for (let i = 0; i < 6; i++) {
    lastNoise = tracker.push({ status: 'noisy', midi: null }, 'high');
  }
  assert.equal(lastNoise.noiseWarning, true);
  assert.equal(tracker.getState().lowestMidi, 48);

  // Inject 6 stable frames at G5 (MIDI 79)
  for (let i = 0; i < 6; i++) {
    tracker.push({ status: 'pitched', midi: 79 }, 'high');
  }
  assert.equal(tracker.getState().highestMidi, 79);

  // Summary & verified song recommendations
  const summary = VocalEngine.summarizeRange(48, 79);
  assert.equal(summary.lowNote, 'C3');
  assert.equal(summary.highNote, 'G5');
  assert.equal(summary.semitones, 31);
  assert.equal(summary.octaves, 2.58);
  assert.ok(summary.recommendedSongs.length === 4);
}

// 4. Manual no-microphone mode (swaps inverted low/high safely)
{
  const tracker = VocalEngine.createStabilityTracker();
  const st = tracker.setManual(72, 53);
  assert.equal(st.lowestMidi, 53);
  assert.equal(st.highestMidi, 72);
  const summary = VocalEngine.summarizeRange(st.lowestMidi, st.highestMidi);
  assert.equal(summary.lowNote, 'F3');
  assert.equal(summary.highNote, 'C5');
  assert.equal(summary.semitones, 19);
}

// 5. Static HTML, JSON-LD, analytics events, canonical, internal links & sitemap
const html = await read('vocal-range-test/index.html');
assert.match(html, /<link rel="canonical" href="https:\/\/midiplayeronline\.com\/vocal-range-test\/" \/>/);
assert.match(html, /<h1>Vocal Range Test<\/h1>/);
assert.ok(html.includes('Microphone consent &amp; local privacy'));
assert.ok(html.includes('Manual Keyboard Mode (No Mic)'));
assert.ok(html.includes('vocal_range_start'));
assert.ok(html.includes('vocal_range_step_complete'));
assert.ok(html.includes('vocal_range_complete'));
assert.ok(!/fetch\s*\(\s*['"]https?:\/\//.test(html), 'Vocal range test must not upload audio to external endpoints');

const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const webApp = ldBlocks.find((x) => x['@type'] === 'WebApplication');
const faqLd = ldBlocks.find((x) => x['@type'] === 'FAQPage');
assert.ok(webApp && faqLd, 'Expected WebApplication and FAQPage JSON-LD');
assert.equal(webApp.url, 'https://midiplayeronline.com/vocal-range-test/');
assert.equal(webApp.dateModified, '2026-12-10');
assert.equal(faqLd.mainEntity.length, 5);
assert.equal([...html.matchAll(/<div class="faq-item">/g)].length, 5);

const home = await read('index.html');
const kb = await read('midi-keyboard-online/index.html');
const bpm = await read('bpm-finder/index.html');
const viewer = await read('midi-viewer/index.html');
const sitemap = await read('sitemap.xml');
assert.ok(home.includes('href="/vocal-range-test/"'), 'Homepage must link to /vocal-range-test/');
assert.ok(kb.includes('href="/vocal-range-test/"'), '/midi-keyboard-online/ must link to /vocal-range-test/');
assert.ok(bpm.includes('href="/vocal-range-test/"'), '/bpm-finder/ must link to /vocal-range-test/');
assert.ok(viewer.includes('href="/vocal-range-test/"'), '/midi-viewer/ must link to /vocal-range-test/');
assert.match(sitemap, /<loc>https:\/\/midiplayeronline\.com\/vocal-range-test\/<\/loc>\s*<lastmod>2026-12-10<\/lastmod>/);

console.log('PASS: verified YIN pitch detection (E2–G5), silence/noise rejection, stability gating, manual mode, MIDI song matching, analytics events, static HTML, JSON-LD, internal links, and sitemap.');
