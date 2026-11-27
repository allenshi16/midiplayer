import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const readBin = (path) => readFile(new URL(path, root));

function readVlq(bytes, state) {
  let value = 0;
  let byte = 0;
  let count = 0;
  do {
    assert.ok(state.offset < state.end && count < 4, 'Invalid MIDI VLQ');
    byte = bytes[state.offset++];
    value = (value << 7) | (byte & 0x7f);
    count += 1;
  } while (byte & 0x80);
  return value;
}

function parseSmf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]), 'MThd');
  const headerLen = view.getUint32(4);
  const format = view.getUint16(8);
  const trackCount = view.getUint16(10);
  const division = view.getUint16(12);
  let offset = 8 + headerLen;
  let tempoUs = 500000;
  let noteCount = 0;
  let minPitch = 127;
  let maxPitch = 0;
  let lastNoteTick = 0;
  for (let t = 0; t < trackCount; t++) {
    assert.equal(String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]), 'MTrk');
    const len = view.getUint32(offset + 4);
    const state = { offset: offset + 8, end: offset + 8 + len };
    let tick = 0;
    let running = 0;
    while (state.offset < state.end) {
      tick += readVlq(bytes, state);
      let status = bytes[state.offset++];
      if (status < 0x80) {
        state.offset -= 1;
        status = running;
      } else if (status < 0xf0) {
        running = status;
      }
      if (status === 0xff) {
        const metaType = bytes[state.offset++];
        const metaLen = readVlq(bytes, state);
        if (metaType === 0x51 && metaLen === 3) {
          tempoUs = (bytes[state.offset] << 16) | (bytes[state.offset + 1] << 8) | bytes[state.offset + 2];
        }
        state.offset += metaLen;
        if (metaType === 0x2f) break;
      } else if (status === 0xf0 || status === 0xf7) {
        state.offset += readVlq(bytes, state);
      } else {
        const type = status & 0xf0;
        const d1 = bytes[state.offset++];
        const d2 = (type === 0xc0 || type === 0xd0) ? 0 : bytes[state.offset++];
        if (type === 0x90 && d2 > 0) {
          noteCount += 1;
          minPitch = Math.min(minPitch, d1);
          maxPitch = Math.max(maxPitch, d1);
        }
        if (type === 0x80 || type === 0x90) lastNoteTick = Math.max(lastNoteTick, tick);
      }
    }
    offset += 8 + len;
  }
  return {
    format,
    trackCount,
    division,
    bpm: Math.round(60000000 / tempoUs),
    noteCount,
    durationSec: ((lastNoteTick / division) * (tempoUs / 1000000)).toFixed(1),
    minPitch,
    maxPitch,
    byteLength: bytes.byteLength,
  };
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (p) => `${NOTE_NAMES[p % 12]}${Math.floor(p / 12) - 1}`;

const trackData = JSON.parse(await read('scripts/track-data.json'));
const html = await read('songs/public-domain/index.html');
const sitemap = await read('sitemap.xml');

// 1. JSON-LD & visible metadata parity
const ldMatches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
assert.equal(ldMatches.length, 3, 'Expected Organization, CollectionPage, FAQPage JSON-LD blocks');
const schemas = ldMatches.map((m) => JSON.parse(m[1]));
const collectionLd = schemas.find((s) => s['@type'] === 'CollectionPage');
const faqLd = schemas.find((s) => s['@type'] === 'FAQPage');
assert.ok(collectionLd, 'CollectionPage JSON-LD missing');
assert.ok(faqLd, 'FAQPage JSON-LD missing');
assert.equal(collectionLd.dateModified, '2026-11-27');
assert.equal(collectionLd.numberOfItems, trackData.tracks.length);
assert.match(html, /<time datetime="2026-11-27">2026-11-27<\/time>/);
assert.match(sitemap, /<loc>https:\/\/midiplayeronline\.com\/songs\/public-domain\/<\/loc>\s*<lastmod>2026-11-27<\/lastmod>/);

const visibleFaqQuestions = [...html.matchAll(/<div class="faq-item">\s*<h3>([\s\S]*?)<\/h3>/g)].map((m) => m[1]);
assert.equal(faqLd.mainEntity.length, 5);
assert.equal(visibleFaqQuestions.length, 5);

