(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DrumEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TRACKS = [
    { id: 'kick', name: 'Kick', note: 36, keyName: 'C2', gmName: 'Bass Drum 1', color: '#e76d52' },
    { id: 'snare', name: 'Snare', note: 38, keyName: 'D2', gmName: 'Acoustic Snare', color: '#e2c15a' },
    { id: 'chh', name: 'Closed HH', note: 42, keyName: 'F#2', gmName: 'Closed Hi-Hat', color: '#6f91b8' },
    { id: 'ohh', name: 'Open HH', note: 46, keyName: 'A#2', gmName: 'Open Hi-Hat', color: '#86aa81' },
    { id: 'clap', name: 'Hand Clap', note: 39, keyName: 'D#2', gmName: 'Hand Clap', color: '#d88cba' },
    { id: 'ltom', name: 'Low Tom', note: 45, keyName: 'A2', gmName: 'Low Tom', color: '#9b9bdb' },
    { id: 'htom', name: 'High Tom', note: 50, keyName: 'D3', gmName: 'High Tom', color: '#c98b6f' },
    { id: 'crash', name: 'Crash', note: 49, keyName: 'C#3', gmName: 'Crash Cymbal 1', color: '#7fb0a5' }
  ];

  var PRESETS = {
    rock: {
      id: 'rock',
      name: 'Rock',
      bpm: 116,
      swing: 0,
      steps: {
        kick:  [1,0,0,0, 0,0,0,0, 1,0,1,0, 0,0,0,0],
        snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
        chh:   [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0],
        ohh:   [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,1],
        clap:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
        ltom:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
        htom:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,1,0],
        crash: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0]
      }
    },
    lofi: {
      id: 'lofi',
      name: 'Lo-Fi',
      bpm: 82,
      swing: 22,
      steps: {
        kick:  [1,0,0,0, 0,0,0,1, 0,0,1,0, 0,0,0,0],
        snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,1],
        chh:   [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0],
        ohh:   [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
        clap:  [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
        ltom:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
        htom:  [0,0,0,0, 0,0,0,0, 0,0,0,1, 0,0,0,0],
        crash: [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0]
      }
    },
    boombap: {
      id: 'boombap',
      name: 'Boom Bap',
      bpm: 92,
      swing: 18,
      steps: {
        kick:  [1,0,0,0, 0,0,0,1, 0,0,1,0, 0,1,0,0],
        snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
        chh:   [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,0,0],
        ohh:   [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,1,0],
        clap:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 1,0,0,0],
        ltom:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
        htom:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
        crash: [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0]
      }
    },
    house: {
      id: 'house',
      name: 'House',
      bpm: 124,
      swing: 8,
      steps: {
        kick:  [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0],
        snare: [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
        chh:   [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0],
        ohh:   [0,0,1,0, 0,0,1,0, 0,0,1,0, 0,0,1,0],
        clap:  [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
        ltom:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,1],
        htom:  [0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
        crash: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0]
      }
    }
  };

  function createPattern(steps, presetId) {
    var len = steps === 32 ? 32 : 16;
    var preset = PRESETS[presetId] || PRESETS.rock;
    var grid = {};
    var mute = {};
    var solo = {};
    var volume = {};
    for (var i = 0; i < TRACKS.length; i++) {
      var id = TRACKS[i].id;
      var src = preset.steps[id] || [];
      var row = new Array(len);
      for (var s = 0; s < len; s++) row[s] = src[s % 16] ? 1 : 0;
      grid[id] = row;
      mute[id] = false;
      solo[id] = false;
      volume[id] = 0.85;
    }
    return {
      steps: len,
      bpm: preset.bpm,
      swing: preset.swing,
      grid: grid,
      mute: mute,
      solo: solo,
      volume: volume
    };
  }

  function resizePattern(pattern, nextSteps) {
    var len = nextSteps === 32 ? 32 : 16;
    if (pattern.steps === len) return pattern;
    for (var i = 0; i < TRACKS.length; i++) {
      var id = TRACKS[i].id;
      var oldRow = pattern.grid[id] || [];
      var newRow = new Array(len);
      for (var s = 0; s < len; s++) newRow[s] = oldRow[s % oldRow.length] ? 1 : 0;
      pattern.grid[id] = newRow;
    }
    pattern.steps = len;
    return pattern;
  }

  function clearPattern(pattern) {
    for (var i = 0; i < TRACKS.length; i++) {
      var id = TRACKS[i].id;
      for (var s = 0; s < pattern.steps; s++) pattern.grid[id][s] = 0;
    }
    return pattern;
  }

  function randomizePattern(pattern, seed) {
    var state = (seed !== undefined ? seed : (Date.now() & 0xffffffff)) >>> 0;
    function rnd() {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    }
    clearPattern(pattern);
    for (var s = 0; s < pattern.steps; s++) {
      var inBar = s % 16;
      if (inBar === 0 || (inBar === 8 && rnd() > 0.25) || (inBar % 2 === 0 && rnd() > 0.78)) pattern.grid.kick[s] = 1;
      if (inBar === 4 || inBar === 12 || (inBar === 15 && rnd() > 0.75)) pattern.grid.snare[s] = 1;
      if (inBar % 2 === 0 && rnd() > 0.15) pattern.grid.chh[s] = 1;
      if (inBar % 4 === 2 && rnd() > 0.75) pattern.grid.ohh[s] = 1;
      if ((inBar === 4 || inBar === 12) && rnd() > 0.5) pattern.grid.clap[s] = 1;
      if (inBar >= 12 && rnd() > 0.82) pattern.grid.ltom[s] = 1;
      if (inBar >= 13 && rnd() > 0.82) pattern.grid.htom[s] = 1;
      if (s === 0 && rnd() > 0.4) pattern.grid.crash[s] = 1;
    }
    return pattern;
  }

  function isTrackAudible(pattern, trackId) {
    var anySolo = false;
    for (var i = 0; i < TRACKS.length; i++) {
      if (pattern.solo && pattern.solo[TRACKS[i].id]) { anySolo = true; break; }
    }
    if (anySolo) return !!(pattern.solo && pattern.solo[trackId]);
    return !(pattern.mute && pattern.mute[trackId]);
  }

  function stepStartTick(stepIndex, tpq, swingPct) {
    var ticksPerStep = Math.round((tpq || 480) / 4); // 120 ticks per 16th note at 480 TPQ
    var base = stepIndex * ticksPerStep;
    if (stepIndex % 2 === 1 && swingPct > 0) {
      var clamped = Math.max(0, Math.min(50, swingPct));
      base += Math.round((clamped / 100) * ticksPerStep * 0.66);
    }
    return base;
  }

  function writeVarLen(val) {
    var v = Math.max(0, Math.round(val));
    var out = [v & 0x7f];
    v >>= 7;
    while (v > 0) {
      out.unshift((v & 0x7f) | 0x80);
      v >>= 7;
    }
    return out;
  }

  function exportDrumMidi(pattern, options) {
    options = options || {};
    var tpq = 480;
    var bpm = Math.max(40, Math.min(240, Math.round(Number(options.bpm !== undefined ? options.bpm : pattern.bpm) || 120)));
    var swing = Math.max(0, Math.min(50, Number(options.swing !== undefined ? options.swing : pattern.swing) || 0));
    var bars = Math.max(1, Math.min(16, Math.round(Number(options.bars) || 4)));
    var totalSteps = bars * 16;
    var usPerBeat = Math.round(60000000 / bpm);
    var noteLenTicks = Math.round(tpq / 8); // 1/32 note crisp percussion gate
    var events = [];

    events.push({ tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff] });
    events.push({ tick: 0, order: 1, bytes: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] });
    var label = String(options.trackName || 'Drum Machine Ch10').slice(0, 64);
    var nameBytes = [0xff, 0x03, label.length];
    for (var c = 0; c < label.length; c++) nameBytes.push(label.charCodeAt(c) & 0x7f);
    events.push({ tick: 0, order: 2, bytes: nameBytes });

    var noteCount = 0;
    for (var s = 0; s < totalSteps; s++) {
      var patStep = s % pattern.steps;
      var tick = stepStartTick(s, tpq, swing);
      for (var t = 0; t < TRACKS.length; t++) {
        var tr = TRACKS[t];
        if (!isTrackAudible(pattern, tr.id)) continue;
        if (!pattern.grid[tr.id] || !pattern.grid[tr.id][patStep]) continue;
        var vol = pattern.volume && pattern.volume[tr.id] !== undefined ? pattern.volume[tr.id] : 0.85;
        var vel = Math.max(20, Math.min(127, Math.round(vol * 118)));
        // Channel 10 = channel index 9 -> 0x99 Note On, 0x89 Note Off
        events.push({ tick: tick, order: 4, bytes: [0x99, tr.note, vel] });
        events.push({ tick: tick + noteLenTicks, order: 3, bytes: [0x89, tr.note, 0] });
        noteCount += 1;
      }
    }

    events.sort(function (a, b) { return a.tick - b.tick || a.order - b.order; });

    var body = [];
    var prevTick = 0;
    for (var e = 0; e < events.length; e++) {
      var delta = events[e].tick - prevTick;
      prevTick = events[e].tick;
      var vlq = writeVarLen(delta);
      for (var k = 0; k < vlq.length; k++) body.push(vlq[k]);
      for (var b = 0; b < events[e].bytes.length; b++) body.push(events[e].bytes[b]);
    }
    var endTick = totalSteps * Math.round(tpq / 4);
    var endDelta = Math.max(0, endTick - prevTick);
    var endVlq = writeVarLen(endDelta);
    for (var m = 0; m < endVlq.length; m++) body.push(endVlq[m]);
    body.push(0xff, 0x2f, 0x00);

    var header = [
      0x4d, 0x54, 0x68, 0x64,
      0x00, 0x00, 0x00, 0x06,
      0x00, 0x00,
      0x00, 0x01,
      (tpq >> 8) & 0xff, tpq & 0xff
    ];
    var trkHead = [
      0x4d, 0x54, 0x72, 0x6b,
      (body.length >> 24) & 0xff, (body.length >> 16) & 0xff, (body.length >> 8) & 0xff, body.length & 0xff
    ];

    var bytes = new Uint8Array(header.length + trkHead.length + body.length);
    bytes.set(header, 0);
    bytes.set(trkHead, header.length);
    bytes.set(body, header.length + trkHead.length);

    return {
      bytes: bytes,
      bpm: bpm,
      swing: swing,
      bars: bars,
      steps: pattern.steps,
      noteCount: noteCount
    };
  }

  function createNoiseBuffer(audioCtx) {
    var sr = audioCtx.sampleRate || 44100;
    var len = Math.floor(sr * 0.6);
    var buf = audioCtx.createBuffer(1, len, sr);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function triggerDrumSound(audioCtx, dest, noiseBuffer, trackId, time, volume) {
    var t = Math.max(time, audioCtx.currentTime);
    var vol = Math.max(0.01, Math.min(1, volume !== undefined ? volume : 0.85));

    if (trackId === 'kick') {
      var osc = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g).connect(dest);
      osc.start(t);
      osc.stop(t + 0.26);
      return;
    }

    if (trackId === 'snare') {
      var nSrc = audioCtx.createBufferSource();
      nSrc.buffer = noiseBuffer;
      var filt = audioCtx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 1800;
      var ng = audioCtx.createGain();
      ng.gain.setValueAtTime(vol * 0.75, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      nSrc.connect(filt).connect(ng).connect(dest);
      nSrc.start(t);
      nSrc.stop(t + 0.18);

      var body = audioCtx.createOscillator();
      var bg = audioCtx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(190, t);
      body.frequency.exponentialRampToValueAtTime(110, t + 0.08);
      bg.gain.setValueAtTime(vol * 0.55, t);
      bg.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      body.connect(bg).connect(dest);
      body.start(t);
      body.stop(t + 0.12);
      return;
    }

    if (trackId === 'chh' || trackId === 'ohh') {
      var dur = trackId === 'ohh' ? 0.28 : 0.05;
      var hSrc = audioCtx.createBufferSource();
      hSrc.buffer = noiseBuffer;
      var hp = audioCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7200;
      var hg = audioCtx.createGain();
      hg.gain.setValueAtTime(vol * 0.45, t);
      hg.gain.exponentialRampToValueAtTime(0.001, t + dur);
      hSrc.connect(hp).connect(hg).connect(dest);
      hSrc.start(t);
      hSrc.stop(t + dur + 0.02);
      return;
    }

    if (trackId === 'clap') {
      [0, 0.011, 0.022].forEach(function (off, idx) {
        var cSrc = audioCtx.createBufferSource();
        cSrc.buffer = noiseBuffer;
        var bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1350;
        var cg = audioCtx.createGain();
        var decay = idx === 2 ? 0.17 : 0.025;
        cg.gain.setValueAtTime(vol * 0.65, t + off);
        cg.gain.exponentialRampToValueAtTime(0.001, t + off + decay);
        cSrc.connect(bp).connect(cg).connect(dest);
        cSrc.start(t + off);
        cSrc.stop(t + off + decay + 0.02);
      });
      return;
    }

    if (trackId === 'ltom' || trackId === 'htom') {
      var fStart = trackId === 'htom' ? 215 : 130;
      var fEnd = trackId === 'htom' ? 118 : 68;
      var tosc = audioCtx.createOscillator();
      var tg = audioCtx.createGain();
      tosc.type = 'sine';
      tosc.frequency.setValueAtTime(fStart, t);
      tosc.frequency.exponentialRampToValueAtTime(fEnd, t + 0.14);
      tg.gain.setValueAtTime(vol * 0.8, t);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      tosc.connect(tg).connect(dest);
      tosc.start(t);
      tosc.stop(t + 0.24);
      return;
    }

    if (trackId === 'crash') {
      var crSrc = audioCtx.createBufferSource();
      crSrc.buffer = noiseBuffer;
      var chp = audioCtx.createBiquadFilter();
      chp.type = 'highpass';
      chp.frequency.value = 4600;
      var crg = audioCtx.createGain();
      crg.gain.setValueAtTime(vol * 0.5, t);
      crg.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
      crSrc.connect(chp).connect(crg).connect(dest);
      crSrc.start(t);
      crSrc.stop(t + 0.55);
    }
  }

  return {
    TRACKS: TRACKS,
    PRESETS: PRESETS,
    createPattern: createPattern,
    resizePattern: resizePattern,
    clearPattern: clearPattern,
    randomizePattern: randomizePattern,
    isTrackAudible: isTrackAudible,
    stepStartTick: stepStartTick,
    exportDrumMidi: exportDrumMidi,
    createNoiseBuffer: createNoiseBuffer,
    triggerDrumSound: triggerDrumSound
  };
});
