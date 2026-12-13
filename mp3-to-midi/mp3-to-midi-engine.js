(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Mp3ToMidiEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var MAX_FILE_BYTES = 50 * 1024 * 1024;
  var SUPPORTED_AUDIO_EXT = /\.(wav|mp3|ogg|oga|m4a|aac|flac|webm|opus|aif|aiff)$/i;

  var SAMPLES = {
    twinkle: {
      id: 'twinkle',
      title: 'Twinkle Opening (100 BPM)',
      bpm: 100,
      notes: [
        [0, 60, 0.55], [0.6, 60, 0.55], [1.2, 67, 0.55], [1.8, 67, 0.55],
        [2.4, 69, 0.55], [3.0, 69, 0.55], [3.6, 67, 1.1]
      ]
    },
    arpeggio: {
      id: 'arpeggio',
      title: 'C Major Arpeggio (120 BPM)',
      bpm: 120,
      notes: [
        [0, 60, 0.45], [0.5, 64, 0.45], [1.0, 67, 0.45], [1.5, 72, 0.45],
        [2.0, 71, 0.45], [2.5, 67, 0.45], [3.0, 65, 0.45], [3.5, 64, 0.9]
      ]
    }
  };

  function midiToNoteName(midi) {
    if (midi === null || midi === undefined || isNaN(midi)) return '—';
    var m = Math.round(midi);
    return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function classifyAudioFile(fileName, bytes, fileSize) {
    var name = String(fileName || '').trim();
    if (fileSize && fileSize > MAX_FILE_BYTES) {
      return { ok: false, error: 'File exceeds the 50 MB browser limit. Trim or compress the audio first.' };
    }
    if (bytes && bytes.length >= 4) {
      var head = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      if (head === 'MThd') {
        return { ok: false, error: 'This is already a Standard MIDI File (.mid). Open it in the Online MIDI Player or MIDI Viewer instead.' };
      }
      if (head === 'PK\x03\x04') {
        return { ok: false, error: 'ZIP archives are not supported. Unzip and choose an audio file directly.' };
      }
      if (head === '%PDF') {
        return { ok: false, error: 'PDF files are not audio files. Drop an MP3, WAV, OGG, M4A, or FLAC recording.' };
      }
    }
    if (/\.(mid|midi)$/i.test(name)) {
      return { ok: false, error: 'This file is already a MIDI file (.mid). Open it in the Online MIDI Player or MIDI Viewer.' };
    }
    if (name && !SUPPORTED_AUDIO_EXT.test(name)) {
      return { ok: false, error: 'Unsupported file type ("' + name + '"). Use MP3, WAV, OGG, M4A, AAC, FLAC, or WebM audio.' };
    }
    return { ok: true };
  }

  function mixToMono(audioBuffer) {
    var ch = audioBuffer.numberOfChannels || 1;
    var len = audioBuffer.length;
    if (ch === 1) return audioBuffer.getChannelData(0);
    var out = new Float32Array(len);
    for (var c = 0; c < ch; c++) {
      var data = audioBuffer.getChannelData(c);
      for (var i = 0; i < len; i++) out[i] += data[i] / ch;
    }
    return out;
  }

  function yinFramePitch(frame, sampleRate, minFreq, maxFreq, clarityThreshold) {
    var n = frame.length;
    var halfLen = Math.floor(n / 2);
    var maxLag = Math.min(halfLen, Math.floor(sampleRate / minFreq));
    var minLag = Math.max(2, Math.floor(sampleRate / maxFreq));
    if (maxLag <= minLag + 2) return null;

    var diff = new Float32Array(maxLag + 1);
    for (var tau = 1; tau <= maxLag; tau++) {
      var sum = 0;
      for (var j = 0; j < halfLen; j++) {
        var d = frame[j] - frame[j + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    var cmndf = new Float32Array(maxLag + 1);
    cmndf[0] = 1;
    var running = 0;
    for (var t = 1; t <= maxLag; t++) {
      running += diff[t];
      cmndf[t] = running > 0 ? (diff[t] * t) / running : 1;
    }

    var yinThresh = 1 - clarityThreshold;
    var bestTau = -1;
    for (var lag = minLag; lag <= maxLag; lag++) {
      if (cmndf[lag] < yinThresh) {
        while (lag + 1 <= maxLag && cmndf[lag + 1] < cmndf[lag]) lag++;
        bestTau = lag;
        break;
      }
    }
    if (bestTau === -1) return null;

    var clarity = Math.max(0, Math.min(1, 1 - cmndf[bestTau]));
    if (clarity < clarityThreshold) return null;

    var refined = bestTau;
    if (bestTau > minLag && bestTau < maxLag) {
      var y0 = cmndf[bestTau - 1];
      var y1 = cmndf[bestTau];
      var y2 = cmndf[bestTau + 1];
      var denom = 2 * (y0 - 2 * y1 + y2);
      if (Math.abs(denom) > 1e-9) {
        var shift = (y0 - y2) / denom;
        if (shift > -0.5 && shift < 0.5) refined = bestTau + shift;
      }
    }

    var freq = sampleRate / refined;
    if (freq < minFreq || freq > maxFreq) return null;
    var midi = Math.round(69 + 12 * (Math.log(freq / 440) / Math.LN2));
    return { midi: midi, freq: freq, clarity: clarity };
  }

  function medianInt(arr) {
    var copy = arr.slice().sort(function (a, b) { return a - b; });
    return copy[Math.floor(copy.length / 2)];
  }

  function quantizeNotes(notes, bpm, grid) {
    if (!grid || grid === 'off') return notes;
    var stepDiv = grid === '1/8' ? 2 : 4; // subdivisions per quarter-note beat
    var stepSec = (60 / bpm) / stepDiv;
    return notes.map(function (n) {
      var qStart = Math.max(0, Math.round(n.start / stepSec) * stepSec);
      var qDur = Math.max(stepSec, Math.round(n.dur / stepSec) * stepSec);
      return { pitch: n.pitch, start: +qStart.toFixed(4), dur: +qDur.toFixed(4), clarity: n.clarity };
    });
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

  function encodeSmf(notes, bpm, trackName) {
    var tempo = Math.max(40, Math.min(240, Math.round(Number(bpm) || 120)));
    var tpq = 480;
    var usPerBeat = Math.round(60000000 / tempo);
    var secPerBeat = 60 / tempo;
    var events = [];

    events.push({ tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff] });
    var label = String(trackName || 'Converted Melody').slice(0, 64);
    var nameBytes = [0xff, 0x03, label.length];
    for (var c = 0; c < label.length; c++) nameBytes.push(label.charCodeAt(c) & 0x7f);
    events.push({ tick: 0, order: 1, bytes: nameBytes });
    events.push({ tick: 0, order: 2, bytes: [0xc0, 0x00] });

    for (var i = 0; i < notes.length; i++) {
      var n = notes[i];
      var pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
      var onTick = Math.max(0, Math.round((n.start / secPerBeat) * tpq));
      var offTick = Math.max(onTick + 1, Math.round(((n.start + n.dur) / secPerBeat) * tpq));
      events.push({ tick: onTick, order: 4, bytes: [0x90, pitch, 96] });
      events.push({ tick: offTick, order: 3, bytes: [0x80, pitch, 64] });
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
    body.push(0x00, 0xff, 0x2f, 0x00);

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

    var out = new Uint8Array(header.length + trkHead.length + body.length);
    out.set(header, 0);
    out.set(trkHead, header.length);
    out.set(body, header.length + trkHead.length);
    return out;
  }

  function transcribePcmToMidi(samples, sampleRate, options) {
    options = options || {};
    var sr = Number(sampleRate) || 44100;
    var clarityThreshold = options.clarityThreshold !== undefined ? Number(options.clarityThreshold) : 0.76;
    var silenceThreshold = options.silenceThreshold !== undefined ? Number(options.silenceThreshold) : 0.012;
    var minNoteSec = options.minNoteSec !== undefined ? Number(options.minNoteSec) : 0.08;
    var bpm = Math.max(40, Math.min(240, Number(options.bpm) || 120));
    var quantize = options.quantize || 'off';
    var maxAnalyzeSec = options.maxAnalyzeSec || 120;
    var trackName = options.trackName || 'Converted Melody';

    if (!samples || samples.length < 1024 || sr <= 0) {
      return { status: 'error', notes: [], midiBytes: null, message: 'Audio buffer is empty or too short.' };
    }

    var totalDur = samples.length / sr;
    var truncated = totalDur > maxAnalyzeSec;
    var analyzeLen = truncated ? Math.floor(sr * maxAnalyzeSec) : samples.length;

    var peak = 0;
    var sumSq = 0;
    for (var i = 0; i < analyzeLen; i++) {
      var v = samples[i];
      var a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      sumSq += v * v;
    }
    var overallRms = Math.sqrt(sumSq / analyzeLen);
    if (peak < 0.005 || overallRms < 0.0015) {
      return {
        status: 'silence',
        notes: [],
        midiBytes: null,
        durationSec: +totalDur.toFixed(2),
        avgClarity: 0,
        confidenceLevel: 'none',
        message: 'Audio appears silent or too quiet to detect any notes.'
      };
    }

    var frameSize = sr >= 40000 ? 2048 : 1024;
    var hop = Math.max(256, Math.round(sr * 0.02)); // ~20 ms hop
    var frameCount = Math.floor((analyzeLen - frameSize) / hop) + 1;
    var frames = [];

    for (var f = 0; f < frameCount; f++) {
      var off = f * hop;
      var slice = samples.subarray(off, off + frameSize);
      var fSq = 0;
      for (var k = 0; k < frameSize; k++) fSq += slice[k] * slice[k];
      var fRms = Math.sqrt(fSq / frameSize);
      var timeSec = off / sr;
      if (fRms < silenceThreshold) {
        frames.push({ time: timeSec, midi: null, clarity: 0, rms: fRms });
        continue;
      }
      var det = yinFramePitch(slice, sr, 65, 1200, clarityThreshold);
      if (det) frames.push({ time: timeSec, midi: det.midi, clarity: det.clarity, rms: fRms });
      else frames.push({ time: timeSec, midi: null, clarity: 0, rms: fRms });
    }

    // 3-frame median smoothing to suppress isolated 1-frame pitch glitches
    var smoothed = frames.map(function (fr, idx) {
      if (fr.midi === null) return fr;
      var win = [fr.midi];
      if (idx > 0 && frames[idx - 1].midi !== null) win.push(frames[idx - 1].midi);
      if (idx + 1 < frames.length && frames[idx + 1].midi !== null) win.push(frames[idx + 1].midi);
      return { time: fr.time, midi: medianInt(win), clarity: fr.clarity, rms: fr.rms };
    });

    // Group frames into notes; split repeated same-pitch notes on clear amplitude re-attack
    var rawNotes = [];
    var cur = null;
    var hopSec = hop / sr;
    var prevRms = 0;

    for (var j = 0; j < smoothed.length; j++) {
      var fr2 = smoothed[j];
      if (fr2.midi === null) {
        if (cur) {
          if (cur.end - cur.start >= minNoteSec) {
            rawNotes.push({
              pitch: cur.pitch,
              start: +cur.start.toFixed(4),
              dur: +(cur.end - cur.start).toFixed(4),
              clarity: +(cur.claritySum / cur.count).toFixed(3)
            });
          }
          cur = null;
        }
        prevRms = fr2.rms;
        continue;
      }

      var reAttack = cur && cur.pitch === fr2.midi && (fr2.time - cur.start >= minNoteSec) && (prevRms > 0 && fr2.rms > prevRms * 2.1);
      if (cur && cur.pitch === fr2.midi && !reAttack && (fr2.time - cur.end) <= hopSec * 2.5) {
        cur.end = fr2.time + hopSec;
        cur.claritySum += fr2.clarity;
        cur.count += 1;
      } else {
        if (cur && cur.end - cur.start >= minNoteSec) {
          rawNotes.push({
            pitch: cur.pitch,
            start: +cur.start.toFixed(4),
            dur: +(cur.end - cur.start).toFixed(4),
            clarity: +(cur.claritySum / cur.count).toFixed(3)
          });
        }
        cur = { pitch: fr2.midi, start: fr2.time, end: fr2.time + hopSec, claritySum: fr2.clarity, count: 1 };
      }
      prevRms = fr2.rms;
    }
    if (cur && cur.end - cur.start >= minNoteSec) {
      rawNotes.push({
        pitch: cur.pitch,
        start: +cur.start.toFixed(4),
        dur: +(cur.end - cur.start).toFixed(4),
        clarity: +(cur.claritySum / cur.count).toFixed(3)
      });
    }

    if (!rawNotes.length) {
      return {
        status: 'no_notes',
        notes: [],
        midiBytes: null,
        durationSec: +totalDur.toFixed(2),
        avgClarity: 0,
        confidenceLevel: 'low',
        message: 'No clear monophonic notes detected. Lower the clarity threshold or try a cleaner single-instrument recording.'
      };
    }

    var finalNotes = quantizeNotes(rawNotes, bpm, quantize);
    var minP = 127;
    var maxP = 0;
    var clarityTotal = 0;
    for (var n = 0; n < finalNotes.length; n++) {
      if (finalNotes[n].pitch < minP) minP = finalNotes[n].pitch;
      if (finalNotes[n].pitch > maxP) maxP = finalNotes[n].pitch;
      clarityTotal += finalNotes[n].clarity;
    }
    var avgClarity = +(clarityTotal / finalNotes.length).toFixed(2);
    var confidenceLevel = avgClarity >= 0.85 ? 'high' : (avgClarity >= 0.72 ? 'medium' : 'low');
    var midiBytes = encodeSmf(finalNotes, bpm, trackName);

    return {
      status: 'ok',
      notes: finalNotes,
      noteCount: finalNotes.length,
      minPitch: minP,
      maxPitch: maxP,
      pitchRange: midiToNoteName(minP) + '–' + midiToNoteName(maxP),
      durationSec: +(Math.min(totalDur, maxAnalyzeSec)).toFixed(2),
      totalDurationSec: +totalDur.toFixed(2),
      truncated: truncated,
      avgClarity: avgClarity,
      confidenceLevel: confidenceLevel,
      bpm: bpm,
      quantize: quantize,
      midiBytes: midiBytes,
      message: 'Detected ' + finalNotes.length + ' notes (' + midiToNoteName(minP) + '–' + midiToNoteName(maxP) + ', ' + confidenceLevel + ' monophonic clarity).' +
        (truncated ? ' Analyzed first ' + maxAnalyzeSec + 's of a ' + totalDur.toFixed(1) + 's file.' : '')
    };
  }

  function synthesizeSample(sampleId, sampleRate) {
    var sr = sampleRate || 22050;
    if (sampleId === 'silence') {
      return { id: 'silence', title: 'Silence Sample (3s)', bpm: 120, sampleRate: sr, samples: new Float32Array(sr * 3), expectedNotes: [] };
    }
    var spec = SAMPLES[sampleId] || SAMPLES.twinkle;
    var maxEnd = 0;
    for (var i = 0; i < spec.notes.length; i++) {
      maxEnd = Math.max(maxEnd, spec.notes[i][0] + spec.notes[i][2]);
    }
    var totalSec = maxEnd + 0.35;
    var pcm = new Float32Array(Math.floor(sr * totalSec));
    for (var j = 0; j < spec.notes.length; j++) {
      var st = spec.notes[j][0];
      var midi = spec.notes[j][1];
      var dur = spec.notes[j][2];
      var freq = midiToFreq(midi);
      var startIdx = Math.floor(st * sr);
      var lenIdx = Math.min(Math.floor(dur * sr), pcm.length - startIdx);
      for (var k = 0; k < lenIdx; k++) {
        var t = k / sr;
        var attack = Math.min(1, t / 0.015);
        var release = Math.min(1, (dur - t) / 0.03);
        var env = Math.max(0, Math.min(attack, release)) * Math.exp(-t * 1.4);
        pcm[startIdx + k] += (0.55 * Math.sin(2 * Math.PI * freq * t) + 0.18 * Math.sin(2 * Math.PI * freq * 2 * t)) * env;
      }
    }
    return {
      id: spec.id,
      title: spec.title,
      bpm: spec.bpm,
      sampleRate: sr,
      samples: pcm,
      expectedNotes: spec.notes.map(function (x) { return x[1]; })
    };
  }

  return {
    SAMPLES: SAMPLES,
    midiToNoteName: midiToNoteName,
    midiToFreq: midiToFreq,
    classifyAudioFile: classifyAudioFile,
    mixToMono: mixToMono,
    transcribePcmToMidi: transcribePcmToMidi,
    encodeSmf: encodeSmf,
    synthesizeSample: synthesizeSample
  };
});
