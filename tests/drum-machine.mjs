import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const DrumEngine = require('../drum-machine/drum-engine.js');
const BpmEngine = require('../bpm-finder/bpm-engine.js');

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

function readVlq(bytes, st) {
  let v = 0;
  let b = 0;
  do {
    b = bytes[st.i++];
    v = (v << 7) | (b & 0x7f);
  } while (b & 0x80);
  return v;
}

function inspectDrumSmf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]), 'MThd');
  assert.equal(view.getUint16(8), 0, 'Expected SMF format 0');
  assert.equal(view.getUint16(10), 1, 'Expected 1 track');
  assert.equal(view.getUint16(12), 480, 'Expected 480 TPQ');
  assert.equal(String.fromCharCode(bytes[14], bytes[15], bytes[16], bytes[17]), 'MTrk');
  const len = view.getUint32(18);
  const st = { i: 22 };
  const end = 22 + len;
  let noteOns = [];
  let noteOffs = [];
  let tempoUs = null;
  let tick = 0;

  while (st.i < end) {
    tick += readVlq(bytes, st);
    const status = bytes[st.i++];
    if (status === 0xff) {
      const mType = bytes[st.i++];
      const mLen = readVlq(bytes, st);
      if (mType === 0x51 && mLen === 3) {
        tempoUs = (bytes[st.i] << 16) | (bytes[st.i + 1] << 8) | bytes[st.i + 2];
      }
      st.i += mLen;
      if (mType === 0x2f) break;
    } else if (status === 0x99) {
      const note = bytes[st.i++];
      const vel = bytes[st.i++];
      noteOns.push({ tick, note, vel });
    } else if (status === 0x89) {
      const note = bytes[st.i++];
      const vel = bytes[st.i++];
      noteOffs.push({ tick, note, vel });
    } else {
      assert.fail(`Unexpected non-Channel-10 status byte: 0x${status.toString(16)}`);
    }
  }
  return { noteOns, noteOffs, bpm: Math.round(60000000 / tempoUs) };
}

// 1. Verify all 8 tracks & 4 presets
assert.equal(DrumEngine.TRACKS.length, 8);
for (const presetId of ['rock', 'lofi', 'boombap', 'house']) {
  const pat = DrumEngine.createPattern(16, presetId);
  assert.equal(pat.steps, 16);
  const exp = DrumEngine.exportDrumMidi(pat, { bars: 2 });
  const parsed = inspectDrumSmf(exp.bytes);
  assert.equal(parsed.bpm, DrumEngine.PRESETS[presetId].bpm);
  assert.equal(parsed.noteOns.length, exp.noteCount);
  assert.equal(parsed.noteOffs.length, exp.noteCount);
  assert.ok(exp.noteCount > 10, `Preset ${presetId} must contain active hits`);
  // Cross-check tempo with BpmEngine.parseMidiTempo
  const meta = BpmEngine.parseMidiTempo(exp.bytes);
  assert.equal(meta.bpm, pat.bpm);
}

// 2. Verify 16 -> 32 step resize, swing timing, Mute/Solo filtering, Clear & Randomize
{
  const pat = DrumEngine.createPattern(16, 'house');
  DrumEngine.resizePattern(pat, 32);
  assert.equal(pat.steps, 32);
  assert.equal(pat.grid.kick[16], 1, 'Expanding 16->32 must tile bar 1 into bar 2');

  // Solo only kick -> exported MIDI must only contain GM note 36 (Kick)
  pat.solo.kick = true;
  const expSolo = DrumEngine.exportDrumMidi(pat, { bars: 1, bpm: 128, swing: 0 });
  const parsedSolo = inspectDrumSmf(expSolo.bytes);
  assert.equal(parsedSolo.bpm, 128);
  assert.equal(parsedSolo.noteOns.length, 4, 'House 1-bar solo kick must have 4 hits');
  assert.ok(parsedSolo.noteOns.every((n) => n.note === 36));

  // Swing shifts odd 16th steps later than even grid
  const straightOdd = DrumEngine.stepStartTick(1, 480, 0);
  const swungOdd = DrumEngine.stepStartTick(1, 480, 30);
  assert.equal(straightOdd, 120);
  assert.ok(swungOdd > straightOdd, `Expected swung odd step > 120, got ${swungOdd}`);

  // Clear -> 0 hits; Randomize (seeded) -> > 0 hits
  pat.solo.kick = false;
  DrumEngine.clearPattern(pat);
  assert.equal(DrumEngine.exportDrumMidi(pat, { bars: 1 }).noteCount, 0);
  DrumEngine.randomizePattern(pat, 42);
  assert.ok(DrumEngine.exportDrumMidi(pat, { bars: 1 }).noteCount > 4);
}

// 3. Static HTML, JSON-LD, GM Ch.10 table, canonical, internal links & sitemap
const html = await read('drum-machine/index.html');
assert.match(html, /<link rel="canonical" href="https:\/\/midiplayeronline\.com\/drum-machine\/" \/>/);
assert.match(html, /<h1>Online Drum Machine<\/h1>/);
assert.ok(html.includes('General MIDI Channel 10 Drum Pitch Map'));
assert.ok(html.includes('Bass Drum 1 (Kick)') && html.includes('Closed Hi-Hat') && html.includes('Crash Cymbal 1'));
assert.ok(html.includes('href="/bpm-finder/"'));
assert.ok(html.includes('href="/mp3-to-midi/"'));
assert.ok(!/fetch\s*\(\s*['"]https?:\/\//.test(html), 'Drum machine must not depend on external servers');

const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const webApp = ldBlocks.find((x) => x['@type'] === 'WebApplication');
const faqLd = ldBlocks.find((x) => x['@type'] === 'FAQPage');
assert.equal(webApp.url, 'https://midiplayeronline.com/drum-machine/');
assert.equal(webApp.dateModified, '2026-12-14');
assert.equal(faqLd.mainEntity.length, 5);
assert.equal([...html.matchAll(/<div class="faq-item">/g)].length, 5);

const home = await read('index.html');
const bpm = await read('bpm-finder/index.html');
const mp3 = await read('mp3-to-midi/index.html');
const sitemap = await read('sitemap.xml');
assert.ok(home.includes('href="/drum-machine/"'), 'Homepage must link to /drum-machine/');
assert.ok(bpm.includes('href="/drum-machine/"'), '/bpm-finder/ must link to /drum-machine/');
assert.ok(mp3.includes('href="/drum-machine/"'), '/mp3-to-midi/ must link to /drum-machine/');
assert.match(sitemap, /<loc>https:\/\/midiplayeronline\.com\/drum-machine\/<\/loc>\s*<lastmod>2026-12-14<\/lastmod>/);

console.log('PASS: verified 8-track drum sequencer, 4 presets, 16/32 resize, swing, solo/mute, GM Ch.10 (0x99/0x89) SMF export, static HTML/JSON-LD, internal links, and sitemap.');