// 2. Static table rows & real melody.mid verification
const tableMatch = html.match(/<table class="spec-table">[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/);
assert.ok(tableMatch, 'Specification table missing in static HTML');
const rows = [...tableMatch[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
assert.equal(rows.length, trackData.tracks.length, 'Specification table row count must equal track count');

for (let i = 0; i < trackData.tracks.length; i++) {
  const track = trackData.tracks[i];
  const row = rows[i];
  const midBytes = await readBin(`songs/${track.slug}/melody.mid`);
  const spec = parseSmf(midBytes);
  assert.equal(spec.format, 0);
  assert.equal(spec.trackCount, 1);
  assert.equal(spec.noteCount, track.notes.length);
  assert.equal(spec.bpm, track.bpm);

  const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
  assert.equal(cells.length, 11, `Row ${track.slug} must have 11 columns`);
  assert.ok(cells[0].includes(`href="/songs/${track.slug}/"`), `Row ${track.slug} missing song link`);
  assert.equal(cells[4], 'SMF Type 0 (1 track)');
  assert.equal(cells[5], String(spec.bpm));
  assert.equal(cells[6], String(spec.noteCount));
  assert.equal(cells[7], `${spec.durationSec}s`);
  assert.equal(cells[8], `${noteName(spec.minPitch)}–${noteName(spec.maxPitch)}`);
  assert.equal(cells[9], `${spec.byteLength} B`);
  assert.ok(cells[10].includes(`href="/songs/${track.slug}/melody.mid"`), `Row ${track.slug} missing .mid link`);
  assert.ok(cells[10].includes(`href="/?mid=/songs/${track.slug}/melody.mid&amp;name=${encodeURIComponent(track.title)}#player"`), `Row ${track.slug} missing player link`);
}

// 3. Static internal links verification (paths under /songs/public-domain/)
const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
for (const href of hrefs) {
  if (href.startsWith('http') || href.startsWith('#') || href.startsWith('/?')) continue;
  const clean = href.split('#')[0].split('?')[0];
  const rel = clean.startsWith('/') ? clean.slice(1) : clean;
  const target = rel.endsWith('/') ? `${rel}index.html` : (rel === '' ? 'index.html' : rel);
  await access(new URL(target, root));
}

// 4. Citation block static presence & copy script behavior
const plainMatch = html.match(/<code id="cite-plain">([\s\S]*?)<\/code>/);
const htmlMatch = html.match(/<code id="cite-html">([\s\S]*?)<\/code>/);
assert.ok(plainMatch && htmlMatch, 'Static citation snippets must be present in HTML');
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const plainText = decode(plainMatch[1]);
const htmlSnippet = decode(htmlMatch[1]);
assert.ok(plainText.includes('https://midiplayeronline.com/songs/public-domain/'));
assert.ok(htmlSnippet.includes('<a href="https://midiplayeronline.com/songs/public-domain/">'));

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const copyScript = scripts.at(-1)?.[1] || '';
assert.ok(copyScript.includes('cite-copy-btn'), 'Copy handler script missing');

const copied = [];
const buttons = [
  { hidden: true, textContent: 'Copy plain text', attrs: { 'data-copy-target': 'cite-plain' }, listeners: {}, getAttribute(k) { return this.attrs[k]; }, addEventListener(t, fn) { this.listeners[t] = fn; } },
  { hidden: true, textContent: 'Copy HTML', attrs: { 'data-copy-target': 'cite-html' }, listeners: {}, getAttribute(k) { return this.attrs[k]; }, addEventListener(t, fn) { this.listeners[t] = fn; } },
];
const statusEl = { textContent: '' };
const codeEls = { 'cite-plain': { textContent: plainText }, 'cite-html': { textContent: htmlSnippet } };
const ctx = vm.createContext({
  setTimeout: () => 0,
  navigator: { clipboard: { writeText: async (txt) => { copied.push(txt); } } },
  document: {
    getElementById: (id) => (id === 'cite-copy-status' ? statusEl : codeEls[id] || null),
    querySelectorAll: (sel) => (sel === '.cite-copy-btn' ? buttons : []),
  },
});
vm.runInContext(copyScript, ctx);
assert.equal(buttons[0].hidden, false);
assert.equal(buttons[1].hidden, false);
buttons[0].listeners.click();
buttons[1].listeners.click();
await new Promise(setImmediate);
assert.deepEqual(copied, [plainText, htmlSnippet]);
assert.equal(buttons[0].textContent, 'Copied!');
assert.equal(buttons[1].textContent, 'Copied!');

console.log(`PASS: verified ${trackData.tracks.length} static specification rows against melody.mid binaries, all links, JSON-LD parity, and citation copy snippets.`);
