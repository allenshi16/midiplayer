#!/usr/bin/env node
/*
 * generate-track-pages.mjs
 * Reads scripts/track-data.json and produces:
 *   - public/songs/<slug>/index.html  (one indexable page per public-domain melody)
 *   - public/songs/songs-index.html   (hub page linking all tracks)
 *   - public/songs/demo-player.js     (shared self-contained WebAudio demo player)
 *   - updates public/sitemap.xml
 * Re-runnable: regenerates deterministically from the data file.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SITE_URL = 'https://midiplayeronline.com';
// AdSense publisher id (e.g. ca-pub-1234567890123456). Empty = ads disabled.
const ADSENSE_CLIENT = (process.env.ADSENSE_CLIENT || '').trim();
// GA4 measurement id (e.g. G-XXXXXXXXXX). Empty = analytics disabled.
const GA_ID = (process.env.GA_ID || '').trim();
const GTM_SNIPPET = `    <!-- Google Tag Manager -->
    <script async src="https://www.googletagmanager.com/gtm.js?id=GTM-K34XB9WJ"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
    </script>
    <!-- End Google Tag Manager -->`;
// Static site: webroot IS the repo root (index.html lives at root, no build step).
// Songs must be generated here so they deploy with the site.
const OUT_DIR = join(ROOT, 'songs');

const data = JSON.parse(await readFile(join(__dirname, 'track-data.json'), 'utf8'));
const tracks = data.tracks;

// First commit / production launch of midiplayeronline.com (git log --reverse, 2026-08-06).
// datePublished must never predate the domain registration.
const LAUNCH_DATE = '2026-08-06';
// Bump this when regenerating after a real content change; it feeds dateModified + sitemap lastmod.
const MODIFIED_DATE = '2026-11-15';

const RELATED_SONG_LIMIT = 6;
const MIN_RELATED_INBOUND = 3;

/**
 * Thematic collection hubs under /songs/<slug>/.
 * Keywords covered here were demand-validated (Google Suggest + DuckDuckGo
 * dual-source, 2026-09-28) and competition-checked (SerpApi intitle KGR':
 * "christmas songs midi"=6, "christmas carols midi"=7, "public domain midi"=8,
 * "jingle bells midi"=77, "happy birthday midi"=136 — all low).
 * Copy must stay honest: every song page exposes its own melody.mid, generated
 * from the same note data the in-page demo plays, plus a piano-roll deep link.
 */
