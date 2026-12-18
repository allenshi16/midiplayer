(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChordDetectorEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var MAX_FILE_BYTES = 50 * 1024 * 1024;
  var SUPPORTED_AUDIO_EXT = /\.(wav|mp3|ogg|oga|m4a|aac|flac|webm|opus|aif|aiff)$/i;
  var MIDI_EXT = /\.(mid|midi)$/i;

  var CHORD_TEMPLATES = [
    { quality: '',     intervals: [0, 4, 7],     weight: 1.00 },
    { quality: 'm',    intervals: [0, 3, 7],     weight: 1.00 },
    { quality: '7',    intervals: [0, 4, 7, 10], weight: 0.96 },
    { quality: 'maj7', intervals: [0, 4, 7, 11], weight: 0.96 },
    { quality: 'm7',   intervals: [0, 3, 7, 10], weight: 0.96 },
    { quality: 'sus4', intervals: [0, 5, 7],     weight: 0.95 },
    { quality: 'sus2', intervals: [0, 2, 7],     weight: 0.95 },
    { quality: 'dim',  intervals: [0, 3, 6],     weight: 0.95 },
    { quality: 'aug',  intervals: [0, 4, 8],     weight: 0.95 }
  ];

  // Krumhansl-Schmuckler major & minor key profiles
  var KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  var KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

  var DEMO_PRESETS = {
    pop: {
      id: 'pop',
      name: 'Pop I–V–vi–IV (C Major)',
      bpm: 110,
      chords: [
        { symbol: 'C',  notes: [48, 60, 64, 67], durSec: 1.8 },
        { symbol: 'G',  notes: [43, 59, 62, 67], durSec: 1.8 },
        { symbol: 'Am', notes: [45, 60, 64, 69], durSec: 1.8 },
        { symbol: 'F',  notes: [41, 57, 60, 65], durSec: 1.8 }
      ]
    },
    jazz: {
      id: 'jazz',
      name: 'Jazz ii–V–I (C Major)',
      bpm: 100,
      chords: [
        { symbol: 'Dm7',   notes: [50, 62, 65, 69, 72], durSec: 2.0 },
        { symbol: 'G7',    notes: [43, 59, 62, 65, 67], durSec: 2.0 },
        { symbol: 'Cmaj7', notes: [48, 60, 64, 67, 71], durSec: 2.0 },
        { symbol: 'Am7',   notes: [45, 60, 64, 67, 69], durSec: 2.0 }
      ]
    },
    blues: {
      id: 'blues',
      name: '12-Bar Blues (A Major)',
      bpm: 112,
      chords: [
        { symbol: 'A7', notes: [45, 57, 61, 64, 67], durSec: 1.2 },
        { symbol: 'A7', notes: [45, 57, 61, 64, 67], durSec: 1.2 },
        { symbol: 'D7', notes: [50, 62, 66, 69, 72], durSec: 1.2 },
        { symbol: 'A7', notes: [45, 57, 61, 64, 67], durSec: 1.2 },
        { symbol: 'E7', notes: [40, 56, 59, 62, 64], durSec: 1.2 },
        { symbol: 'D7', notes: [50, 62, 66, 69, 72], durSec: 1.2 },
        { symbol: 'A7', notes: [45, 57, 61, 64, 67], durSec: 1.2 },
        { symbol: 'E7', notes: [40, 56, 59, 62, 64], durSec: 1.2 }
      ]
    }
  };

  function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function classifyInputFile(fileName, bytes, fileSize) {
    var name = String(fileName || '').trim();
    if (fileSize && fileSize > MAX_FILE_BYTES) {
      return { ok: false, kind: 'unsupported', error: 'File exceeds the 50 MB local browser limit.' };
    }
    if (bytes && bytes.length >= 4) {
      var head = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      if (head === 'MThd') return { ok: true, kind: 'midi' };
      if (head === 'PK\x03\x04') return { ok: false, kind: 'unsupported', error: 'ZIP archives are not supported. Unzip and drop an audio or .mid file.' };
      if (head === '%PDF') return { ok: false, kind: 'unsupported', error: 'PDF files are not supported. Drop an audio (MP3/WAV/OGG/M4A) or .mid file.' };
    }
    if (MIDI_EXT.test(name)) return { ok: true, kind: 'midi' };
    if (SUPPORTED_AUDIO_EXT.test(name)) return { ok: true, kind: 'audio' };
    return {
      ok: false,
      kind: 'unsupported',
      error: 'Unsupported file type' + (name ? ' ("' + name + '")' : '') + '. Drop an MP3, WAV, OGG, M4A, FLAC, or .mid file.'
    };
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

  // In-place radix-2 Cooley-Tukey FFT
  function fftRadix2(re, im) {
    var n = re.length;
    for (var i = 1, j = 0; i < n; i++) {
      var bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        var tr = re[i]; re[i] = re[j]; re[j] = tr;
        var ti = im[i]; im[i] = im[j]; im[j] = ti;
      }
    }
    for (var len = 2; len <= n; len <<= 1) {
      var ang = -2 * Math.PI / len;
      var wLenRe = Math.cos(ang);
      var wLenIm = Math.sin(ang);
      for (var k = 0; k < n; k += len) {
        var wRe = 1;
        var wIm = 0;
        var half = len >> 1;
        for (var m = 0; m < half; m++) {
          var uRe = re[k + m];
          var uIm = im[k + m];
          var vRe = re[k + m + half] * wRe - im[k + m + half] * wIm;
          var vIm = re[k + m + half] * wIm + im[k + m + half] * wRe;
          re[k + m] = uRe + vRe;
          im[k + m] = uIm + vIm;
          re[k + m + half] = uRe - vRe;
          im[k + m + half] = uIm - vIm;
          var nextWRe = wRe * wLenRe - wIm * wLenIm;
          wIm = wRe * wLenIm + wIm * wLenRe;
          wRe = nextWRe;
        }
      }
    }
  }

  function computeFrameChroma(frame, sampleRate) {
    var n = frame.length;
    var re = new Float64Array(n);
    var im = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      var win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
      re[i] = frame[i] * win;
    }
    fftRadix2(re, im);

    var chroma = new Float64Array(12);
    var binHz = sampleRate / n;
    var minBin = Math.max(1, Math.floor(65 / binHz));
    var maxBin = Math.min(Math.floor(n / 2) - 1, Math.ceil(2200 / binHz));
    for (var b = minBin; b <= maxBin; b++) {
      var mag = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
      if (mag <= 1e-6) continue;
      var freq = b * binHz;
      var midiFloat = 69 + 12 * (Math.log(freq / 440) / Math.LN2);
      var pc = ((Math.round(midiFloat) % 12) + 12) % 12;
      // Weight mid-low harmonic register slightly higher than high overtones
      var regWeight = freq <= 650 ? 1.15 : (freq <= 1300 ? 0.9 : 0.65);
      chroma[pc] += mag * mag * regWeight;
    }
    // Compress dynamic range slightly so root/3rd/5th/7th balance cleanly
    var norm = 0;
    for (var p = 0; p < 12; p++) {
      chroma[p] = Math.sqrt(chroma[p]);
      norm += chroma[p] * chroma[p];
    }
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (var p2 = 0; p2 < 12; p2++) chroma[p2] /= norm;
    }
    return chroma;
  }

  function matchChromaToChord(chroma) {
    var energy = 0;
    for (var i = 0; i < 12; i++) energy += chroma[i] * chroma[i];
    if (energy < 1e-6) {
      return { symbol: 'N.C.', root: null, quality: '', tones: [], confidence: 0, isRest: true };
    }
    var vecNorm = Math.sqrt(energy);
    var best = { symbol: 'N.C.', root: 0, quality: '', tones: [], score: -1, rawSim: 0 };

    for (var root = 0; root < 12; root++) {
      for (var t = 0; t < CHORD_TEMPLATES.length; t++) {
        var tpl = CHORD_TEMPLATES[t];
        var dot = 0;
        for (var k = 0; k < tpl.intervals.length; k++) {
          var pc = (root + tpl.intervals[k]) % 12;
          // Give root a subtle boost to resolve relative major/minor ambiguity (e.g., C vs Am7)
          var toneWeight = k === 0 ? 1.15 : 1.0;
          dot += chroma[pc] * toneWeight;
        }
        var tplNorm = Math.sqrt(1.15 * 1.15 + (tpl.intervals.length - 1));
        var sim = dot / (vecNorm * tplNorm);
        var score = sim * tpl.weight;
        if (score > best.score) {
          best = {
            symbol: NOTE_NAMES[root] + tpl.quality,
            root: root,
            quality: tpl.quality,
            tones: tpl.intervals.map(function (iv) { return NOTE_NAMES[(root + iv) % 12]; }),
            score: score,
            rawSim: sim
          };
        }
      }
    }

    var conf = Math.max(0, Math.min(1, best.rawSim));
    return {
      symbol: best.symbol,
      root: best.root,
      quality: best.quality,
      tones: best.tones,
      confidence: +conf.toFixed(2),
      isRest: false
    };
  }

  function pearsonCorr(a, b) {
    var ma = 0, mb = 0;
    for (var i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; }
    ma /= 12; mb /= 12;
    var num = 0, da = 0, db = 0;
    for (var j = 0; j < 12; j++) {
      var xa = a[j] - ma;
      var xb = b[j] - mb;
      num += xa * xb;
      da += xa * xa;
      db += xb * xb;
    }
    var den = Math.sqrt(da * db);
    return den > 0 ? num / den : 0;
  }

  function estimateKeyFromChroma(chroma, firstRootPc, lastRootPc) {
    var bestKey = 'C Major';
    var bestCorr = -Infinity;
    for (var root = 0; root < 12; root++) {
      var rot = new Float64Array(12);
      for (var i = 0; i < 12; i++) rot[i] = chroma[(root + i) % 12];
      var bonus = (root === firstRootPc ? 0.08 : 0) + (root === lastRootPc ? 0.06 : 0);
      var majScore = pearsonCorr(rot, KS_MAJOR) + bonus;
      var minScore = pearsonCorr(rot, KS_MINOR) + bonus;
      if (majScore > bestCorr) { bestCorr = majScore; bestKey = NOTE_NAMES[root] + ' Major'; }
      if (minScore > bestCorr) { bestCorr = minScore; bestKey = NOTE_NAMES[root] + ' Minor'; }
    }
    return bestKey;
  }

  function detectChordsFromPcm(samples, sampleRate, options) {
    options = options || {};
    var sr = Number(sampleRate) || 44100;
    var maxAnalyzeSec = options.maxAnalyzeSec || 90;
    var minSegSec = options.minSegmentSec || 0.35;

    if (!samples || samples.length < 4096 || sr <= 0) {
      return { status: 'error', source: 'audio_chroma', segments: [], message: 'Audio clip is too short to analyze chords.' };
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
    var rms = Math.sqrt(sumSq / analyzeLen);
    if (peak < 0.005 || rms < 0.0015) {
      return { status: 'silence', source: 'audio_chroma', segments: [], durationSec: +totalDur.toFixed(2), message: 'Audio appears silent or too quiet to detect chords.' };
    }

    var frameSize = 4096;
    var hop = Math.max(1024, Math.round(sr * 0.12)); // ~120 ms resolution
    var hopSec = hop / sr;
    var frameCount = Math.floor((analyzeLen - frameSize) / hop) + 1;
    var rawChromas = [];
    var globalChroma = new Float64Array(12);

    for (var f = 0; f < frameCount; f++) {
      var off = f * hop;
      var slice = samples.subarray(off, off + frameSize);
      var fSq = 0;
      for (var k = 0; k < frameSize; k++) fSq += slice[k] * slice[k];
      var fRms = Math.sqrt(fSq / frameSize);
      if (fRms < 0.008) {
        rawChromas.push(new Float64Array(12));
      } else {
        var ch = computeFrameChroma(slice, sr);
        rawChromas.push(ch);
        for (var p = 0; p < 12; p++) globalChroma[p] += ch[p];
      }
    }

    // 3-frame chroma smoothing before template matching
    var frameMatches = [];
    for (var f2 = 0; f2 < frameCount; f2++) {
      var avg = new Float64Array(12);
      var count = 0;
      for (var d = -1; d <= 1; d++) {
        var idx = f2 + d;
        if (idx >= 0 && idx < frameCount) {
          for (var p2 = 0; p2 < 12; p2++) avg[p2] += rawChromas[idx][p2];
          count += 1;
        }
      }
      for (var p3 = 0; p3 < 12; p3++) avg[p3] /= count;
      var m = matchChromaToChord(avg);
      frameMatches.push({ time: f2 * hopSec, match: m });
    }

    // Merge consecutive identical chords
    var segments = [];
    var cur = null;
    for (var j = 0; j < frameMatches.length; j++) {
      var fm = frameMatches[j];
      if (cur && cur.symbol === fm.match.symbol) {
        cur.end = fm.time + hopSec;
        cur.confSum += fm.match.confidence;
        cur.count += 1;
      } else {
        if (cur) segments.push(cur);
        cur = {
          symbol: fm.match.symbol,
          tones: fm.match.tones,
          isRest: fm.match.isRest,
          start: fm.time,
          end: fm.time + hopSec,
          confSum: fm.match.confidence,
          count: 1
        };
      }
    }
    if (cur) segments.push(cur);

    // Filter out micro-glitches and rests
    var clean = segments.filter(function (seg) {
      return !seg.isRest && (seg.end - seg.start) >= minSegSec;
    }).map(function (seg) {
      return {
        symbol: seg.symbol,
        tones: seg.tones,
        start: +seg.start.toFixed(2),
        end: +Math.min(seg.end, Math.min(totalDur, maxAnalyzeSec)).toFixed(2),
        dur: +(Math.min(seg.end, Math.min(totalDur, maxAnalyzeSec)) - seg.start).toFixed(2),
        confidence: +(seg.confSum / seg.count).toFixed(2)
      };
    });

    // Re-merge adjacent identical chords that became neighbors after glitch filtering
    var merged = [];
    for (var s = 0; s < clean.length; s++) {
      var prev = merged[merged.length - 1];
      if (prev && prev.symbol === clean[s].symbol && (clean[s].start - prev.end) <= 0.35) {
        prev.end = clean[s].end;
        prev.dur = +(prev.end - prev.start).toFixed(2);
        prev.confidence = +((prev.confidence + clean[s].confidence) / 2).toFixed(2);
      } else {
        merged.push(clean[s]);
      }
    }

    if (!merged.length) {
      return { status: 'low_confidence', source: 'audio_chroma', segments: [], durationSec: +totalDur.toFixed(2), message: 'No stable chords detected. Try a cleaner harmonic recording.' };
    }

    var avgConf = +(merged.reduce(function (acc, x) { return acc + x.confidence; }, 0) / merged.length).toFixed(2);
    var confidenceLevel = avgConf >= 0.78 ? 'high' : (avgConf >= 0.62 ? 'medium' : 'low');
    var firstRoot = merged.length && merged[0].tones.length ? NOTE_NAMES.indexOf(merged[0].tones[0]) : -1;
    var lastRoot = merged.length && merged[merged.length - 1].tones.length ? NOTE_NAMES.indexOf(merged[merged.length - 1].tones[0]) : -1;
    var key = estimateKeyFromChroma(globalChroma, firstRoot, lastRoot);

    return {
      status: 'ok',
      source: 'audio_chroma',
      key: key,
      durationSec: +Math.min(totalDur, maxAnalyzeSec).toFixed(2),
      totalDurationSec: +totalDur.toFixed(2),
      truncated: truncated,
      avgConfidence: avgConf,
      confidenceLevel: confidenceLevel,
      segments: merged,
      message: 'Detected ' + merged.length + ' chord segments in ' + key + ' (' + Math.round(avgConf * 100) + '% ' + confidenceLevel + ' chroma match).' +
        (truncated ? ' Analyzed first ' + maxAnalyzeSec + 's.' : '')
    };
  }

  function readVlq(bytes, st) {
    var val = 0, b = 0, c = 0;
    do {
      if (st.offset >= st.end || c >= 4) throw new Error('Invalid MIDI VLQ');
      b = bytes[st.offset++];
      val = (val << 7) | (b & 0x7f);
      c++;
    } while (b & 0x80);
    return val;
  }

  function detectChordsFromMidi(arrayBuffer) {
    var bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    if (bytes.length < 14 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'MThd') {
      return { status: 'error', source: 'midi_exact_notes', segments: [], message: 'Invalid Standard MIDI File (missing MThd header).' };
    }
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var hLen = view.getUint32(4);
    var nTracks = view.getUint16(10);
    var division = view.getUint16(12);
    var tpq = (division & 0x8000) ? 480 : division;
    var offset = 8 + Math.max(6, hLen);
    var tempoUs = 500000;
    var beatsPerBar = 4;
    var notes = [];

    for (var t = 0; t < nTracks && offset + 8 <= bytes.length; t++) {
      var chunk = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
      var len = view.getUint32(offset + 4);
      var end = Math.min(offset + 8 + len, bytes.length);
      if (chunk !== 'MTrk') { offset = end; continue; }
      var st = { offset: offset + 8, end: end };
      var tick = 0, running = 0, open = {};
      while (st.offset < st.end) {
        tick += readVlq(bytes, st);
        if (st.offset >= st.end) break;
        var status = bytes[st.offset++];
        if (status < 0x80) { st.offset--; status = running; }
        else if (status < 0xf0) running = status;
        var type = status & 0xf0;
        var ch = status & 0x0f;
        if (status === 0xff) {
          var mType = bytes[st.offset++];
          var mLen = readVlq(bytes, st);
          if (mType === 0x51 && mLen === 3 && st.offset + 3 <= st.end) {
            var us = (bytes[st.offset] << 16) | (bytes[st.offset + 1] << 8) | bytes[st.offset + 2];
            if (us >= 30000 && us <= 3000000) tempoUs = us;
          } else if (mType === 0x58 && mLen >= 2 && st.offset + 2 <= st.end) {
            beatsPerBar = bytes[st.offset] * (4 / Math.pow(2, bytes[st.offset + 1]));
          }
          st.offset += mLen;
          if (mType === 0x2f) break;
        } else if (status === 0xf0 || status === 0xf7) {
          st.offset += readVlq(bytes, st);
        } else if (type === 0x90) {
          var pitch = bytes[st.offset++], vel = bytes[st.offset++];
          if (ch === 9) continue; // skip GM percussion channel 10
          var key = ch + ':' + pitch;
          if (vel > 0) {
            open[key] = tick;
          } else if (open[key] !== undefined) {
            notes.push({ pitch: pitch, startTick: open[key], endTick: Math.max(open[key] + 1, tick) });
            delete open[key];
          }
        } else if (type === 0x80) {
          var offP = bytes[st.offset++]; st.offset++;
          if (ch === 9) continue;
          var key2 = ch + ':' + offP;
          if (open[key2] !== undefined) {
            notes.push({ pitch: offP, startTick: open[key2], endTick: Math.max(open[key2] + 1, tick) });
            delete open[key2];
          }
        } else {
          st.offset += (type === 0xc0 || type === 0xd0) ? 1 : 2;
        }
      }
      offset = end;
    }

    if (!notes.length) {
      return { status: 'error', source: 'midi_exact_notes', segments: [], message: 'No pitched (non-percussion) MIDI notes found in this file.' };
    }

    var bpm = Math.round(60000000 / tempoUs);
    var secPerTick = (tempoUs / 1000000) / tpq;
    var barTicks = Math.max(tpq, Math.round(beatsPerBar * tpq));
    var maxTick = notes.reduce(function (m, n) { return Math.max(m, n.endTick); }, barTicks);
    var totalBars = Math.ceil(maxTick / barTicks);
    var globalChroma = new Float64Array(12);
    var segments = [];

    for (var b = 0; b < totalBars; b++) {
      var bStart = b * barTicks;
      var bEnd = bStart + barTicks;
      var barChroma = new Float64Array(12);
      for (var i = 0; i < notes.length; i++) {
        var n = notes[i];
        var ov = Math.min(bEnd, n.endTick) - Math.max(bStart, n.startTick);
        if (ov > 0) {
          var pc = n.pitch % 12;
          // Slightly weight lower bass notes to help identify root
          var w = n.pitch < 55 ? 1.25 : 1.0;
          barChroma[pc] += ov * w;
          globalChroma[pc] += ov;
        }
      }
      var match = matchChromaToChord(barChroma);
      if (!match.isRest) {
        segments.push({
          bar: b + 1,
          symbol: match.symbol,
          tones: match.tones,
          start: +(bStart * secPerTick).toFixed(2),
          end: +(bEnd * secPerTick).toFixed(2),
          dur: +((bEnd - bStart) * secPerTick).toFixed(2),
          confidence: match.confidence
        });
      }
    }

    var avgConf = segments.length ? +(segments.reduce(function (a, x) { return a + x.confidence; }, 0) / segments.length).toFixed(2) : 0;
    var firstRootM = segments.length && segments[0].tones.length ? NOTE_NAMES.indexOf(segments[0].tones[0]) : -1;
    var lastRootM = segments.length && segments[segments.length - 1].tones.length ? NOTE_NAMES.indexOf(segments[segments.length - 1].tones[0]) : -1;
    var keyEst = estimateKeyFromChroma(globalChroma, firstRootM, lastRootM);

    return {
      status: 'ok',
      source: 'midi_exact_notes',
      key: keyEst,
      bpm: bpm,
      durationSec: +(maxTick * secPerTick).toFixed(2),
      avgConfidence: avgConf,
      confidenceLevel: avgConf >= 0.78 ? 'high' : (avgConf >= 0.62 ? 'medium' : 'low'),
      segments: segments,
      message: 'Analyzed ' + segments.length + ' bars from exact MIDI notes in ' + keyEst + ' (' + bpm + ' BPM).'
    };
  }

  function synthesizeDemoAudio(presetId, sampleRate) {
    var sr = sampleRate || 22050;
    var preset = DEMO_PRESETS[presetId] || DEMO_PRESETS.pop;
    var totalSec = preset.chords.reduce(function (s, c) { return s + c.durSec; }, 0);
    var pcm = new Float32Array(Math.floor(sr * totalSec));
    var cursor = 0;

    for (var i = 0; i < preset.chords.length; i++) {
      var ch = preset.chords[i];
      var len = Math.floor(ch.durSec * sr);
      for (var k = 0; k < len && (cursor + k) < pcm.length; k++) {
        var t = k / sr;
        var attack = Math.min(1, t / 0.02);
        var release = Math.min(1, (ch.durSec - t) / 0.04);
        var env = Math.max(0, Math.min(attack, release)) * (0.65 + 0.35 * Math.exp(-t * 1.2));
        var sample = 0;
        for (var n = 0; n < ch.notes.length; n++) {
          var f = midiToFreq(ch.notes[n]);
          sample += (Math.sin(2 * Math.PI * f * t) + 0.2 * Math.sin(2 * Math.PI * f * 2 * t)) / ch.notes.length;
        }
        pcm[cursor + k] = sample * env * 0.75;
      }
      cursor += len;
    }

    return {
      id: preset.id,
      name: preset.name,
      bpm: preset.bpm,
      sampleRate: sr,
      samples: pcm,
      expectedSymbols: preset.chords.map(function (c) { return c.symbol; })
    };
  }

  function formatPlainText(res) {
    var segs = (res && res.segments) || [];
    var lines = ['Detected Chords (Key: ' + (res.key || 'Unknown') + ')'];
    for (var i = 0; i < segs.length; i += 4) {
      lines.push('| ' + segs.slice(i, i + 4).map(function (s) { return s.symbol; }).join(' | ') + ' |');
    }
    return lines.join('\n');
  }

  function formatChordPro(res) {
    var segs = (res && res.segments) || [];
    var keyShort = String(res.key || 'C').replace(' Major', '').replace(' Minor', 'm');
    var lines = ['{title: Detected Chord Progression}', '{key: ' + keyShort + '}'];
    for (var i = 0; i < segs.length; i += 4) {
      lines.push(segs.slice(i, i + 4).map(function (s) { return '[' + s.symbol + ']'; }).join('  |  '));
    }
    return lines.join('\n');
  }

  function writeVarLen(val) {
    var v = Math.max(0, Math.round(val));
    var out = [v & 0x7f];
    v >>= 7;
    while (v > 0) { out.unshift((v & 0x7f) | 0x80); v >>= 7; }
    return out;
  }

  function exportDetectedMidi(res, bpmOpt) {
    var tpq = 480;
    var bpm = Math.max(40, Math.min(240, Math.round(Number(bpmOpt || res.bpm) || 110)));
    var usPerBeat = Math.round(60000000 / bpm);
    var secPerBeat = 60 / bpm;
    var events = [
      { tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff] },
      { tick: 0, order: 1, bytes: [0xc0, 0x00] }
    ];

    (res.segments || []).forEach(function (seg) {
      if (!seg.tones || !seg.tones.length) return;
      var onTick = Math.max(0, Math.round((seg.start / secPerBeat) * tpq));
      var offTick = Math.max(onTick + 60, Math.round((seg.end / secPerBeat) * tpq) - 10);
      seg.tones.forEach(function (toneName, idx) {
        var pc = NOTE_NAMES.indexOf(toneName);
        if (pc < 0) return;
        var midi = (idx === 0 ? 48 : 60) + pc;
        events.push({ tick: onTick, order: 3, bytes: [0x90, midi, idx === 0 ? 92 : 78] });
        events.push({ tick: offTick, order: 2, bytes: [0x80, midi, 0] });
      });
    });

    events.sort(function (a, b) { return a.tick - b.tick || a.order - b.order; });
    var body = [];
    var prev = 0;
    events.forEach(function (ev) {
      var vlq = writeVarLen(ev.tick - prev);
      prev = ev.tick;
      for (var k = 0; k < vlq.length; k++) body.push(vlq[k]);
      for (var b = 0; b < ev.bytes.length; b++) body.push(ev.bytes[b]);
    });
    body.push(0x00, 0xff, 0x2f, 0x00);

    var header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (tpq >> 8) & 0xff, tpq & 0xff];
    var trkHead = [0x4d, 0x54, 0x72, 0x6b, (body.length >> 24) & 0xff, (body.length >> 16) & 0xff, (body.length >> 8) & 0xff, body.length & 0xff];
    var bytes = new Uint8Array(header.length + trkHead.length + body.length);
    bytes.set(header, 0);
    bytes.set(trkHead, header.length);
    bytes.set(body, header.length + trkHead.length);
    return bytes;
  }

  return {
    NOTE_NAMES: NOTE_NAMES,
    CHORD_TEMPLATES: CHORD_TEMPLATES,
    DEMO_PRESETS: DEMO_PRESETS,
    classifyInputFile: classifyInputFile,
    mixToMono: mixToMono,
    computeFrameChroma: computeFrameChroma,
    matchChromaToChord: matchChromaToChord,
    estimateKeyFromChroma: estimateKeyFromChroma,
    detectChordsFromPcm: detectChordsFromPcm,
    detectChordsFromMidi: detectChordsFromMidi,
    synthesizeDemoAudio: synthesizeDemoAudio,
    formatPlainText: formatPlainText,
    formatChordPro: formatChordPro,
    exportDetectedMidi: exportDetectedMidi
  };
});
