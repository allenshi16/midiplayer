import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ChordEngine = require('../chord-chart-maker/chord-engine.js');
const BpmEngine = require('../bpm-finder/bpm-engine.js');

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');

// 1. Chord parsing: triads, 7ths, sus/add, slash chords, rests, and invalid symbols
{
  const c = ChordEngine.parseChord('C');
  assert.equal(c.valid, true);
  assert.deepEqual(c.intervals, [0, 4, 7]);
  assert.equal(c.bassPc, 0);

  const am7 = ChordEngine.parseChord('Am7');
  assert.equal(am7.valid, true);
  assert.deepEqual(am7.intervals, [0, 3, 7, 10]);

  const fmaj7 = ChordEngine.parseChord('Fmaj7');
  assert.equal(fmaj7.valid, true);
  assert.deepEqual(fmaj7.intervals, [0, 4, 7, 11]);

  const gOverB = ChordEngine.parseChord('G/B');
  assert.equal(gOverB.valid, true);
  assert.equal(gOverB.rootPc, 7);
  assert.equal(gOverB.bassPc, 11);
  assert.equal(gOverB.midiNotes[0], 59, 'Slash bass B3 should be MIDI 59');

  const rest = ChordEngine.parseChord('N.C.');
  assert.equal(rest.valid, true);
  assert.equal(rest.isRest, true);

  const bad = ChordEngine.parseChord('Hmaj7');
  assert.equal(bad.valid, false);
}

// 2. Transposition (including slash chords & key spelling)
{
  assert.equal(ChordEngine.transposeChord('G/B', 2, false), 'A/C#');
  assert.equal(ChordEngine.transposeChord('Fmaj7', 5, true), 'Bbmaj7');

  const pop = ChordEngine.cloneTemplate('pop-axis');
  const up2 = ChordEngine.transposeChart(pop, 2);
  assert.equal(up2.key, 'D');
  assert.deepEqual(up2.sections[0].bars.slice(0, 4), ['D', 'A', 'Bm', 'G']);
  assert.equal(up2.sections[1].bars[1], 'A/C#');
}

// 3. Plain text & ChordPro formatting
{
  const blues = ChordEngine.cloneTemplate('blues-12');
  const txt = ChordEngine.formatPlainText(blues);
  assert.ok(txt.includes('| A7 | A7 | A7 | A7 |'));
  const pro = ChordEngine.formatChordPro(blues);
  assert.ok(pro.includes('{key: A}') && pro.includes('[A7]'));
}

// 4. All 5 templates export valid SMF Type 0 MIDI across block, pulse, and arpeggio styles
for (const tplId of Object.keys(ChordEngine.TEMPLATES)) {
  const chart = ChordEngine.cloneTemplate(tplId);
  for (const style of ['block', 'pulse', 'arpeggio']) {
    const exp = ChordEngine.exportChartMidi(chart, { style });
    assert.equal(exp.invalidChords.length, 0, `Template ${tplId} must have no invalid chords`);
    assert.ok(exp.noteCount > 10, `Template ${tplId} (${style}) must emit notes`);
    assert.equal(String.fromCharCode(exp.bytes[0], exp.bytes[1], exp.bytes[2], exp.bytes[3]), 'MThd');
    const meta = BpmEngine.parseMidiTempo(exp.bytes);
    assert.equal(meta.status, 'ok');
    assert.equal(meta.format, 0);
    assert.equal(meta.trackCount, 1);
    assert.equal(meta.bpm, chart.bpm);
  }
}

// 5. Split-bar & invalid-chord boundary test in MIDI export
{
  const custom = {
    title: 'Edge Test',
    key: 'C',
    timeSig: '6/8',
    bpm: 90,
    sections: [{ name: 'A', bars: ['C G', 'Am7 N.C.', 'BADCHORD'] }]
  };
  const exp = ChordEngine.exportChartMidi(custom, { style: 'block' });
  assert.equal(exp.barCount, 3);
  assert.deepEqual(exp.invalidChords, ['BADCHORD']);
  assert.ok(exp.noteCount >= 10);
}

// 6. Static HTML, JSON-LD, print stylesheet, canonical, internal links & sitemap
const html = await read('chord-chart-maker/index.html');
assert.match(html, /<link rel="canonical" href="https:\/\/midiplayeronline\.com\/chord-chart-maker\/" \/>/);
assert.match(html, /<h1>Chord Chart Maker<\/h1>/);
assert.ok(html.includes('@media print'), 'Print stylesheet must exist');
assert.ok(html.includes('Chord Symbol &amp; Interval Quick-Reference Table'));
assert.ok(html.includes('Diatonic Chords in Common Keys'));
assert.ok(html.includes('2026-12-16'));
assert.ok(!/fetch\s*\(\s*['"]https?:\/\//.test(html), 'Chord chart maker must not upload data');

const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const webApp = ldBlocks.find((x) => x['@type'] === 'WebApplication');
const faqLd = ldBlocks.find((x) => x['@type'] === 'FAQPage');
assert.equal(webApp.url, 'https://midiplayeronline.com/chord-chart-maker/');
assert.equal(webApp.dateModified, '2026-12-16');
assert.equal(faqLd.mainEntity.length, 5);
assert.equal([...html.matchAll(/<div class="faq-item">/g)].length, 5);

const home = await read('index.html');
const kb = await read('midi-keyboard-online/index.html');
const dm = await read('drum-machine/index.html');
const bpm = await read('bpm-finder/index.html');
const sheet = await read('midi-to-piano-sheet/index.html');
const sitemap = await read('sitemap.xml');
assert.ok(home.includes('href="/chord-chart-maker/"'));
assert.ok(kb.includes('href="/chord-chart-maker/"'));
assert.ok(dm.includes('href="/chord-chart-maker/"'));
assert.ok(bpm.includes('href="/chord-chart-maker/"'));
assert.ok(sheet.includes('href="/chord-chart-maker/"'));
assert.match(sitemap, /<loc>https:\/\/midiplayeronline\.com\/chord-chart-maker\/<\/loc>\s*<lastmod>2026-12-16<\/lastmod>/);

console.log('PASS: verified chord parsing, transposition, plain-text/ChordPro formatting, 5 templates x 3 MIDI export styles, split-bar/invalid boundaries, static HTML/JSON-LD, internal links, and sitemap.');