const COLLECTIONS = [
  {
    slug: 'christmas',
    cardTitle: 'Christmas Songs MIDI',
    cardSub: '10 holiday carols — play free online',
    h1: 'Christmas Songs MIDI',
    pageTitle: 'Christmas Songs MIDI — Play 10 Carols Free Online | MIDI Player Online',
    metaDescription: 'Play 10 public-domain Christmas songs MIDI online free — We Wish You a Merry Christmas, Jingle Bells, Silent Night, Carol of the Bells and more, with verified SMF Type 0 specs, .mid downloads, and browser practice.',
    ogDescription: 'Hear 10 public-domain Christmas carols instantly in your browser — with SMF Type 0 specs, .mid downloads, and tempo/loop practice.',
    sub: 'Every Christmas carol below is in the public domain, so you can listen, practice and perform these melodies freely. Compare exact SMF Type 0 track specs below, open any carol in the main player for 50%–150% tempo control and A/B looping, or download its single-track melody.mid directly — all locally in your browser.',
    trackSlugs: [
      'jingle-bells', 'silent-night', 'joy-to-the-world', 'deck-the-halls',
      'we-wish-you-a-merry-christmas', 'o-christmas-tree', 'carol-of-the-bells',
      'god-rest-ye-merry-gentlemen', 'dance-of-the-sugar-plum-fairy', 'auld-lang-syne'
    ],
    dateModified: '2026-12-01',
    includeSpecTable: true,
    specTableTitle: 'Christmas MIDI track & specification table',
    specTableIntro: 'All 10 holiday carols below are checked-in SMF Type 0 (single-track, 480 PPQ) files parsed directly from each track\'s melody.mid binary — ranging from Silent Night (14 notes, 70 BPM) to Deck the Halls (76 notes, 130 BPM) and Carol of the Bells (48 notes, 150 BPM).',
    extraSectionsHtml: `
        <section id="christmas-practice-guide" class="guide-card" aria-labelledby="christmas-guide-heading">
          <h2 id="christmas-guide-heading">Practice &amp; track guide for December carols</h2>
          <p>Every carol in this collection uses a clean <strong>single-track SMF Type 0</strong> layout (480 ticks per quarter note) so the melody stays easy to read on the piano roll without accompaniment clutter. Start with slower beginner melodies like <a href="/songs/silent-night/">Silent Night</a> (70 BPM, 14 notes) or <a href="/songs/o-christmas-tree/">O Christmas Tree</a> (100 BPM, 33 notes), then step up to <a href="/songs/we-wish-you-a-merry-christmas/">We Wish You a Merry Christmas</a> (120 BPM, 54 notes, G major, D4–D5) and <a href="/songs/deck-the-halls/">Deck the Halls</a> (130 BPM, 76 notes).</p>
          <ul>
            <li><strong>Slow-tempo &amp; A/B loop practice:</strong> Click <em>Open in player</em> on any row above to load that carol into the <a href="/">Online MIDI Player</a>, dial tempo down to 70%–80%, and loop tricky bars (such as the repeated "figgy pudding" response in <a href="/songs/we-wish-you-a-merry-christmas/">We Wish You a Merry Christmas</a>).</li>
            <li><strong>Classroom &amp; holiday sing-alongs:</strong> Play directly in Chrome, Safari, Firefox, or Edge with no install, account, or file upload — ideal for piano lessons, choir pitch checks, and seasonal workshops.</li>
            <li><strong>DAW &amp; arrangement starting points:</strong> Download any <code>melody.mid</code> directly and add your own chords, bass, or percussion in a DAW, or inspect its raw header and note events in our <a href="/midi-viewer/">MIDI Viewer &amp; Track Inspector</a>.</li>
          </ul>
        </section>`,
    faqs: [
      {
        q: 'Can I play Christmas songs MIDI online for free?',
        a: 'Yes. Every carol on this page has its own demo player and a direct "Open in player" link that runs entirely in your browser — click play and the melody starts instantly. There is nothing to download, no account to create, and no plugin to install.'
      },
      {
        q: 'Are these Christmas MIDI melodies copyright free?',
        a: 'The compositions themselves are public domain — traditional carols like Jingle Bells (1857), Silent Night (1818), We Wish You a Merry Christmas (16th century) and Joy to the World (1839) are free to perform, arrange and share. Our downloads are simplified single-track SMF Type 0 arrangements of those public-domain melodies.'
      },
      {
        q: 'Which Christmas carols can I play here?',
        a: 'Ten holiday favourites: Jingle Bells, Silent Night, Joy to the World, Deck the Halls, We Wish You a Merry Christmas, O Christmas Tree, Carol of the Bells, God Rest Ye Merry Gentlemen, Dance of the Sugar Plum Fairy (from The Nutcracker) and Auld Lang Syne for New Year.'
      },
      {
        q: 'How can I slow down a Christmas carol MIDI for piano practice?',
        a: 'Click "Open in player" on any song in the specification table above to load its melody.mid into the main Online MIDI Player. There you can adjust playback tempo from 50% to 150% and set A/B loop points around any difficult phrase.'
      },
      {
        q: 'What MIDI format are these Christmas files, and can I inspect their tracks?',
        a: 'Every downloadable melody.mid is a Standard MIDI File Type 0 (1 track, 480 PPQ) built from our verified note data. You can open any downloaded file in our MIDI Viewer & Track Inspector to inspect its header, tempo event, note count, and pitch range locally.'
      }
    ]
  },
  {
    slug: 'public-domain',
    cardTitle: 'Public Domain MIDI',
    cardSub: 'Free no-copyright classical & folk melodies',
    h1: 'Public Domain MIDI',
    pageTitle: 'Public Domain MIDI — Free No-Copyright Classical & Folk Music | MIDI Player Online',
    metaDescription: `Browse ${tracks.length} public-domain MIDI melodies with a verifiable SMF Type 0 specification table, direct .mid downloads, and instant browser playback — classical, folk and carols by Beethoven, Mozart, Bach and traditional composers.`,
    ogDescription: 'Free no-copyright public-domain melodies — specification table, direct .mid downloads, and instant browser playback.',
    sub: `Looking for MIDI music with no copyright restrictions? Every melody in this ${tracks.length}-track library is in the public domain — composed by Beethoven, Mozart, Pachelbel, Grieg and traditional folk writers whose work is free for anyone to play, arrange and perform. Compare exact file specs in the table below, download any single-track melody.mid directly, or open it in the main player with piano roll, tempo control and A/B looping — all locally, with nothing uploaded to a server.`,
    trackSlugs: null, // null = all tracks
    dateModified: '2026-11-27',
    includeSpecTable: true,
    includeCitationBlock: true,
    faqs: [
      {
        q: 'What is public domain MIDI music?',
        a: 'Public-domain MIDI music reproduces melodies whose compositions are no longer (or never were) under copyright — typically works by composers who died more than 70 years ago, and traditional folk tunes. You can play, arrange and perform them without licensing.'
      },
      {
        q: 'Can I use these melodies in my own projects?',
        a: 'The underlying compositions are public domain, so the melodies themselves are free to use. Each page offers a single-line MIDI of that melody, generated from our own note data, so you can download it and arrange it further in any DAW.'
      },
      {
        q: 'Do you offer free MIDI file downloads?',
        a: 'Yes. Every song page publishes melody.mid — a format-0, single-track MIDI built from the same notes the on-page demo plays — free to download, and a link that loads it straight into the main player. Playback and parsing happen in your browser; no account and no upload.'
      },
      {
        q: 'How are the MIDI specifications in the table calculated?',
        a: 'Every SMF format, track count, note count, tempo (BPM), duration and byte size in the specification table is parsed directly from the checked-in melody.mid binary files and verified against scripts/track-data.json during page generation. No values are estimated or hand-entered.'
      },
      {
        q: 'How should I cite or attribute this public-domain MIDI library?',
        a: 'Use either the plain-text or HTML snippet in the "How to cite & reuse" section above and link to https://midiplayeronline.com/songs/public-domain/. Both snippets are rendered in static HTML so you can copy them with one click or manually without JavaScript.'
      }
    ]
  }
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// MIDI note number -> note name (for display)
const NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const noteName = (pitch) => `${NOTE_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;

function durationSeconds(track) {
  const beatsPerSec = track.bpm / 60;
  let maxEnd = 0;
  for (const [start, , dur] of track.notes) maxEnd = Math.max(maxEnd, start + dur);
  return (maxEnd / beatsPerSec).toFixed(1);
}

// ---- related-song graph (internal linking) ----
const normalizeKey = (key) => String(key || '').replace(/\s*\(.*?\)\s*/g, '').trim();

function difficultyLevel(track) {
  const m = String(track.difficulty || '').match(/^(absolute beginner|beginner to intermediate|beginner|intermediate to advanced|intermediate|advanced)/i);
  return m ? m[1].toLowerCase() : 'unspecified';
}

function eraGroup(track) {
  const era = String(track.era || '').toLowerCase();
  if (/baroque/.test(era)) return 'baroque';
  if (/classical|romantic|ragtime|opera/.test(era)) return 'classical';
  if (/christmas|carol/.test(era)) return 'christmas';
  if (/hymn/.test(era)) return 'hymn';
  if (/folk|scots|traditional|american/.test(era)) return 'folk';
  return era;
}

function collectionOf(slug) {
  return COLLECTIONS.filter((c) => !c.trackSlugs || c.trackSlugs.includes(slug)).map((c) => c.slug);
}

function relatedScore(a, b) {
  let s = 0;
  if (a.composer === b.composer) s += 4;
  if (normalizeKey(a.key) === normalizeKey(b.key)) s += 3;
  if (difficultyLevel(a) === difficultyLevel(b)) s += 2;
  if (eraGroup(a) === eraGroup(b)) s += 1;
  if (collectionOf(a.slug).some((c) => c !== 'public-domain' && collectionOf(b.slug).includes(c))) s += 2;
  return s;
}

/**
 * Each track gets up to RELATED_SONG_LIMIT related links. Links are mutual where
 * possible, then a repair pass guarantees every track has >= MIN_RELATED_INBOUND
 * inbound links from other track pages (the crawl path Google needs to index them).
 */
function buildRelated(list) {
  const n = list.length;
  const slugIndex = new Map(list.map((t, i) => [t.slug, i]));
  const picks = list.map((a, i) =>
    list
      .map((b, j) => ({ j, s: relatedScore(a, b) }))
      .filter((x) => x.j !== i)
      .sort((x, y) => y.s - x.s || list[x.j].slug.localeCompare(list[y.j].slug))
      // leave one slot per row free so the inbound repair pass below can add links
      .slice(0, RELATED_SONG_LIMIT - 1)
  );
  const inbound = new Array(n).fill(0);
  picks.forEach((row) => row.forEach((x) => inbound[x.j]++));
  for (let target = 0; target < n; target++) {
    while (inbound[target] < MIN_RELATED_INBOUND) {
      let best = -1;
      let bestScore = -1;
      for (let src = 0; src < n; src++) {
        if (src === target || picks[src].length >= RELATED_SONG_LIMIT) continue;
        if (picks[src].some((x) => x.j === target)) continue;
        const s = relatedScore(list[src], list[target]);
        if (s > bestScore || (s === bestScore && best >= 0 && inbound[src] < inbound[best])) {
          bestScore = s;
          best = src;
        }
      }
      if (best < 0) break;
      picks[best].push({ j: target, s: bestScore });
      inbound[target]++;
    }
  }
  return picks.map((row, i) =>
    row
      .filter((x) => x.j !== i)
      .map((x) => list[x.j])
      .sort((a, b) => relatedScore(list[i], b) - relatedScore(list[i], a) || a.slug.localeCompare(b.slug))
  );
}

const RELATED = buildRelated(tracks);

// Tool pages each song should point at, chosen by what the visitor came for.
function toolLinks(track) {
  const links = [{ href: '/midi-viewer/', label: 'MIDI viewer & track inspector' }];
  if (/beginner/i.test(difficultyLevel(track))) links.push({ href: '/midi-keyboard-online/', label: 'online MIDI keyboard' });
  if (/classical|baroque/.test(eraGroup(track))) links.push({ href: '/midi-to-piano-sheet/', label: 'MIDI to piano sheet' });
  else links.push({ href: '/midi-to-mp3/', label: 'MIDI to MP3' });
  return links;
}

// ---- Standard MIDI File (format 0) writer: songs/<slug>/melody.mid ----
const MIDI_TPQ = 480;

function vlq(value) {
  const bytes = [value & 0x7f];
  let rest = Math.floor(value / 128);
  while (rest > 0) {
    bytes.unshift((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  return bytes;
}

function encodeMidi(track) {
  const events = [];
  const push = (tick, bytes) => events.push({ tick, bytes });
  push(0, [0xff, 0x51, 0x03, ...(v => [v >> 16 & 0xff, v >> 8 & 0xff, v & 0xff])(Math.round(60000000 / track.bpm))]);
  push(0, [0xc0, 0x00]);
  // track.notes is [start_beat, pitch, duration_beats]; ticks = beats * ticks-per-quarter.
  for (const [start, pitch, dur] of track.notes) {
    const on = Math.round(start * MIDI_TPQ);
    const off = Math.max(on + 1, Math.round((start + dur) * MIDI_TPQ));
    push(on, [0x90, pitch, 96]);
    push(off, [0x80, pitch, 64]);
  }
  events.sort((a, b) => a.tick - b.tick || (a.bytes[0] === 0x80 ? -1 : 0) - (b.bytes[0] === 0x80 ? -1 : 0));
  const body = [];
  let last = 0;
  for (const ev of events) {
    body.push(...vlq(ev.tick - last), ...ev.bytes);
    last = ev.tick;
  }
  body.push(...vlq(0), 0xff, 0x2f, 0x00);
  const len = (n) => [(n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  const str = (s) => [...s].map((c) => c.charCodeAt(0));
  return Uint8Array.from([
    ...str('MThd'), ...len(6), 0, 0, 0, 1, (MIDI_TPQ >> 8) & 0xff, MIDI_TPQ & 0xff,
    ...str('MTrk'), ...len(body.length), ...body
  ]);
}

function readMidiVlq(bytes, state) {
  let value = 0;
  let byte = 0;
  let count = 0;
  do {
    if (state.offset >= state.end || count >= 4) throw new Error('Invalid MIDI VLQ');
    byte = bytes[state.offset++];
    value = (value << 7) | (byte & 0x7f);
    count += 1;
  } while (byte & 0x80);
  return value;
}

function inspectMidi(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== 'MThd') throw new Error(`Invalid MIDI magic: ${magic}`);
  const headerLen = view.getUint32(4);
  const format = view.getUint16(8);
  const trackCount = view.getUint16(10);
  const division = view.getUint16(12);
  let offset = 8 + headerLen;
  let tempoMicroseconds = 500000;
  let noteCount = 0;
  let minPitch = 127;
  let maxPitch = 0;
  let lastNoteTick = 0;

  for (let t = 0; t < trackCount; t++) {
    const chunkId = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    if (chunkId !== 'MTrk') throw new Error(`Invalid track header: ${chunkId}`);
    const trackLen = view.getUint32(offset + 4);
    const state = { offset: offset + 8, end: offset + 8 + trackLen };
    let tick = 0;
    let runningStatus = 0;
    while (state.offset < state.end) {
      tick += readMidiVlq(bytes, state);
      let status = bytes[state.offset++];
      if (status < 0x80) {
        state.offset -= 1;
        status = runningStatus;
      } else if (status < 0xf0) {
        runningStatus = status;
      }
      if (status === 0xff) {
        const metaType = bytes[state.offset++];
        const metaLen = readMidiVlq(bytes, state);
        if (metaType === 0x51 && metaLen === 3) {
          tempoMicroseconds = (bytes[state.offset] << 16) | (bytes[state.offset + 1] << 8) | bytes[state.offset + 2];
        }
        state.offset += metaLen;
        if (metaType === 0x2f) break;
      } else if (status === 0xf0 || status === 0xf7) {
        state.offset += readMidiVlq(bytes, state);
      } else {
        const type = status & 0xf0;
        const d1 = bytes[state.offset++];
        const d2 = (type === 0xc0 || type === 0xd0) ? 0 : bytes[state.offset++];
        if (type === 0x90 && d2 > 0) {
          noteCount += 1;
          if (d1 < minPitch) minPitch = d1;
          if (d1 > maxPitch) maxPitch = d1;
        }
        if (type === 0x80 || type === 0x90) {
          lastNoteTick = Math.max(lastNoteTick, tick);
        }
      }
    }
    offset += 8 + trackLen;
  }

  return {
    format,
    trackCount,
    division,
    bpm: Math.round(60000000 / tempoMicroseconds),
    noteCount,
    durationSec: ((lastNoteTick / division) * (tempoMicroseconds / 1000000)).toFixed(1),
    minPitch,
    maxPitch,
    byteLength: bytes.byteLength
  };
}

function faq(track) {
  const n = track.notes.length;
  const base = [
    {
      q: `Can I play ${track.title} online in my browser?`,
      a: `Yes. Use the demo player above to hear this public-domain ${track.era} melody instantly, or drop your own MIDI file into the MIDI Player Online tool for full piano-roll playback, tempo control and A/B practice looping. Everything runs locally in your browser — no upload, account or install.`
    },
    {
      q: `Who composed ${track.title}?`,
      a: `${track.title} is ${track.composer === 'Traditional French melody' || track.composer === 'Traditional English folk song' || track.composer === 'Traditional Scottish song' ? 'a ' : ''}${track.composer} (${track.era}). It is in the public domain, so it can be freely arranged, performed and used.`
    },
    {
      q: `What key is ${track.title} usually played in?`,
      a: `This arrangement is written in ${track.key}. The demo above uses that key so you can hear the melody as traditionally performed.`
    },
    {
      q: `Is a MIDI file version of ${track.title} available?`,
      a: `Yes — a free single-track .mid of the melody above is generated from the same note data the demo plays: ${track.notes.length} notes, ${track.key}, ${track.bpm} BPM. "Open in piano roll" loads it into the main player, or download it and drop it into any DAW or sequencer.`
    }
  ];
  // Per-track extra FAQs (from track-data.json), used to cover verified
  // search variants (e.g. "3rd movement", "karaoke", "easy") honestly.
  const extra = Array.isArray(track.extraFaqs) ? track.extraFaqs : [];
  return [...base, ...extra];
}

const ORG_SCHEMA = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'MIDI Player Online',
  url: SITE_URL,
  logo: `${SITE_URL}/favicon-192.png`,
  sameAs: ['https://github.com/allenshi16/midiplayer']
};

function renderPage(track, prev, next, related, spec) {
  const noteCount = track.notes.length;
  const midUrl = `/songs/${track.slug}/melody.mid`;
  const trackModified = track.dateModified || MODIFIED_DATE;
  const relatedCards = related.map((t) => `
          <a class="related-card" href="/songs/${t.slug}/">
            <span class="related-card-title">${esc(t.title)}</span>
            <span class="related-card-meta">${esc(t.composer)} · ${esc(normalizeKey(t.key))} · ${esc(difficultyLevel(t))}</span>
          </a>`).join('');
  const collections = collectionOf(track.slug);
  const tools = toolLinks(track);
  const relatedWhy = `Chosen because they share ${esc(track.composer)}, the key of ${esc(normalizeKey(track.key))}, the ${esc(difficultyLevel(track))} level, or a collection with ${esc(track.title)}.`;
  const trackDetailsHtml = track.trackOverview || (Array.isArray(track.useCases) && track.useCases.length)
    ? `
          <h2>MIDI track specifications &amp; use cases</h2>${track.trackOverview ? `\n          <p>${esc(track.trackOverview)}</p>` : ''}${spec ? `\n          <p><strong>Verified file specs:</strong> SMF Type ${spec.format} (${spec.trackCount} track, ${spec.division} PPQ) · ${spec.noteCount} notes · ${spec.bpm} BPM · ${spec.durationSec}s · pitch range ${noteName(spec.minPitch)}–${noteName(spec.maxPitch)} · ${spec.byteLength} bytes.</p>` : ''}${Array.isArray(track.useCases) && track.useCases.length ? `\n          <ul>\n${track.useCases.map((u) => `            <li>${esc(u)}</li>`).join('\n')}\n          </ul>` : ''}`
    : '';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'MusicComposition',
    name: track.title,
    composer: { '@type': 'Person', name: track.composer },
    inLanguage: 'en',
    description: track.description,
    url: `${SITE_URL}/songs/${track.slug}/`,
    author: { '@type': 'Organization', name: 'MIDI Player Online', url: SITE_URL },
    datePublished: LAUNCH_DATE,
    dateModified: trackModified
  };
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq(track).map((f) => ({
      '@type': 'Question', name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a }
    }))
  };
  const faqHtml = faq(track).map((f) => `
      <div class="faq-item">
        <h3>${esc(f.q)}</h3>
        <p>${esc(f.a)}</p>
      </div>`).join('\n');
  const nav = [prev, next].filter(Boolean).map((t) =>
    `<a class="song-nav-link" href="/songs/${t.slug}/">${esc(t.title)}</a>`).join(' · ');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="${esc(track.title)} by ${esc(track.composer)} — play this public-domain ${track.era} melody online instantly with MIDI Player Online's browser player. No upload, account or install." />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="canonical" href="${SITE_URL}/songs/${track.slug}/" />
    <meta name="adsense-client" content="${ADSENSE_CLIENT}" />
    <meta name="ga-measurement" content="${GA_ID}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${esc(track.title)} — Play Online" />
    <meta property="og:description" content="Hear ${esc(track.title)} instantly in your browser. Free, private, 100% local." />
    <meta property="og:url" content="${SITE_URL}/songs/${track.slug}/" />
    <meta property="og:image" content="${SITE_URL}/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@ovsvoyager" />
    <meta name="twitter:title" content="${esc(track.title)} — Play Online | MIDI Player Online" />
    <meta name="twitter:description" content="Play ${esc(track.title)} in your browser. No upload, no account, no install." />
    <meta name="twitter:image" content="${SITE_URL}/og-image.png" />
    <title>${esc(track.title)} — Play Online | MIDI Player Online</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
    <script type="application/ld+json">${JSON.stringify(ORG_SCHEMA)}</script>
    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
    <script type="application/ld+json">${JSON.stringify(faqLd)}</script>
    <link rel="stylesheet" href="/styles.css" />
    <style>
      .song-page{max-width:960px;margin:0 auto;padding:64px 24px 90px}
      .song-page h1{font-size:clamp(34px,4.5vw,52px);letter-spacing:-.06em;margin:8px 0 6px;font-weight:800}
      .song-composer{font-family:var(--mono);color:var(--coral);font-size:12px;letter-spacing:.08em;margin-bottom:28px}
      .song-stats{display:flex;gap:26px;font-family:var(--mono);font-size:11px;color:var(--muted);margin-bottom:34px;flex-wrap:wrap}
      .song-stats b{color:var(--ink);font-weight:600}
      .demo-shell{background:#242525;border-radius:14px;padding:26px;margin-bottom:40px}
      #demoCanvas{width:100%;max-width:100%;height:220px;background:repeating-linear-gradient(to bottom,transparent 0,transparent 26px,#363a35 27px);border-radius:8px;display:block}
      .demo-controls{display:flex;align-items:center;gap:18px;margin-top:16px;flex-wrap:wrap}
      .demo-play{width:46px;height:46px;border-radius:50%;background:var(--coral);border:0;color:#fff;font-size:15px;cursor:pointer;box-shadow:0 0 0 5px rgba(231,109,82,.14)}
      .demo-progress{flex:1;accent-color:var(--coral);min-width:180px}
      .demo-time{font:11px var(--mono);color:#eee6d8;min-width:70px}
      .demo-hint{color:#8f938a;font-size:11px;font-family:var(--mono);margin-top:8px}
      .song-body h2{font-size:24px;letter-spacing:-.04em;margin:34px 0 12px}
      .song-body p{color:#5f5c55;line-height:1.8;font-size:14px;max-width:640px}
      .song-body ul{color:#5f5c55;line-height:1.8;font-size:14px;max-width:640px;padding-left:20px}
      .song-body li{margin-bottom:8px}
      .faq-grid{display:grid;grid-template-columns:1fr 1fr;gap:26px;margin-top:8px}
      .faq-item{border-left:1px solid var(--line);padding-left:18px}
      .faq-item h3{font-size:14px;margin:0 0 8px;letter-spacing:-.02em}
      .faq-item p{font-size:12px;color:var(--muted);line-height:1.7;margin:0}
      .song-nav{margin-top:50px;padding-top:26px;border-top:1px solid var(--line);display:flex;justify-content:space-between;font-family:var(--mono);font-size:12px}
      .song-nav a{color:var(--coral);text-decoration:none}
      .song-nav a:hover{text-decoration:underline}
      .back-home{display:inline-block;margin-bottom:26px;font-family:var(--mono);font-size:11px;color:var(--muted);text-decoration:none}
      .back-home:hover{color:var(--coral)}
      .demo-actions{display:flex;gap:12px;margin-top:14px;flex-wrap:wrap}
      .demo-btn{font:11px var(--mono);letter-spacing:.04em;color:#fff;background:var(--coral);padding:10px 15px;border-radius:8px;text-decoration:none;margin-top:0;display:inline-block}
      .demo-btn-ghost{background:transparent;border:1px solid var(--coral);color:var(--coral)}
      .related-songs{margin-top:46px}
      .related-songs h2{font-size:24px;letter-spacing:-.04em;margin:0 0 8px}
      .related-sub{color:var(--muted);font-size:13px;line-height:1.7;margin:0 0 18px;max-width:640px}
      .related-cards{display:grid;grid-template-columns:1fr 1fr;gap:14px}
      .related-card{border:1px solid var(--line);border-radius:10px;padding:16px 18px;text-decoration:none;background:#fff;transition:.15s}
      .related-card:hover{border-color:var(--coral);transform:translateY(-2px)}
      .related-card-title{display:block;font-size:15px;font-weight:700;color:var(--ink);letter-spacing:-.02em;margin-bottom:4px}
      .related-card-meta{display:block;font-family:var(--mono);font-size:10px;color:var(--muted);letter-spacing:.05em}
      @media(max-width:700px){.faq-grid{grid-template-columns:1fr;gap:20px}.song-nav{flex-direction:column;gap:10px}.related-cards{grid-template-columns:1fr}.demo-btn{padding:15px 18px;flex:1 1 100%;text-align:center}}
    </style>
${GTM_SNIPPET}
  </head>
  <body>
    <div class="shell">
      <header class="topbar">
        <a class="brand" href="/" aria-label="MIDI Player Online home"><span class="brand-mark"><i></i><i></i><i></i><i></i></span><span>MIDI<span class="brand-dim">PLAYER ONLINE</span></span></a>
        <nav class="nav-links" aria-label="Main navigation"><a href="/">Player</a><a href="/songs/">Songs</a></nav>
      </header>
      <main class="song-page">
        <a class="back-home" href="/">← Back to MIDI Player Online</a>
        <h1>${esc(track.title)}</h1>
        <div class="song-composer">${esc(track.composer)} · ${esc(track.era)}</div>
        <div class="song-stats">
          <span>Key <b>${esc(track.key)}</b></span>
          <span>Tempo <b>${track.bpm} BPM</b></span>
          <span>Duration <b>${durationSeconds(track)}s</b></span>
          <span>Melody <b>${noteCount} notes</b></span>
        </div>

        <section class="demo-shell" aria-label="${esc(track.title)} demo player">
          <canvas id="demoCanvas"></canvas>
          <div class="demo-controls">
            <button class="demo-play" id="demoPlay" aria-label="Play ${esc(track.title)}">▶</button>
            <input class="demo-progress" id="demoProgress" type="range" min="0" max="100" value="0" aria-label="Seek" />
            <span class="demo-time" id="demoTime">0:00</span>
          </div>
          <div class="demo-hint">◇ ${noteCount} notes · ${durationSeconds(track)}s · plays in your browser — no upload, no account, 100% local</div>
          <div class="demo-actions">
            <a class="demo-btn" href="${midUrl}" download="${track.slug}.mid">↓ Download MIDI (.mid)</a>
            <a class="demo-btn demo-btn-ghost" href="/?mid=${midUrl}&amp;name=${encodeURIComponent(track.title)}#player">Open in piano roll →</a>
          </div>
        </section>

        <article class="song-body">
          <h2>About ${esc(track.title)}</h2>
          <p>${esc(track.title)} is one of the most beloved public-domain melodies available to play online. ${esc(track.background || track.description)}</p>
          <p>As a public-domain composition, ${esc(track.title)} can be freely performed, arranged, and studied by musicians of all levels. The melody has endured for generations because of its memorable contour and emotional resonance.</p>
          <h2>Musical structure and analysis</h2>
          <p>This arrangement is written in ${esc(track.key)} at ${track.bpm} BPM. ${esc(track.structure || 'The melody follows a balanced phrase structure typical of ' + track.era.toLowerCase() + ' music. The tonal character of ' + track.key + ' gives it its distinctive sound.')}</p>
          <h2>Difficulty level and practice tips</h2>
          <p>${esc(track.difficulty || 'This piece is suitable for beginner to intermediate players. The melody in ' + track.key + ' uses comfortable finger patterns and the tempo of ' + track.bpm + ' BPM is manageable for most instruments. Focus on even tone production and steady rhythm.')}</p>
          <p>${esc(track.practiceTips || 'Begin by practicing the melody slowly with a metronome at 60 BPM. Focus on clean finger transitions and even dynamics. Once comfortable, gradually increase the tempo. Use the A/B loop feature in our online MIDI player to isolate and repeat difficult passages until they feel natural.')}</p>
          <h2>Did you know?</h2>
          <p>${esc(track.funFact || track.description)}</p>${trackDetailsHtml}
          <h2>Play ${esc(track.title)} in MIDI Player Online</h2>
          <p>The demo above plays the single-line MIDI arrangement of ${esc(track.title)} — ${noteCount} notes in ${esc(normalizeKey(track.key))} at ${track.bpm} BPM, generated from the same <a href="${midUrl}" style="color:var(--coral)">melody.mid</a> you can download. Use "Open in piano roll" to load it into the main <a href="/" style="color:var(--coral)">Online MIDI Player</a> for note-by-note visualization, adjustable tempo and A/B practice looping. Everything runs locally in your browser — no upload, no account, no install required. You can also browse our <a href="/songs/" style="color:var(--coral)">collection of ${tracks.length} public-domain songs</a>${collections.map((c) => ` and the <a href="/songs/${c}/" style="color:var(--coral)">${esc(COLLECTIONS.find((x) => x.slug === c).h1)}</a>`).join('')}. For the file itself: ${tools.map((t) => `<a href="${t.href}" style="color:var(--coral)">${esc(t.label)}</a>`).join(', ')} — all in the browser, nothing uploaded.</p>
          <h2>Frequently asked questions</h2>
          <div class="faq-grid">
${faqHtml}
          </div>
        </article>

        <section class="related-songs" aria-label="Related songs">
          <h2>Related songs</h2>
          <p class="related-sub">${relatedWhy}</p>
          <div class="related-cards">
${relatedCards}
          </div>
        </section>

        <nav class="song-nav">
          <span>${prev ? `<a href="/songs/${prev.slug}/">← ${esc(prev.title)}</a>` : '<span></span>'}</span>
          <span>${next ? `<a href="/songs/${next.slug}/">${esc(next.title)} →</a>` : '<span></span>'}</span>
        </nav>
        <div class="ad-slot" aria-hidden="true"></div>
      </main>
      <footer><span>MIDI Player Online · play MIDI files online</span><span>100% local · free · no account · <a href="/privacy/">Privacy</a></span></footer>
    </div>
    <script>
      window.TRACK_DATA = ${JSON.stringify({ title: track.title, bpm: track.bpm, notes: track.notes })};
    </script>
    <script src="/songs/demo-player.js"></script>
    <script src="/ads.js" defer></script>
    <script src="/ga.js" defer></script>
  </body>
</html>
`;
}

