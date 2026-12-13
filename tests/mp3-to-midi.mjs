import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Mp3Engine = require('../mp3-to-midi/mp3-to-midi-engine.js');
const BpmEngine = require('../bpm-finder/bpm-engine.js');

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

// 1. Built-in Twinkle sample (100 BPM, 7 notes: C4 C4 G4 G4 A4 A4 G4)
{
  const sample = Mp3Engine.synthesizeSample('twinkle', 22050);
  const res = Mp3Engine.transcribePcmToMidi(sample.samples, sample.sampleRate, { bpm: 100 });
  assert.equal(res.status, 'ok', `Expected ok for twinkle sample, got ${res.status}: ${res.message}`);
  assert.equal(res.noteCount, 7, `Expected 7 notes for twinkle, got ${res.noteCount}: ${res.notes.map((n) => n.pitch)}`);
  assert.deepEqual(res.notes.map((n) => n.pitch), sample.expectedNotes);
  assert.equal(res.pitchRange, 'C4–A4');
  assert.equal(res.confidenceLevel, 'high');
  assert.ok(res.midiBytes instanceof Uint8Array && res.midiBytes.length > 40);
  // Verify exported SMF binary via BpmEngine.parseMidiTempo
  const parsed = BpmEngine.parseMidiTempo(res.midiBytes);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.format, 0);
  assert.equal(parsed.trackCount, 1);
  assert.equal(parsed.bpm, 100);
}

// 2. Built-in C Major Arpeggio sample (120 BPM, 8 notes) + 1/8 quantization
{
  const sample = Mp3Engine.synthesizeSample('arpeggio', 22050);
  const res = Mp3Engine.transcribePcmToMidi(sample.samples, sample.sampleRate, { bpm: 120, quantize: '1/8' });
  assert.equal(res.status, 'ok');
  assert.equal(res.noteCount, 8, `Expected 8 notes for arpeggio, got ${res.noteCount}`);
  assert.deepEqual(res.notes.map((n) => n.pitch), sample.expectedNotes);
  assert.equal(res.pitchRange, 'C4–C5');
  assert.equal(res.quantize, '1/8');
  const parsed = BpmEngine.parseMidiTempo(res.midiBytes);
  assert.equal(parsed.bpm, 120);
}

// 3. Silence handling
{
  const sil = Mp3Engine.synthesizeSample('silence', 22050);
  const res = Mp3Engine.transcribePcmToMidi(sil.samples, sil.sampleRate);
  assert.equal(res.status, 'silence');
  assert.equal(res.notes.length, 0);
  assert.equal(res.midiBytes, null);
}

// 4. Invalid / unsupported input rejection
{
  const mid = Mp3Engine.classifyAudioFile('song.mid', new Uint8Array([0x4d, 0x54, 0x68, 0x64]), 512);
  assert.equal(mid.ok, false);
  assert.match(mid.error, /MIDI/i);

  const zip = Mp3Engine.classifyAudioFile('bundle.zip', new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 1024);
  assert.equal(zip.ok, false);
  assert.match(zip.error, /ZIP/i);

  const txt = Mp3Engine.classifyAudioFile('notes.txt', new Uint8Array([0x61, 0x62, 0x63, 0x64]), 100);
  assert.equal(txt.ok, false);

  const huge = Mp3Engine.classifyAudioFile('huge.wav', null, 60 * 1024 * 1024);
  assert.equal(huge.ok, false);
  assert.match(huge.error, /50 MB/);
}

// 5. Static HTML, JSON-LD, canonical, suitability table, internal links & sitemap
const html = await read('mp3-to-midi/index.html');
assert.match(html, /<link rel="canonical" href="https:\/\/midiplayeronline\.com\/mp3-to-midi\/" \/>/);
assert.ok(html.includes('Audio Type Suitability: Monophonic vs. Polyphonic Reality'));
assert.ok(html.includes('Try Twinkle melody (100 BPM)'));
assert.ok(html.includes('Try C Major arpeggio (120 BPM)'));
assert.ok(html.includes('href="/bpm-finder/"'));
assert.ok(html.includes('href="/vocal-range-test/"'));
assert.ok(html.includes('href="/songs/public-domain/"'));
assert.ok(!/fetch\s*\(\s*['"]https?:\/\//.test(html), 'MP3 to MIDI must not upload audio');

const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const webApp = ldBlocks.find((x) => x['@type'] === 'WebApplication');
const faqLd = ldBlocks.find((x) => x['@type'] === 'FAQPage');
assert.equal(webApp.url, 'https://midiplayeronline.com/mp3-to-midi/');
assert.equal(webApp.dateModified, '2026-12-13');
assert.equal(faqLd.mainEntity.length, 6);
assert.equal([...html.matchAll(/<div class="faq-item">/g)].length, 6);

const sitemap = await read('sitemap.xml');
assert.match(sitemap, /<loc>https:\/\/midiplayeronline\.com\/mp3-to-midi\/<\/loc>\s*<lastmod>2026-12-13<\/lastmod>/);

// 6. Orfeo reciprocal link check in both generator and generated /songs/public-domain/
const gen = await read('scripts/generate-track-pages.mjs');
const pd = await read('songs/public-domain/index.html');
assert.ok(gen.includes('https://orfeo.cc/'), 'Generator must include Orfeo link');
assert.ok(pd.includes('https://orfeo.cc/'), 'songs/public-domain/index.html must include Orfeo link');

console.log('PASS: verified YIN MP3-to-MIDI (Twinkle 7 notes, Arpeggio 8 notes + 1/8 quantize + SMF export), silence, unsupported inputs, static HTML/JSON-LD, sitemap, and Orfeo link.');
