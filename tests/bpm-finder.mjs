import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const BpmEngine = require('../bpm-finder/bpm-engine.js');

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');
const readBin = (p) => readFile(new URL(p, root));

// 1. Known-tempo reproducible PCM samples (90, 120, 140 BPM)
for (const expectedBpm of [90, 120, 140]) {
  const sample = BpmEngine.synthesizeBeatSample(expectedBpm, 8, 22050);
  const res = BpmEngine.estimateBpmFromPcm(sample.samples, sample.sampleRate);
  assert.equal(res.status, 'ok', `Expected status ok for ${expectedBpm} BPM, got ${res.status}: ${res.message}`);
  assert.equal(res.source, 'audio_estimation');
  assert.ok(Math.abs(res.bpm - expectedBpm) <= 1.0, `Expected ~${expectedBpm} BPM, got ${res.bpm}`);
  assert.equal(res.confidenceLevel, 'high', `Expected high confidence for ${expectedBpm} BPM, got ${res.confidenceLevel} (${res.confidence})`);
  assert.ok(Math.abs(res.halfTimeBpm - expectedBpm / 2) <= 0.6, `Expected halfTimeBpm ~${expectedBpm / 2}, got ${res.halfTimeBpm}`);
  assert.ok(Math.abs(res.doubleTimeBpm - expectedBpm * 2) <= 2.0, `Expected doubleTimeBpm ~${expectedBpm * 2}, got ${res.doubleTimeBpm}`);
  assert.ok(res.envelope.length > 0, 'Expected onset envelope buckets');
  assert.ok(res.beatTimes.length >= 6, 'Expected detected beat markers');
}

// 2. Silence detection (exact zeros + near-silence noise)
{
  const silence = BpmEngine.synthesizeSilence(4, 22050);
  const res = BpmEngine.estimateBpmFromPcm(silence.samples, silence.sampleRate);
  assert.equal(res.status, 'silence');
  assert.equal(res.bpm, null);
  assert.equal(res.confidence, 0);

  const quiet = new Float32Array(22050 * 4);
  for (let i = 0; i < quiet.length; i++) quiet[i] = 0.0005 * Math.sin(i * 0.1);
  const resQuiet = BpmEngine.estimateBpmFromPcm(quiet, 22050);
  assert.equal(resQuiet.status, 'silence');
  assert.equal(resQuiet.bpm, null);
}

// 3. Low-confidence sustained drone (no rhythmic transients)
{
  const drone = BpmEngine.synthesizeAmbientDrone(6, 22050);
  const res = BpmEngine.estimateBpmFromPcm(drone.samples, drone.sampleRate);
  assert.equal(res.status, 'low_confidence', `Expected low_confidence for drone, got ${res.status} (${res.bpm})`);
  assert.equal(res.confidenceLevel, 'low');
}

// 4. Too-short clip detection
{
  const shortClip = BpmEngine.synthesizeBeatSample(120, 1.0, 22050);
  const res = BpmEngine.estimateBpmFromPcm(shortClip.samples, shortClip.sampleRate);
  assert.equal(res.status, 'too_short');
  assert.equal(res.bpm, null);
}

// 5. Unsupported formats & magic bytes rejection
{
  const txt = BpmEngine.classifyFile('notes.txt', new Uint8Array([0x68, 0x65, 0x6c, 0x6c]));
  assert.equal(txt.ok, false);
  assert.equal(txt.kind, 'unsupported');

  const zip = BpmEngine.classifyFile('archive.zip', new Uint8Array([0x50, 0x4b, 0x03, 0x04]));
  assert.equal(zip.ok, false);
  assert.match(zip.error, /ZIP/i);

  const rmi = BpmEngine.classifyFile('legacy.rmi', new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x52, 0x4d, 0x49, 0x44]));
  assert.equal(rmi.ok, false);
  assert.match(rmi.error, /\.rmi/i);

  const wav = BpmEngine.classifyFile('beat.wav', new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]));
  assert.equal(wav.ok, true);
  assert.equal(wav.kind, 'audio');
}

// 6. Real MIDI meta-event reading (distinct from audio estimation)
{
  const weWishBytes = await readBin('songs/we-wish-you-a-merry-christmas/melody.mid');
  const cls = BpmEngine.classifyFile('melody.mid', weWishBytes);
  assert.equal(cls.ok, true);
  assert.equal(cls.kind, 'midi');
  const res120 = BpmEngine.parseMidiTempo(weWishBytes);
  assert.equal(res120.status, 'ok');
  assert.equal(res120.source, 'midi_meta');
  assert.equal(res120.bpm, 120);
  assert.equal(res120.confidenceLevel, 'exact');

  const silentNightBytes = await readBin('songs/silent-night/melody.mid');
  const res70 = BpmEngine.parseMidiTempo(silentNightBytes);
  assert.equal(res70.status, 'ok');
  assert.equal(res70.source, 'midi_meta');
  assert.equal(res70.bpm, 70);
  assert.equal(res70.confidenceLevel, 'exact');
}

// 7. Static HTML, JSON-LD, canonical, internal links & sitemap checks
const bpmHtml = await read('bpm-finder/index.html');
assert.match(bpmHtml, /<link rel="canonical" href="https:\/\/midiplayeronline\.com\/bpm-finder\/" \/>/);
assert.match(bpmHtml, /<h1>BPM Finder<\/h1>/);
assert.ok(bpmHtml.includes('Reproducible Known-Tempo Samples'));
assert.ok(bpmHtml.includes('Audio BPM Estimation vs. MIDI Tempo Meta Events'));
assert.ok(bpmHtml.includes('Half-time') && bpmHtml.includes('Double-time'));
assert.ok(!/fetch\s*\(\s*['"]https?:\/\//.test(bpmHtml), 'BPM finder must not upload audio to external endpoints');

const ldBlocks = [...bpmHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const webApp = ldBlocks.find((x) => x['@type'] === 'WebApplication');
const faqLd = ldBlocks.find((x) => x['@type'] === 'FAQPage');
assert.ok(webApp && faqLd, 'Expected WebApplication and FAQPage JSON-LD');
assert.equal(webApp.url, 'https://midiplayeronline.com/bpm-finder/');
assert.equal(webApp.dateModified, '2026-12-06');
assert.equal(faqLd.mainEntity.length, 5);
assert.equal([...bpmHtml.matchAll(/<div class="faq-item">/g)].length, 5);

const home = await read('index.html');
const viewer = await read('midi-viewer/index.html');
const mp3ToMidi = await read('mp3-to-midi/index.html');
const midiToMp3 = await read('midi-to-mp3/index.html');
const sitemap = await read('sitemap.xml');
assert.ok(home.includes('href="/bpm-finder/"'), 'Homepage must link to /bpm-finder/');
assert.ok(viewer.includes('href="/bpm-finder/"'), '/midi-viewer/ must link to /bpm-finder/');
assert.ok(mp3ToMidi.includes('href="/bpm-finder/"'), '/mp3-to-midi/ must link to /bpm-finder/');
assert.ok(midiToMp3.includes('href="/bpm-finder/"'), '/midi-to-mp3/ must link to /bpm-finder/');
assert.match(sitemap, /<loc>https:\/\/midiplayeronline\.com\/bpm-finder\/<\/loc>\s*<lastmod>2026-12-06<\/lastmod>/);

console.log('PASS: verified BPM estimation (90/120/140 BPM), silence, low-confidence drone, too-short clip, unsupported formats, exact MIDI meta-event reading, static HTML, JSON-LD, internal links, and sitemap.');
