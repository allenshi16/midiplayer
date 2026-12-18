import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Detector = require('../chord-detector/detector-engine.js');
const ChordEngine = require('../chord-chart-maker/chord-engine.js');
const BpmEngine = require('../bpm-finder/bpm-engine.js');

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

// 1. Direct chroma template matching (major, minor, 7th, maj7, m7, dim, aug, sus4)
{
  function makeChroma(pcs) {
    const v = new Float64Array(12);
    for (const pc of pcs) v[pc % 12] = 1;
    return v;
  }
  assert.equal(Detector.matchChromaToChord(makeChroma([0, 4, 7])).symbol, 'C');
  assert.equal(Detector.matchChromaToChord(makeChroma([9, 0, 4])).symbol, 'Am');
  assert.equal(Detector.matchChromaToChord(makeChroma([7, 11, 2, 5])).symbol, 'G7');
  assert.equal(Detector.matchChromaToChord(makeChroma([0, 4, 7, 11])).symbol, 'Cmaj7');
  assert.equal(Detector.matchChromaToChord(makeChroma([2, 5, 9, 0])).symbol, 'Dm7');
  assert.equal(Detector.matchChromaToChord(makeChroma([0, 5, 7])).symbol, 'Csus4');
  assert.equal(Detector.matchChromaToChord(makeChroma([11, 2, 5])).symbol, 'Bdim');
  assert.equal(Detector.matchChromaToChord(makeChroma([0, 4, 8])).symbol, 'Caug');
}

// 2. All 3 built-in synthesized demo audio progressions detect accurately via FFT chroma
{
  const pop = Detector.synthesizeDemoAudio('pop', 22050);
  const popRes = Detector.detectChordsFromPcm(pop.samples, pop.sampleRate);
  assert.equal(popRes.status, 'ok');
  assert.equal(popRes.source, 'audio_chroma');
  assert.deepEqual(popRes.segments.map((s) => s.symbol), ['C', 'G', 'Am', 'F']);
  assert.equal(popRes.key, 'C Major');

  const jazz = Detector.synthesizeDemoAudio('jazz', 22050);
  const jazzRes = Detector.detectChordsFromPcm(jazz.samples, jazz.sampleRate);
  assert.equal(jazzRes.status, 'ok');
  assert.deepEqual(jazzRes.segments.map((s) => s.symbol), ['Dm7', 'G7', 'Cmaj7', 'Am7']);

  const blues = Detector.synthesizeDemoAudio('blues', 22050);
  const bluesRes = Detector.detectChordsFromPcm(blues.samples, blues.sampleRate);
  assert.equal(bluesRes.status, 'ok');
  assert.ok(bluesRes.segments.some((s) => s.symbol === 'A7') && bluesRes.segments.some((s) => s.symbol === 'D7') && bluesRes.segments.some((s) => s.symbol === 'E7'));
}

// 3. Silence & invalid file rejection
{
  const silRes = Detector.detectChordsFromPcm(new Float32Array(22050 * 3), 22050);
  assert.equal(silRes.status, 'silence');
  assert.equal(silRes.segments.length, 0);

  assert.equal(Detector.classifyInputFile('notes.txt', new Uint8Array([1, 2, 3, 4]), 100).ok, false);
  assert.equal(Detector.classifyInputFile('archive.zip', new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 100).ok, false);
  assert.equal(Detector.classifyInputFile('track.mid', new Uint8Array([0x4d, 0x54, 0x68, 0x64]), 100).kind, 'midi');
}

// 4. MIDI chord detection round-trip from ChordEngine exported SMF
{
  const tpl = ChordEngine.cloneTemplate('pop-axis');
  const exp = ChordEngine.exportChartMidi({ ...tpl, sections: [tpl.sections[0]] }, { style: 'block' });
  const midRes = Detector.detectChordsFromMidi(exp.bytes);
  assert.equal(midRes.status, 'ok');
  assert.equal(midRes.source, 'midi_exact_notes');
  assert.equal(midRes.bpm, 110);
  assert.deepEqual(midRes.segments.slice(0, 4).map((s) => s.symbol), ['C', 'G', 'Am', 'F']);

  // Export detected chords back to SMF Type 0 and verify valid header & BPM
  const outMidi = Detector.exportDetectedMidi(midRes, 110);
  const parsed = BpmEngine.parseMidiTempo(outMidi);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.bpm, 110);
}

// 5. Static HTML, JSON-LD, canonical, internal links & sitemap
const html = await read('chord-detector/index.html');
assert.match(html, /<link rel="canonical" href="https:\/\/midiplayeronline\.com\/chord-detector\/" \/>/);
assert.match(html, /<h1>Chord Detector<\/h1>/);
assert.ok(html.includes('12 Pitch Classes &amp; Chord Template Reference'));
assert.ok(html.includes('Audio Chroma Detection vs. MIDI File Chord Analysis'));
assert.ok(html.includes('2026-12-18'));
assert.ok(!/fetch\s*\(\s*['"]https?:\/\//.test(html), 'Chord detector must not upload files');

const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const webApp = ldBlocks.find((x) => x['@type'] === 'WebApplication');
const faqLd = ldBlocks.find((x) => x['@type'] === 'FAQPage');
assert.equal(webApp.url, 'https://midiplayeronline.com/chord-detector/');
assert.equal(webApp.dateModified, '2026-12-18');
assert.equal(faqLd.mainEntity.length, 5);
assert.equal([...html.matchAll(/<div class="faq-item">/g)].length, 5);

const home = await read('index.html');
const ccm = await read('chord-chart-maker/index.html');
const bpm = await read('bpm-finder/index.html');
const sitemap = await read('sitemap.xml');
assert.ok(home.includes('href="/chord-detector/"'));
assert.ok(ccm.includes('href="/chord-detector/"'));
assert.ok(bpm.includes('href="/chord-detector/"'));
assert.match(sitemap, /<loc>https:\/\/midiplayeronline\.com\/chord-detector\/<\/loc>\s*<lastmod>2026-12-18<\/lastmod>/);

console.log('PASS: verified 12-bin FFT chroma templates, 3 synthesized demo progressions, MIDI chord round-trip, silence/invalid rejection, static HTML/JSON-LD, internal links, and sitemap.');
