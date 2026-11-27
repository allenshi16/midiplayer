# MIDI PLAYER ONLINE

A free online MIDI player and explorer.

🌐 **Live site:** [midiplayeronline.com](https://midiplayeronline.com/)

## Development

The repository root is the static web root; no dependencies or build are needed.
Preview with `python3 -m http.server 8000` and open `http://localhost:8000/`.

```sh
node --check app.js
node --check songs/demo-player.js
node --check scripts/generate-track-pages.mjs
node tests/practice-regression.mjs
```

Regression checks use mocked DOM/Web Audio and the real example MIDI. They cover
play/pause/resume/seek, practice steps and looping, repeat sessions, uploaded-file
interruption, load failure, events, and exact generated-player parity. Real audio
output and mobile autoplay behavior still require browser testing.

## Example practice and analytics

The homepage reuses the main player with `songs/twinkle-twinkle/melody.mid`.
`scripts/track-data.json` identifies this traditional French melody as dating to
1761; its collection metadata specifies public-domain compositions without
copyrighted arrangements or performances. The opening eight beats span 4.8 seconds
at the stored 100 BPM. Practice listens at 100%, loops at 70%, then loops at 100%.
Completion is self-reported, not a musical performance assessment. Uploading a
MIDI exits the guided exercise.

Events are queued through the existing GTM `window.dataLayer`:

| Event | Meaning | step |
| --- | --- | --- |
| practice_start | Example loaded and playback started | 1 |
| practice_step_complete | User advances/completes a step | 1, 2, 3 |
| practice_complete | User marks the last step complete | 3 |

All carry `practice_id: 'twinkle-opening-v1'` and
`example_slug: 'twinkle-twinkle'`, with no uploaded filename or MIDI contents.
GTM triggers / GA4 forwarding require separate configuration; queueing alone does
not confirm delivery to an analytics destination. No new analytics service is added.

Update both `songs/demo-player.js` and the `demoPlayerJs` template in
`scripts/generate-track-pages.mjs` when changing the song player. The parity check
runs without writing generated files. `node scripts/generate-track-pages.mjs`
regenerates song pages, MIDI files, the demo player, and sitemap (writes files).