function renderHub(tracks) {
  const items = tracks.map((t) => `
      <a class="song-card" href="/songs/${t.slug}/">
        <span class="song-card-title">${esc(t.title)}</span>
        <span class="song-card-composer">${esc(t.composer)}</span>
      </a>`).join('\n');
  const collections = COLLECTIONS.map((c) => `
      <a class="song-card collection-card" href="/songs/${c.slug}/">
        <span class="song-card-title">${esc(c.cardTitle)}</span>
        <span class="song-card-composer">${esc(c.cardSub)}</span>
      </a>`).join('\n');
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Public Domain Songs — Play Online',
    description: 'Play public-domain classical and folk melodies instantly in your browser with MIDI Player Online.',
    url: `${SITE_URL}/songs/`,
    author: { '@type': 'Organization', name: 'MIDI Player Online', url: SITE_URL },
    datePublished: LAUNCH_DATE,
    dateModified: MODIFIED_DATE
  };
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="Play public-domain classical and folk melodies online instantly — Für Elise, Ode to Joy, Canon in D and more, free and 100% local in your browser." />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="canonical" href="${SITE_URL}/songs/" />
    <meta name="adsense-client" content="${ADSENSE_CLIENT}" />
    <meta name="ga-measurement" content="${GA_ID}" />
    <meta property="og:title" content="Public Domain Songs — Play Online | MIDI Player Online" />
    <meta property="og:description" content="Hear famous public-domain melodies in your browser. Free, private, no install." />
    <meta property="og:url" content="${SITE_URL}/songs/" />
    <meta property="og:image" content="${SITE_URL}/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@ovsvoyager" />
    <meta name="twitter:title" content="Public Domain Songs — Play Online | MIDI Player Online" />
    <meta name="twitter:description" content="Hear famous public-domain melodies in your browser. Free, private, no install." />
    <meta name="twitter:image" content="${SITE_URL}/og-image.png" />
    <title>Public Domain Songs — Play Online | MIDI Player Online</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
    <script type="application/ld+json">${JSON.stringify(ORG_SCHEMA)}</script>
    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
    <link rel="stylesheet" href="/styles.css" />
    <style>
      .hub-page{max-width:960px;margin:0 auto;padding:64px 24px 90px}
      .hub-page h1{font-size:clamp(34px,4.5vw,52px);letter-spacing:-.06em;margin:8px 0 10px;font-weight:800}
      .hub-sub{color:var(--muted);font-size:14px;line-height:1.7;max-width:620px;margin-bottom:40px}
      .hub-section{font-size:20px;letter-spacing:-.03em;margin:36px 0 14px;font-weight:700}
      .collection-card{border-color:var(--coral)}
      .collection-card .song-card-title{color:var(--coral)}
      .song-cards{display:grid;grid-template-columns:1fr 1fr;gap:18px}
      .song-card{border:1px solid var(--line);border-radius:10px;padding:20px 22px;text-decoration:none;transition:.15s;background:#fff}
      .song-card:hover{border-color:var(--coral);transform:translateY(-2px)}
      .song-card-title{display:block;font-size:17px;font-weight:700;color:var(--ink);letter-spacing:-.02em;margin-bottom:5px}
      .song-card-composer{display:block;font-family:var(--mono);font-size:10px;color:var(--muted);letter-spacing:.06em}
      .back-home{display:inline-block;margin-bottom:26px;font-family:var(--mono);font-size:11px;color:var(--muted);text-decoration:none}
      .back-home:hover{color:var(--coral)}
      @media(max-width:700px){.song-cards{grid-template-columns:1fr}}
    </style>
${GTM_SNIPPET}
  </head>
  <body>
    <div class="shell">
      <header class="topbar">
        <a class="brand" href="/" aria-label="MIDI Player Online home"><span class="brand-mark"><i></i><i></i><i></i><i></i></span><span>MIDI<span class="brand-dim">PLAYER ONLINE</span></span></a>
        <nav class="nav-links" aria-label="Main navigation"><a href="/">Player</a><a href="/songs/">Songs</a></nav>
      </header>
      <main class="hub-page">
        <a class="back-home" href="/">← Back to MIDI Player Online</a>
        <h1>Public Domain Songs</h1>
        <p class="hub-sub">Hear famous public-domain classical and folk melodies instantly in your browser. Each song page includes a built-in demo player, so you can listen before you download or practice.</p>
        <h2 class="hub-section">Collections</h2>
        <div class="song-cards collections-row">
${collections}
        </div>
        <h2 class="hub-section">All songs</h2>
        <div class="song-cards">
${items}
        </div>
        <div class="ad-slot" aria-hidden="true"></div>
      </main>
      <footer><span>MIDI Player Online · play MIDI files online</span><span>100% local · free · no account · <a href="/privacy/">Privacy</a></span></footer>
    </div>
    <script src="/ads.js" defer></script>
    <script src="/ga.js" defer></script>
  </body>
</html>
`;
}

// ---- collection hubs (e.g. /songs/christmas/, /songs/public-domain/) ----
function renderCollectionHub(c, allTracks, trackSpecs) {
  const modifiedDate = c.dateModified || MODIFIED_DATE;
  const selected = c.trackSlugs
    ? c.trackSlugs.map((s) => allTracks.find((t) => t.slug === s)).filter(Boolean)
    : allTracks;
  const items = selected.map((t) => `
      <a class="song-card" href="/songs/${t.slug}/">
        <span class="song-card-title">${esc(t.title)}</span>
        <span class="song-card-composer">${esc(t.composer)}</span>
      </a>`).join('\n');
  const specRows = c.includeSpecTable
    ? selected.map((t) => {
        const spec = trackSpecs.get(t.slug);
        if (!spec) throw new Error(`Missing parsed MIDI spec for ${t.slug}`);
        const midHref = `/songs/${t.slug}/melody.mid`;
        const playerHref = `/?mid=${midHref}&name=${encodeURIComponent(t.title)}#player`;
        return `
            <tr>
              <td class="spec-song"><a href="/songs/${t.slug}/">${esc(t.title)}</a></td>
              <td>${esc(t.composer)}</td>
              <td>${esc(t.era)}</td>
              <td class="mono-cell">${esc(t.key)}</td>
              <td class="mono-cell">SMF Type ${spec.format} (${spec.trackCount} track)</td>
              <td class="mono-cell num-cell">${spec.bpm}</td>
              <td class="mono-cell num-cell">${spec.noteCount}</td>
              <td class="mono-cell num-cell">${spec.durationSec}s</td>
              <td class="mono-cell">${noteName(spec.minPitch)}–${noteName(spec.maxPitch)}</td>
              <td class="mono-cell num-cell">${spec.byteLength} B</td>
              <td class="spec-actions"><a href="${midHref}" download="${t.slug}.mid">melody.mid</a><span aria-hidden="true"> · </span><a href="${esc(playerHref)}">Open in player</a></td>
            </tr>`;
      }).join('')
    : '';
  const specSection = c.includeSpecTable
    ? `
        <section id="midi-spec-table" class="spec-section" aria-labelledby="midi-spec-heading">
          <h2 id="midi-spec-heading" class="hub-section">${esc(c.specTableTitle || 'Public-domain MIDI specification table')}</h2>
          <p class="section-intro">${c.specTableIntro ? esc(c.specTableIntro) : `Every value below is parsed directly from each track's checked-in <code>melody.mid</code> binary (SMF Type 0, 1 track, ${MIDI_TPQ} PPQ) and verified against <code>scripts/track-data.json</code>.`}</p>
          <div class="spec-table-wrap">
            <table class="spec-table">
              <thead>
                <tr>
                  <th scope="col">Song</th>
                  <th scope="col">Composer / Origin</th>
                  <th scope="col">Category / Era</th>
                  <th scope="col">Key</th>
                  <th scope="col">Format</th>
                  <th scope="col">BPM</th>
                  <th scope="col">Notes</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Pitch Range</th>
                  <th scope="col">File Size</th>
                  <th scope="col">Download &amp; Play</th>
                </tr>
              </thead>
              <tbody>${specRows}
              </tbody>
            </table>
          </div>
        </section>`
    : '';
  const plainCitation = `MIDI Player Online. "Public Domain MIDI Library (${selected.length} SMF Type 0 Melodies)." MIDI Player Online, updated ${modifiedDate}, ${SITE_URL}/songs/${c.slug}/`;
  const htmlCitation = `<a href="${SITE_URL}/songs/${c.slug}/">Public Domain MIDI Library (${selected.length} SMF Type 0 files)</a> by MIDI Player Online (updated ${modifiedDate}).`;
  const citationSection = c.includeCitationBlock
    ? `
        <section id="how-to-cite" class="cite-card" aria-labelledby="cite-heading">
          <h2 id="cite-heading">How to cite &amp; reuse</h2>
          <p class="cite-lead">All ${selected.length} underlying melodies in this library are in the public domain (composers deceased 70+ years or traditional folk melodies). Each <code>melody.mid</code> is an original single-track, simplified melody arrangement (SMF Type 0, 480 PPQ) generated from our own note data with no copyrighted arrangements or performances.</p>
          <p class="cite-lead">You may freely download, play, study, arrange, and link to these files for lessons, tutorials, research, or software demos. Attribution back to <a href="${SITE_URL}/songs/${c.slug}/">${SITE_URL}/songs/${c.slug}/</a> is appreciated.</p>
          <p class="cite-lead">If you want to practise these melodies rather than reuse the files, <a href="https://orfeo.cc/">Orfeo</a> is a free practice app that works with lesson-ready MIDI arrangements.</p>
          <div class="cite-grid">
            <div class="cite-box">
              <div class="cite-box-head">
                <span class="cite-label">Plain-text citation</span>
                <button type="button" class="cite-copy-btn" data-copy-target="cite-plain" hidden>Copy plain text</button>
              </div>
              <pre class="cite-pre"><code id="cite-plain">${esc(plainCitation)}</code></pre>
            </div>
            <div class="cite-box">
              <div class="cite-box-head">
                <span class="cite-label">HTML link snippet</span>
                <button type="button" class="cite-copy-btn" data-copy-target="cite-html" hidden>Copy HTML</button>
              </div>
              <pre class="cite-pre"><code id="cite-html">${esc(htmlCitation)}</code></pre>
            </div>
          </div>
          <p id="cite-copy-status" class="cite-status" aria-live="polite">Select and copy either snippet directly.</p>
        </section>`
    : '';
  const metaAndNav = c.includeSpecTable || c.includeCitationBlock || c.extraSectionsHtml
    ? `
        <div class="hub-meta-bar">
          <span>${selected.length} verified tracks · SMF Type 0 (1 track, ${MIDI_TPQ} PPQ) · Updated <time datetime="${modifiedDate}">${modifiedDate}</time></span>
          <nav class="hub-jump" aria-label="Page sections">
            ${c.includeSpecTable ? '<a href="#midi-spec-table">Specification table</a>' : ''}
            ${c.extraSectionsHtml ? '<a href="#christmas-practice-guide">Practice guide</a>' : ''}
            ${c.includeCitationBlock ? '<a href="#how-to-cite">How to cite &amp; reuse</a>' : ''}
            <a href="#song-library">Song cards</a>
            <a href="#faq">FAQ</a>
          </nav>
        </div>`
    : '';
  const extraStyles = c.includeSpecTable || c.includeCitationBlock || c.extraSectionsHtml
    ? `
      .hub-meta-bar{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px 20px;padding:14px 18px;border:1px solid var(--line);border-radius:10px;background:#fff;margin-bottom:28px;font-family:var(--mono);font-size:11px;color:var(--muted)}
      .hub-jump{display:flex;flex-wrap:wrap;gap:14px}
      .hub-jump a{color:var(--coral);text-decoration:none}
      .hub-jump a:hover{text-decoration:underline}
      .section-intro{color:var(--muted);font-size:13px;line-height:1.7;margin:0 0 16px;max-width:720px}
      .section-intro code,.cite-lead code,.guide-card code{font-family:var(--mono);font-size:12px;background:#eeebe3;padding:2px 5px;border-radius:4px;color:var(--ink)}
      .guide-card{margin-top:36px;padding:24px;border:1px solid var(--line);border-radius:10px;background:#fff}
      .guide-card h2{font-size:22px;letter-spacing:-.03em;margin:0 0 12px;font-weight:700}
      .guide-card p,.guide-card li{color:#5f5c55;font-size:13px;line-height:1.75;max-width:760px}
      .guide-card ul{padding-left:20px;margin:12px 0 0}
      .guide-card li{margin-bottom:8px}
      .guide-card a{color:var(--coral);font-weight:600;text-decoration:none}
      .guide-card a:hover{text-decoration:underline}
      .spec-table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:#fff;-webkit-overflow-scrolling:touch}
      .spec-table{width:100%;border-collapse:collapse;font-size:12px;text-align:left}
      .spec-table th{font-family:var(--mono);font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);background:#faf8f3;padding:11px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
      .spec-table td{padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top;line-height:1.5;color:var(--ink)}
      .spec-table tbody tr:last-child td{border-bottom:0}
      .spec-table tbody tr:hover{background:#fcfaf6}
      .spec-song a,.spec-actions a{color:var(--coral);text-decoration:none;font-weight:600}
      .spec-song a:hover,.spec-actions a:hover{text-decoration:underline}
      .mono-cell{font-family:var(--mono);font-size:11px;white-space:nowrap}
      .num-cell{text-align:right}
      .spec-actions{white-space:nowrap;font-family:var(--mono);font-size:11px}
      .cite-card{margin-top:44px;padding:24px;border:1px solid var(--line);border-radius:10px;background:#fff}
      .cite-card h2{font-size:22px;letter-spacing:-.03em;margin:0 0 12px;font-weight:700}
      .cite-lead{color:#5f5c55;font-size:13px;line-height:1.75;margin:0 0 12px;max-width:760px}
      .cite-lead a{color:var(--coral)}
      .cite-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:16px}
      .cite-box{border:1px solid var(--line);border-radius:8px;padding:14px;background:#faf8f3;min-width:0}
      .cite-box-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
      .cite-label{font-family:var(--mono);font-size:10px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
      .cite-copy-btn{border:1px solid var(--coral);background:#fff;color:var(--coral);border-radius:6px;padding:6px 10px;font:11px var(--mono);cursor:pointer}
      .cite-copy-btn[hidden]{display:none}
      .cite-copy-btn:hover{background:var(--coral);color:#fff}
      .cite-pre{margin:0;padding:10px 12px;border-radius:6px;background:#fff;border:1px solid var(--line);font-family:var(--mono);font-size:11px;line-height:1.6;white-space:pre-wrap;word-break:break-word;color:var(--ink);user-select:all}
      .cite-status{margin:12px 0 0;font-family:var(--mono);font-size:11px;color:var(--muted)}
      @media(max-width:700px){.cite-grid{grid-template-columns:1fr}.cite-copy-btn{min-height:44px;padding:10px 14px}}`
    : '';
  const copyScript = c.includeCitationBlock
    ? `
    <script>
      (function () {
        var statusEl = document.getElementById('cite-copy-status');
        function fallbackCopy(text) {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          var ok = false;
          try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
          document.body.removeChild(ta);
          return ok;
        }
        if (statusEl) statusEl.textContent = 'Copy either snippet above with one click, or select and copy the text directly.';
        document.querySelectorAll('.cite-copy-btn').forEach(function (btn) {
          btn.hidden = false;
          btn.addEventListener('click', function () {
            var targetId = btn.getAttribute('data-copy-target');
            var codeEl = targetId ? document.getElementById(targetId) : null;
            if (!codeEl) return;
            var text = codeEl.textContent || '';
            var label = btn.textContent;
            function done(ok) {
              btn.textContent = ok ? 'Copied!' : 'Select & copy';
              if (statusEl) statusEl.textContent = ok ? 'Copied citation snippet to clipboard.' : 'Clipboard access unavailable; select the snippet above and copy manually.';
              setTimeout(function () { btn.textContent = label; }, 2000);
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
            } else {
              done(fallbackCopy(text));
            }
          });
        });
      })();
    </script>`
    : '';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: c.h1,
    description: c.metaDescription,
    url: `${SITE_URL}/songs/${c.slug}/`,
    ...(c.includeSpecTable ? { numberOfItems: selected.length } : {}),
    author: { '@type': 'Organization', name: 'MIDI Player Online', url: SITE_URL },
    datePublished: LAUNCH_DATE,
    dateModified: modifiedDate
  };
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: c.faqs.map((f) => ({
      '@type': 'Question', name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a }
    }))
  };
  const faqHtml = c.faqs.map((f) => `
      <div class="faq-item">
        <h3>${esc(f.q)}</h3>
        <p>${esc(f.a)}</p>
      </div>`).join('\n');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="${esc(c.metaDescription)}" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="canonical" href="${SITE_URL}/songs/${c.slug}/" />
    <meta name="adsense-client" content="${ADSENSE_CLIENT}" />
    <meta name="ga-measurement" content="${GA_ID}" />
    <meta property="og:title" content="${esc(c.pageTitle)}" />
    <meta property="og:description" content="${esc(c.ogDescription)}" />
    <meta property="og:url" content="${SITE_URL}/songs/${c.slug}/" />
    <meta property="og:image" content="${SITE_URL}/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@ovsvoyager" />
    <meta name="twitter:title" content="${esc(c.pageTitle)}" />
    <meta name="twitter:description" content="${esc(c.ogDescription)}" />
    <meta name="twitter:image" content="${SITE_URL}/og-image.png" />
    <title>${esc(c.pageTitle)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
    <script type="application/ld+json">${JSON.stringify(ORG_SCHEMA)}</script>
    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
    <script type="application/ld+json">${JSON.stringify(faqLd)}</script>
    <link rel="stylesheet" href="/styles.css" />
    <style>
      .hub-page{max-width:960px;margin:0 auto;padding:64px 24px 90px}
      .hub-page h1{font-size:clamp(34px,4.5vw,52px);letter-spacing:-.06em;margin:8px 0 10px;font-weight:800}
      .hub-sub{color:var(--muted);font-size:14px;line-height:1.7;max-width:620px;margin-bottom:40px}
      .song-cards{display:grid;grid-template-columns:1fr 1fr;gap:18px}
      .song-card{border:1px solid var(--line);border-radius:10px;padding:20px 22px;text-decoration:none;transition:.15s;background:#fff}
      .song-card:hover{border-color:var(--coral);transform:translateY(-2px)}
      .song-card-title{display:block;font-size:17px;font-weight:700;color:var(--ink);letter-spacing:-.02em;margin-bottom:5px}
      .song-card-composer{display:block;font-family:var(--mono);font-size:10px;color:var(--muted);letter-spacing:.06em}
      .hub-section{font-size:22px;letter-spacing:-.03em;margin:44px 0 14px;font-weight:700}
      .faq-grid{display:grid;grid-template-columns:1fr 1fr;gap:26px;margin-top:8px}
      .faq-item{border-left:1px solid var(--line);padding-left:18px}
      .faq-item h3{font-size:14px;margin:0 0 8px;letter-spacing:-.02em}
      .faq-item p{font-size:12px;color:var(--muted);line-height:1.7;margin:0}
      .back-home{display:inline-block;margin-bottom:26px;font-family:var(--mono);font-size:11px;color:var(--muted);text-decoration:none}
      .back-home:hover{color:var(--coral)}${extraStyles}
      @media(max-width:700px){.song-cards{grid-template-columns:1fr}.faq-grid{grid-template-columns:1fr;gap:20px}}
    </style>
${GTM_SNIPPET}
  </head>
  <body>
    <div class="shell">
      <header class="topbar">
        <a class="brand" href="/" aria-label="MIDI Player Online home"><span class="brand-mark"><i></i><i></i><i></i><i></i></span><span>MIDI<span class="brand-dim">PLAYER ONLINE</span></span></a>
        <nav class="nav-links" aria-label="Main navigation"><a href="/">Player</a><a href="/songs/">Songs</a></nav>
      </header>
      <main class="hub-page">
        <a class="back-home" href="/songs/">← All songs</a>
        <h1>${esc(c.h1)}</h1>
        <p class="hub-sub">${esc(c.sub)}</p>${metaAndNav}${specSection}${c.extraSectionsHtml || ''}${citationSection}
        ${c.includeSpecTable || c.includeCitationBlock || c.extraSectionsHtml ? `<h2 id="song-library" class="hub-section">Browse all ${selected.length} songs</h2>\n        ` : ''}<div class="song-cards">
${items}
        </div>
        <h2 id="faq" class="hub-section">Frequently asked questions</h2>
        <div class="faq-grid">
${faqHtml}
        </div>
        <div class="ad-slot" aria-hidden="true"></div>
      </main>
      <footer><span>MIDI Player Online · play MIDI files online</span><span>100% local · free · no account · <a href="/privacy/">Privacy</a></span></footer>
    </div>
    <script src="/ads.js" defer></script>
    <script src="/ga.js" defer></script>${copyScript}
  </body>
</html>
`;
}

// ---- demo-player.js (self-contained WebAudio, CSP-safe external file) ----
const demoPlayerJs = `(function () {
  var canvas = document.getElementById('demoCanvas');
  if (!canvas || !window.TRACK_DATA) return;
  var ctx = canvas.getContext('2d');
  var data = window.TRACK_DATA;
  var bpm = data.bpm || 100;
  var spb = 60 / bpm; // seconds per beat
  var notes = (data.notes || []).map(function (n) {
    return { start: n[0] * spb, pitch: n[1], duration: Math.max(0.15, n[2] * spb) };
  });
  var duration = notes.reduce(function (m, n) { return Math.max(m, n.start + n.duration); }, 1);
  var audio = null, master = null, playing = false, raf = 0, elapsed = 0, playStart = 0;
  var sources = [], playRequest = 0;
  var btn = document.getElementById('demoPlay');
  var range = document.getElementById('demoProgress');
  var timeEl = document.getElementById('demoTime');
  var colors = ['#e76d52', '#e2c15a', '#6f91b8', '#86aa81', '#d88cba', '#9b9bdb'];

  // Fit the visible pitch window to this melody so short-range tunes fill the roll.
  var lowest = notes.reduce(function (m, n) { return Math.min(m, n.pitch); }, 127);
  var highest = notes.reduce(function (m, n) { return Math.max(m, n.pitch); }, 0);
  var span = Math.max(14, highest - lowest + 4);
  var minP = lowest - Math.round((span - (highest - lowest)) / 2);
  var maxP = minP + span;
  var cssW = 300, cssH = 220;

  function draw() {
    ctx.clearRect(0, 0, cssW, cssH);
    var w = cssW, h = cssH;
    var rangeP = maxP - minP;
    var pxPerSec = w / duration;
    notes.forEach(function (n, i) {
      var y = h - ((n.pitch - minP) / rangeP) * (h - 20) - 10;
      var x = n.start * pxPerSec;
      var nw = Math.max(3, n.duration * pxPerSec - 2);
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(x, y, nw, 8);
    });
    if (playing) {
      var px = elapsed * pxPerSec;
      ctx.fillStyle = '#e76d52';
      ctx.fillRect(Math.min(w - 1, px), 0, 2, h);
    }
  }

  async function ensureAudio() {
    if (!audio) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('Web Audio is not supported in this browser');
      audio = new AC();
      master = audio.createGain();
      master.gain.value = 0.5;
      master.connect(audio.destination);
    }
    if (audio.state === 'suspended') await audio.resume();
    return true;
  }

  function stopSources() {
    sources.forEach(function (source) { try { source.stop(); } catch (_) {} });
    sources = [];
  }

  function schedule(from) {
    stopSources();
    var now = audio.currentTime + 0.05;
    notes.forEach(function (n) {
      if (n.start + n.duration <= from) return;
      var remaining = n.start + n.duration - Math.max(from, n.start);
      var t = now + Math.max(0, n.start - from);
      var osc = audio.createOscillator();
      var g = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 440 * Math.pow(2, (n.pitch - 69) / 12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.03, remaining));
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + remaining + 0.05);
      sources.push(osc);
    });
  }

  function fmt(s) { s = Math.max(0, s); return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); }

  function tick() {
    elapsed = (performance.now() - playStart) / 1000;
    if (elapsed >= duration) { stop(); elapsed = duration; }
    range.value = String((elapsed / duration) * 100);
    timeEl.textContent = fmt(elapsed) + ' / ' + fmt(duration);
    draw();
    if (playing) raf = requestAnimationFrame(tick);
  }

  async function play() {
    var request = ++playRequest;
    playing = true;
    btn.textContent = 'Ⅱ';
    btn.setAttribute('aria-label', 'Pause');
    try {
      await ensureAudio();
      if (request !== playRequest || !playing) return;
      playStart = performance.now() - elapsed * 1000;
      schedule(elapsed);
      raf = requestAnimationFrame(tick);
    } catch (error) {
      if (request !== playRequest) return;
      stop();
      timeEl.textContent = 'Playback unavailable: ' + error.message;
    }
  }

  function stop() {
    ++playRequest;
    playing = false;
    stopSources();
    cancelAnimationFrame(raf);
    btn.textContent = '\\u25B6';
    btn.setAttribute('aria-label', 'Play');
  }

  btn.addEventListener('click', function () {
    if (playing) { stop(); }
    else { if (elapsed >= duration) { elapsed = 0; } play(); }
  });

  range.addEventListener('input', function () {
    elapsed = (Number(range.value) / 100) * duration;
    timeEl.textContent = fmt(elapsed) + ' / ' + fmt(duration);
    if (playing && audio) {
      playStart = performance.now() - elapsed * 1000;
      schedule(elapsed);
    }
    draw();
  });

  function resize() {
    var dpr = window.devicePixelRatio || 1;
    var rect = canvas.getBoundingClientRect();
    cssW = Math.max(1, Math.round(rect.width));
    cssH = Math.max(1, Math.round(rect.height));
    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  window.addEventListener('resize', resize);
  resize();
  timeEl.textContent = '0:00 / ' + fmt(duration);
  draw();
})();
`;

// ---- write demo-player.js ----
await mkdir(OUT_DIR, { recursive: true });
await writeFile(join(OUT_DIR, 'demo-player.js'), demoPlayerJs);

// ---- write track pages + MIDI files ----
const trackSpecs = new Map();
for (let i = 0; i < tracks.length; i++) {
  const track = tracks[i];
  const prev = tracks[i - 1] || null;
  const next = tracks[i + 1] || null;
  const dir = join(OUT_DIR, track.slug);
  await mkdir(dir, { recursive: true });
  const midiBytes = encodeMidi(track);
  const spec = inspectMidi(midiBytes);
  if (spec.format !== 0 || spec.trackCount !== 1 || spec.noteCount !== track.notes.length || spec.bpm !== track.bpm || spec.durationSec !== durationSeconds(track)) {
    throw new Error(`MIDI spec verification failed for ${track.slug}`);
  }
  trackSpecs.set(track.slug, spec);
  await writeFile(join(dir, 'index.html'), renderPage(track, prev, next, RELATED[i], spec));
  await writeFile(join(dir, 'melody.mid'), midiBytes);
}

// ---- write collection hubs ----
for (const c of COLLECTIONS) {
  const dir = join(OUT_DIR, c.slug);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), renderCollectionHub(c, tracks, trackSpecs));
}

// ---- write hub ----
// The hub is served at /songs/ (songs/index.html). songs-index.html is kept only
// as a legacy redirect stub so old /songs/songs-index.html links don't 404.
await writeFile(join(OUT_DIR, 'index.html'), renderHub(tracks));
await writeFile(join(OUT_DIR, 'songs-index.html'), `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex" />
    <title>Public Domain Songs — Play Online | MIDI Player Online</title>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="canonical" href="${SITE_URL}/songs/" />
    <link rel="stylesheet" href="/styles.css" />
${GTM_SNIPPET}
  </head>
  <body>
<p style="padding:40px;font-family:sans-serif">This page has moved to <a href="/songs/">/songs/</a>.</p>
<meta http-equiv="refresh" content="0; url=/songs/">
</body>
</html>
`);

// ---- update sitemap (static site: sitemap lives at repo root, not public/) ----
const sitemapPath = join(ROOT, 'sitemap.xml');
let sitemap = await readFile(sitemapPath, 'utf8');
const LASTMOD = MODIFIED_DATE;
const songUrls = tracks
  .map((t) => `  <url>\n    <loc>${SITE_URL}/songs/${t.slug}/</loc>\n    <lastmod>${t.dateModified || LASTMOD}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.8</priority>\n  </url>`)
  .join('\n');
const collectionUrls = COLLECTIONS
  .map((c) => `  <url>\n    <loc>${SITE_URL}/songs/${c.slug}/</loc>\n    <lastmod>${c.dateModified || LASTMOD}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.9</priority>\n  </url>`)
  .join('\n');
const hubUrl = `  <url>\n    <loc>${SITE_URL}/songs/</loc>\n    <lastmod>${LASTMOD}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.9</priority>\n  </url>`;
// remove previously generated /songs/ entries, then re-insert before </urlset>.
// The insertion index must be computed AFTER the removal — a stale index leaves
// </urlset> stranded mid-file once entries shrink the string.
sitemap = sitemap.replace(/  <url>\n    <loc>https:\/\/midiplayeronline\.com\/songs\/[^<]*<\/loc>[\s\S]*?<\/url>\n/g, '');
const urlsetIndex = sitemap.indexOf('</urlset>');
const newBlock = collectionUrls + '\n' + songUrls + '\n' + hubUrl;
sitemap = sitemap.slice(0, urlsetIndex) + newBlock + '\n' + sitemap.slice(urlsetIndex);
await writeFile(sitemapPath, sitemap);

console.log(`Generated ${tracks.length} song pages + songs-index.html + demo-player.js`);
console.log(`Output: ${OUT_DIR}`);
let bytes = 0;
for (const t of tracks) bytes += (await readFile(join(OUT_DIR, t.slug, 'index.html'))).length;
console.log(`Total page bytes: ${bytes}`);