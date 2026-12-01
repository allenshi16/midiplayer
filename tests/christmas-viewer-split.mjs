import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

function extractJsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

const home = await read('index.html');
const viewer = await read('midi-viewer/index.html');
const christmas = await read('songs/christmas/index.html');
const weWish = await read('songs/we-wish-you-a-merry-christmas/index.html');
const sitemap = await read('sitemap.xml');

// 1. Homepage: Christmas links + viewer anchor split + truthful SMF format copy
assert.ok(home.includes('href="/songs/christmas/"'), 'Homepage must link to /songs/christmas/');
assert.ok(home.includes('href="/songs/we-wish-you-a-merry-christmas/"'), 'Homepage must link to /songs/we-wish-you-a-merry-christmas/');
assert.ok(home.includes('MIDI Viewer &amp; Track Inspector'), 'Homepage must anchor /midi-viewer/ as MIDI Viewer & Track Inspector');
assert.match(home, /<title>Online MIDI Player — Play \.mid Files Online Free<\/title>/);
const homeLd = extractJsonLd(home);
assert.equal(homeLd.find((x) => x['@type'] === 'WebApplication').dateModified, '2026-12-01');
assert.equal(homeLd.find((x) => x['@type'] === 'FAQPage').mainEntity.length, 6);

// 2. /midi-viewer/: focused on MIDI Viewer & Track Inspector
assert.match(viewer, /<title>MIDI Viewer &amp; Track Inspector/);
assert.match(viewer, /<h1>MIDI Viewer &amp; Track Inspector<\/h1>/);
assert.ok(viewer.includes('href="/songs/christmas/"'));
const viewerLd = extractJsonLd(viewer);
assert.equal(viewerLd.find((x) => x['@type'] === 'WebApplication').dateModified, '2026-12-01');
assert.equal(viewerLd.find((x) => x['@type'] === 'FAQPage').mainEntity.length, 5);

// 3. /songs/christmas/: 10-row static table + practice guide + 5 FAQs + JSON-LD parity
const xmasTable = christmas.match(/<table class="spec-table">[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/);
assert.ok(xmasTable, 'Christmas hub must render static specification table');
const xmasRows = [...xmasTable[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)];
assert.equal(xmasRows.length, 10, 'Christmas spec table must list all 10 carols');
assert.ok(christmas.includes('id="christmas-practice-guide"'));
assert.ok(christmas.includes('MIDI Viewer &amp; Track Inspector'));
const xmasLd = extractJsonLd(christmas);
assert.equal(xmasLd.find((x) => x['@type'] === 'CollectionPage').dateModified, '2026-12-01');
assert.equal(xmasLd.find((x) => x['@type'] === 'CollectionPage').numberOfItems, 10);
assert.equal(xmasLd.find((x) => x['@type'] === 'FAQPage').mainEntity.length, 5);
assert.equal([...christmas.matchAll(/<div class="faq-item">/g)].length, 5);

// 4. /songs/we-wish-you-a-merry-christmas/: verified specs, use cases, 6 FAQs, JSON-LD parity
assert.ok(weWish.includes('MIDI track specifications &amp; use cases'));
assert.ok(weWish.includes('54 notes · 120 BPM · 24.0s · pitch range D4–D5 · 522 bytes'));
assert.ok(weWish.includes('MIDI viewer &amp; track inspector'));
const weWishLd = extractJsonLd(weWish);
assert.equal(weWishLd.find((x) => x['@type'] === 'MusicComposition').dateModified, '2026-12-01');
assert.equal(weWishLd.find((x) => x['@type'] === 'FAQPage').mainEntity.length, 6);
assert.equal([...weWish.matchAll(/<div class="faq-item">/g)].length, 6);

// 5. Sitemap lastmod parity
for (const loc of [
  'https://midiplayeronline.com/',
  'https://midiplayeronline.com/midi-viewer/',
  'https://midiplayeronline.com/songs/christmas/',
  'https://midiplayeronline.com/songs/we-wish-you-a-merry-christmas/',
]) {
  const re = new RegExp(`<loc>${loc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<\\/loc>\\s*<lastmod>2026-12-01<\\/lastmod>`);
  assert.match(sitemap, re, `sitemap.xml must set 2026-12-01 for ${loc}`);
}

console.log('PASS: verified homepage/viewer keyword split, Christmas hub table/guide/FAQ, We Wish You a Merry Christmas specs/FAQ, and sitemap parity.');
