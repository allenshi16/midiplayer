(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.VocalEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var MIN_FREQ = 65;   // ~C2 (MIDI 36)
  var MAX_FREQ = 1100; // ~C#6 (MIDI 85)
  var DEFAULT_RMS_THRESHOLD = 0.012;
  var DEFAULT_CLARITY_THRESHOLD = 0.72;

  var VOICE_TYPES = [
    { name: 'Bass', low: 40, high: 64, label: 'E2–E4 (MIDI 40–64)' },
    { name: 'Baritone', low: 45, high: 69, label: 'A2–A4 (MIDI 45–69)' },
    { name: 'Tenor', low: 48, high: 72, label: 'C3–C5 (MIDI 48–72)' },
    { name: 'Alto', low: 53, high: 77, label: 'F3–F5 (MIDI 53–77)' },
    { name: 'Mezzo-Soprano', low: 57, high: 81, label: 'A3–A5 (MIDI 57–81)' },
    { name: 'Soprano', low: 60, high: 84, label: 'C4–C6 (MIDI 60–84)' }
  ];

  // Verified against scripts/track-data.json and checked-in melody.mid files
  var PRACTICE_SONGS = [
    { slug: 'au-clair-de-la-lune', title: 'Au Clair de la Lune', lo: 55, hi: 64, bpm: 100 },
    { slug: 'frere-jacques', title: 'Frère Jacques', lo: 55, hi: 69, bpm: 110 },
    { slug: 'joy-to-the-world', title: 'Joy to the World', lo: 55, hi: 72, bpm: 110 },
    { slug: 'auld-lang-syne', title: 'Auld Lang Syne', lo: 57, hi: 71, bpm: 90 },
    { slug: 'jingle-bells', title: 'Jingle Bells', lo: 60, hi: 67, bpm: 120 },
    { slug: 'my-bonnie', title: 'My Bonnie Lies over the Ocean', lo: 60, hi: 72, bpm: 100 },
    { slug: 'we-wish-you-a-merry-christmas', title: 'We Wish You a Merry Christmas', lo: 62, hi: 74, bpm: 120 },
    { slug: 'fur-elise', title: 'Für Elise', lo: 60, hi: 76, bpm: 120 }
  ];

  function midiToNoteName(midi) {
    if (midi === null || midi === undefined || isNaN(midi)) return '—';
    var m = Math.round(midi);
    return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function freqToMidiFloat(freq) {
    return 69 + 12 * (Math.log(freq / 440) / Math.LN2);
  }

  /**
   * YIN pitch detector (CMNDF + parabolic interpolation).
   * Designed for monophonic vocal input; returns 'silent', 'noisy', or 'pitched'.
   */
  function detectPitch(samples, sampleRate, options) {
    options = options || {};
    var sr = Number(sampleRate) || 44100;
    var rmsThreshold = options.rmsThreshold !== undefined ? options.rmsThreshold : DEFAULT_RMS_THRESHOLD;
    var clarityThreshold = options.clarityThreshold !== undefined ? options.clarityThreshold : DEFAULT_CLARITY_THRESHOLD;
    var minFreq = options.minFreq || MIN_FREQ;
    var maxFreq = options.maxFreq || MAX_FREQ;

    if (!samples || samples.length < 512 || sr <= 0) {
      return { status: 'silent', freq: null, midi: null, note: null, cents: 0, clarity: 0, rms: 0, message: 'Audio buffer too short.' };
    }

    var n = samples.length;
    var sumSq = 0;
    var peak = 0;
    for (var i = 0; i < n; i++) {
      var v = samples[i];
      sumSq += v * v;
      var a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    var rms = Math.sqrt(sumSq / n);
    if (rms < rmsThreshold || peak < rmsThreshold * 1.5) {
      return {
        status: 'silent',
        freq: null,
        midi: null,
        note: null,
        cents: 0,
        clarity: 0,
        rms: +rms.toFixed(4),
        message: 'Too quiet or silent — sing a steady vowel ("ah") closer to the microphone.'
      };
    }

    var maxLag = Math.min(Math.floor(n / 2), Math.floor(sr / minFreq));
    var minLag = Math.max(2, Math.floor(sr / maxFreq));
    if (maxLag <= minLag + 2) {
      return { status: 'noisy', freq: null, midi: null, note: null, cents: 0, clarity: 0, rms: +rms.toFixed(4), message: 'Buffer too short for low vocal pitches.' };
    }

    // Difference function d(tau)
    var diff = new Float32Array(maxLag + 1);
    var halfLen = Math.floor(n / 2);
    for (var tau = 1; tau <= maxLag; tau++) {
      var sum = 0;
      for (var j = 0; j < halfLen; j++) {
        var delta = samples[j] - samples[j + tau];
        sum += delta * delta;
      }
      diff[tau] = sum;
    }

    // Cumulative mean normalized difference function (CMNDF)
    var cmndf = new Float32Array(maxLag + 1);
    cmndf[0] = 1;
    var runningSum = 0;
    for (var t = 1; t <= maxLag; t++) {
      runningSum += diff[t];
      cmndf[t] = runningSum > 0 ? (diff[t] * t) / runningSum : 1;
    }

    // YIN absolute threshold search (first local minimum below yinThreshold)
    var yinThreshold = 1 - clarityThreshold;
    var bestTau = -1;
    for (var lag = minLag; lag <= maxLag; lag++) {
      if (cmndf[lag] < yinThreshold) {
        while (lag + 1 <= maxLag && cmndf[lag + 1] < cmndf[lag]) lag++;
        bestTau = lag;
        break;
      }
    }

    if (bestTau === -1) {
      var minVal = Infinity;
      for (var lag2 = minLag; lag2 <= maxLag; lag2++) {
        if (cmndf[lag2] < minVal) {
          minVal = cmndf[lag2];
          bestTau = lag2;
        }
      }
    }

    var minCmndf = bestTau >= 0 ? cmndf[bestTau] : 1;
    var clarity = Math.max(0, Math.min(1, 1 - minCmndf));
    if (bestTau < minLag || clarity < clarityThreshold) {
      return {
        status: 'noisy',
        freq: null,
        midi: null,
        note: null,
        cents: 0,
        clarity: +clarity.toFixed(3),
        rms: +rms.toFixed(4),
        message: 'Background noise or unsteady tone detected — try a quieter spot and hold a clear vowel.'
      };
    }

    // Parabolic interpolation around bestTau
    var refinedTau = bestTau;
    if (bestTau > minLag && bestTau < maxLag) {
      var y0 = cmndf[bestTau - 1];
      var y1 = cmndf[bestTau];
      var y2 = cmndf[bestTau + 1];
      var denom = 2 * (y0 - 2 * y1 + y2);
      if (Math.abs(denom) > 1e-9) {
        var shift = (y0 - y2) / denom;
        if (shift > -0.5 && shift < 0.5) refinedTau = bestTau + shift;
      }
    }

    var freq = sr / refinedTau;
    if (freq < minFreq || freq > maxFreq) {
      return {
        status: 'noisy',
        freq: null,
        midi: null,
        note: null,
        cents: 0,
        clarity: +clarity.toFixed(3),
        rms: +rms.toFixed(4),
        message: 'Detected frequency outside vocal test range (C2–C#6).'
      };
    }

    var midiFloat = freqToMidiFloat(freq);
    var midi = Math.round(midiFloat);
    var cents = Math.round((midiFloat - midi) * 100);

    return {
      status: 'pitched',
      freq: +freq.toFixed(2),
      midi: midi,
      note: midiToNoteName(midi),
      cents: cents,
      clarity: +clarity.toFixed(3),
      rms: +rms.toFixed(4),
      message: 'Detected ' + midiToNoteName(midi) + ' (MIDI ' + midi + ', ' + freq.toFixed(1) + ' Hz).'
    };
  }

  /**
   * Stability gate for collecting lowest and highest sustained vocal notes.
   * Filters out transient spikes, coughs, and brief octave jumps.
   */
  function createStabilityTracker(options) {
    options = options || {};
    var minStableFrames = options.minStableFrames || 8;
    var toleranceSemitones = options.toleranceSemitones !== undefined ? options.toleranceSemitones : 1;

    var state = {
      windowMidis: [],
      lowestMidi: null,
      highestMidi: null,
      lastStableMidi: null,
      noiseStreak: 0,
      silentStreak: 0
    };

    function median(arr) {
      var copy = arr.slice().sort(function (a, b) { return a - b; });
      return copy[Math.floor(copy.length / 2)];
    }

    function push(detection, mode) {
      var captureMode = mode || 'both'; // 'low' | 'high' | 'both'
      if (!detection || detection.status === 'silent') {
        state.windowMidis = [];
        state.silentStreak += 1;
        state.noiseStreak = 0;
        return { locked: false, stableMidi: null, progress: 0, state: getState() };
      }
      if (detection.status !== 'pitched' || detection.midi === null) {
        state.windowMidis = [];
        state.noiseStreak += 1;
        state.silentStreak = 0;
        return { locked: false, stableMidi: null, progress: 0, noiseWarning: state.noiseStreak >= 6, state: getState() };
      }

      state.noiseStreak = 0;
      state.silentStreak = 0;

      if (state.windowMidis.length > 0) {
        var ref = median(state.windowMidis);
        if (Math.abs(detection.midi - ref) > toleranceSemitones) {
          state.windowMidis = [detection.midi];
        } else {
          state.windowMidis.push(detection.midi);
        }
      } else {
        state.windowMidis.push(detection.midi);
      }

      if (state.windowMidis.length > minStableFrames) {
        state.windowMidis.shift();
      }

      var progress = Math.min(1, state.windowMidis.length / minStableFrames);
      var locked = false;
      var stableMidi = null;

      if (state.windowMidis.length >= minStableFrames) {
        stableMidi = median(state.windowMidis);
        state.lastStableMidi = stableMidi;
        locked = true;
        if (captureMode === 'low' || captureMode === 'both') {
          if (state.lowestMidi === null || stableMidi < state.lowestMidi) state.lowestMidi = stableMidi;
        }
        if (captureMode === 'high' || captureMode === 'both') {
          if (state.highestMidi === null || stableMidi > state.highestMidi) state.highestMidi = stableMidi;
        }
      }

      return { locked: locked, stableMidi: stableMidi, progress: progress, noiseWarning: false, state: getState() };
    }

    function setManual(lowMidi, highMidi) {
      if (lowMidi !== null && lowMidi !== undefined) state.lowestMidi = Math.round(lowMidi);
      if (highMidi !== null && highMidi !== undefined) state.highestMidi = Math.round(highMidi);
      if (state.lowestMidi !== null && state.highestMidi !== null && state.lowestMidi > state.highestMidi) {
        var tmp = state.lowestMidi;
        state.lowestMidi = state.highestMidi;
        state.highestMidi = tmp;
      }
      return getState();
    }

    function reset() {
      state.windowMidis = [];
      state.lowestMidi = null;
      state.highestMidi = null;
      state.lastStableMidi = null;
      state.noiseStreak = 0;
      state.silentStreak = 0;
    }

    function getState() {
      return {
        lowestMidi: state.lowestMidi,
        highestMidi: state.highestMidi,
        lastStableMidi: state.lastStableMidi,
        stableCount: state.windowMidis.length,
        minStableFrames: minStableFrames,
        noiseStreak: state.noiseStreak,
        silentStreak: state.silentStreak
      };
    }

    return { push: push, setManual: setManual, reset: reset, getState: getState };
  }

  function summarizeRange(lowMidi, highMidi) {
    if (lowMidi === null || highMidi === null || lowMidi === undefined || highMidi === undefined) {
      return null;
    }
    var lo = Math.min(Math.round(lowMidi), Math.round(highMidi));
    var hi = Math.max(Math.round(lowMidi), Math.round(highMidi));
    var semitones = hi - lo;
    var octaves = +(semitones / 12).toFixed(2);
    var mid = (lo + hi) / 2;

    var scored = VOICE_TYPES.map(function (vt) {
      var overlapLo = Math.max(lo, vt.low);
      var overlapHi = Math.min(hi, vt.high);
      var overlap = Math.max(0, overlapHi - overlapLo);
      var vtMid = (vt.low + vt.high) / 2;
      var score = overlap - Math.abs(mid - vtMid) * 0.6;
      return { name: vt.name, label: vt.label, score: score };
    }).sort(function (a, b) { return b.score - a.score; });

    var recommended = PRACTICE_SONGS.map(function (song) {
      // Allow matching either as written or 1 octave lower (common for Bass/Baritone/Tenor reading treble melodies)
      var fitsDirect = song.lo >= lo && song.hi <= hi;
      var fitsOctaveDown = (song.lo - 12) >= lo && (song.hi - 12) <= hi;
      var distDirect = Math.max(0, lo - song.lo) + Math.max(0, song.hi - hi);
      var distDown = Math.max(0, lo - (song.lo - 12)) + Math.max(0, (song.hi - 12) - hi);
      var bestDist = Math.min(distDirect, distDown);
      var fitNote = fitsDirect
        ? 'Fits your range as written'
        : (fitsOctaveDown ? 'Fits comfortably 1 octave lower' : 'Close to your range (adjust tempo or octave)');
      return {
        slug: song.slug,
        title: song.title,
        lo: song.lo,
        hi: song.hi,
        rangeLabel: midiToNoteName(song.lo) + '–' + midiToNoteName(song.hi),
        bpm: song.bpm,
        fitScore: -bestDist,
        fitNote: fitNote
      };
    }).sort(function (a, b) { return b.fitScore - a.fitScore || a.lo - b.lo; }).slice(0, 4);

    return {
      lowMidi: lo,
      highMidi: hi,
      lowNote: midiToNoteName(lo),
      highNote: midiToNoteName(hi),
      lowFreq: +midiToFreq(lo).toFixed(1),
      highFreq: +midiToFreq(hi).toFixed(1),
      semitones: semitones,
      octaves: octaves,
      closestVoiceType: scored[0].name,
      closestVoiceLabel: scored[0].label,
      recommendedSongs: recommended
    };
  }

  function synthesizeTone(freq, durationSec, sampleRate, harmonicLevel) {
    var sr = sampleRate || 44100;
    var dur = durationSec || 0.1;
    var harm = harmonicLevel !== undefined ? harmonicLevel : 0.35;
    var len = Math.floor(sr * dur);
    var out = new Float32Array(len);
    for (var i = 0; i < len; i++) {
      var t = i / sr;
      out[i] = 0.5 * Math.sin(2 * Math.PI * freq * t) +
        (0.5 * harm) * Math.sin(2 * Math.PI * freq * 2 * t) +
        (0.25 * harm) * Math.sin(2 * Math.PI * freq * 3 * t);
    }
    return out;
  }

  function synthesizeNoise(durationSec, sampleRate, amplitude) {
    var sr = sampleRate || 44100;
    var dur = durationSec || 0.1;
    var amp = amplitude !== undefined ? amplitude : 0.2;
    var len = Math.floor(sr * dur);
    var out = new Float32Array(len);
    var seed = 123456789;
    for (var i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      out[i] = ((seed / 4294967296) * 2 - 1) * amp;
    }
    return out;
  }

  return {
    VOICE_TYPES: VOICE_TYPES,
    PRACTICE_SONGS: PRACTICE_SONGS,
    midiToNoteName: midiToNoteName,
    midiToFreq: midiToFreq,
    freqToMidiFloat: freqToMidiFloat,
    detectPitch: detectPitch,
    createStabilityTracker: createStabilityTracker,
    summarizeRange: summarizeRange,
    synthesizeTone: synthesizeTone,
    synthesizeNoise: synthesizeNoise
  };
});
