(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BpmEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MIN_BPM = 45;
  var MAX_BPM = 210;
  var MIN_DURATION_SEC = 2.0;
  var SILENCE_PEAK = 0.005;
  var SILENCE_RMS = 0.0015;
  var SUPPORTED_AUDIO_EXT = /\.(wav|mp3|ogg|oga|m4a|aac|flac|webm|opus|aif|aiff)$/i;
  var MIDI_EXT = /\.(mid|midi)$/i;

  function classifyFile(fileName, bytes) {
    var name = String(fileName || '').trim();
    if (bytes && bytes.length >= 4) {
      var head = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      if (head === 'MThd') return { kind: 'midi', ok: true };
      if (head === 'PK\x03\x04') {
        return { kind: 'unsupported', ok: false, error: 'ZIP archives are not supported. Unzip the file and drop an audio or .mid file directly.' };
      }
      if (head === '%PDF') {
        return { kind: 'unsupported', ok: false, error: 'PDF files are not audio or MIDI files.' };
      }
      if (head === 'RIFF' && bytes.length >= 12) {
        var riffType = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
        if (riffType === 'RMID') {
          return { kind: 'unsupported', ok: false, error: 'RIFF-wrapped .rmi MIDI files are not supported. Export as a Standard MIDI File (.mid) or WAV/MP3 audio.' };
        }
        if (riffType === 'WAVE') return { kind: 'audio', ok: true };
      }
    }
    if (MIDI_EXT.test(name)) return { kind: 'midi', ok: true };
    if (SUPPORTED_AUDIO_EXT.test(name)) return { kind: 'audio', ok: true };
    return {
      kind: 'unsupported',
      ok: false,
      error: 'Unsupported file type' + (name ? ' ("' + name + '")' : '') + '. Drop a local audio file (WAV, MP3, OGG, M4A, FLAC) or a Standard MIDI File (.mid).'
    };
  }

  function mixToMono(audioBuffer) {
    var channels = audioBuffer.numberOfChannels || 1;
    var length = audioBuffer.length;
    if (channels === 1) return audioBuffer.getChannelData(0);
    var out = new Float32Array(length);
    for (var c = 0; c < channels; c++) {
      var data = audioBuffer.getChannelData(c);
      for (var i = 0; i < length; i++) out[i] += data[i] / channels;
    }
    return out;
  }

  function estimateBpmFromPcm(samples, sampleRate, options) {
    options = options || {};
    var sr = Number(sampleRate) || 44100;
    if (!samples || !samples.length || sr <= 0) {
      return {
        status: 'error',
        source: 'audio_estimation',
        bpm: null,
        roundedBpm: null,
        halfTimeBpm: null,
        doubleTimeBpm: null,
        confidence: 0,
        confidenceLevel: 'none',
        octaveAmbiguous: false,
        durationSec: 0,
        envelope: [],
        beatTimes: [],
        message: 'No audio samples available to analyze.'
      };
    }

    var durationSec = samples.length / sr;
    var peak = 0;
    var sumSq = 0;
    for (var i = 0; i < samples.length; i++) {
      var v = samples[i];
      var a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      sumSq += v * v;
    }
    var rms = Math.sqrt(sumSq / samples.length);

    if (peak < SILENCE_PEAK || rms < SILENCE_RMS) {
      return {
        status: 'silence',
        source: 'audio_estimation',
        bpm: null,
        roundedBpm: null,
        halfTimeBpm: null,
        doubleTimeBpm: null,
        confidence: 0,
        confidenceLevel: 'none',
        octaveAmbiguous: false,
        durationSec: +durationSec.toFixed(2),
        peak: +peak.toFixed(5),
        rms: +rms.toFixed(5),
        envelope: [],
        beatTimes: [],
        message: 'Audio appears silent or too quiet to detect a beat (peak ' + peak.toFixed(4) + ', RMS ' + rms.toFixed(4) + ').'
      };
    }

    if (durationSec < MIN_DURATION_SEC) {
      return {
        status: 'too_short',
        source: 'audio_estimation',
        bpm: null,
        roundedBpm: null,
        halfTimeBpm: null,
        doubleTimeBpm: null,
        confidence: 0,
        confidenceLevel: 'none',
        octaveAmbiguous: false,
        durationSec: +durationSec.toFixed(2),
        envelope: [],
        beatTimes: [],
        message: 'Clip is too short (' + durationSec.toFixed(2) + 's). Provide at least 2 seconds of audio containing multiple beats.'
      };
    }

    // Analyze up to the first 90 seconds to keep main-thread work fast and responsive.
    var maxSamples = Math.min(samples.length, Math.floor(sr * (options.maxAnalyzeSec || 90)));
    var hop = Math.max(64, Math.round(sr * 0.01)); // ~10 ms frames -> ~100 Hz envelope
    var win = hop * 2;
    var frameCount = Math.floor((maxSamples - win) / hop);
    if (frameCount < 40) {
      return {
        status: 'too_short',
        source: 'audio_estimation',
        bpm: null,
        roundedBpm: null,
        halfTimeBpm: null,
        doubleTimeBpm: null,
        confidence: 0,
        confidenceLevel: 'none',
        octaveAmbiguous: false,
        durationSec: +durationSec.toFixed(2),
        envelope: [],
        beatTimes: [],
        message: 'Not enough audio frames to estimate tempo.'
      };
    }

    var envRate = sr / hop;
    var energy = new Float32Array(frameCount);
    var energyMin = Infinity;
    var energyMax = -Infinity;
    for (var f = 0; f < frameCount; f++) {
      var start = f * hop;
      var e = 0;
      for (var k = 0; k < win; k++) {
        var s = samples[start + k];
        e += s * s;
      }
      var le = Math.log1p(1000 * Math.sqrt(e / win));
      energy[f] = le;
      if (le < energyMin) energyMin = le;
      if (le > energyMax) energyMax = le;
    }

    // Half-wave rectified onset flux
    var rawFlux = new Float32Array(frameCount);
    for (var f2 = 1; f2 < frameCount; f2++) {
      var diff = energy[f2] - energy[f2 - 1];
      rawFlux[f2] = diff > 0 ? diff : 0;
    }

    // Subtract local moving average (~0.3s window) so steady sustained tones vanish.
    var halfWin = Math.max(3, Math.round(envRate * 0.15));
    var flux = new Float32Array(frameCount);
    var fluxSum = 0;
    var fluxSq = 0;
    var fluxPeak = 0;
    for (var f3 = 0; f3 < frameCount; f3++) {
      var lo = Math.max(0, f3 - halfWin);
      var hi = Math.min(frameCount - 1, f3 + halfWin);
      var avg = 0;
      for (var j = lo; j <= hi; j++) avg += rawFlux[j];
      avg /= (hi - lo + 1);
      var val = rawFlux[f3] - avg * 1.1;
      if (val < 0) val = 0;
      flux[f3] = val;
      fluxSum += val;
      fluxSq += val * val;
      if (val > fluxPeak) fluxPeak = val;
    }

    var energyRange = energyMax - energyMin;
    if (fluxPeak < 0.15 || energyRange < 0.25 || fluxSq < 1e-4) {
      return {
        status: 'low_confidence',
        source: 'audio_estimation',
        bpm: null,
        roundedBpm: null,
        halfTimeBpm: null,
        doubleTimeBpm: null,
        confidence: 0.05,
        confidenceLevel: 'low',
        octaveAmbiguous: false,
        durationSec: +durationSec.toFixed(2),
        envelope: downsampleEnvelope(flux, 180),
        beatTimes: [],
        message: 'Low confidence: audio has no clear rhythmic transients (sustained tone, drone, or ambient texture).'
      };
    }

    var lagMin = Math.max(1, Math.floor((envRate * 60) / MAX_BPM));
    var lagMax = Math.min(frameCount - 2, Math.ceil((envRate * 60) / MIN_BPM));
    var ac = new Float32Array(lagMax + 1);
    var acValues = [];

    for (var lag = lagMin; lag <= lagMax; lag++) {
      var corr = 0;
      var normA = 0;
      var normB = 0;
      var limit = frameCount - lag;
      for (var t = 0; t < limit; t++) {
        var a1 = flux[t];
        var b1 = flux[t + lag];
        corr += a1 * b1;
        normA += a1 * a1;
        normB += b1 * b1;
      }
      var denom = Math.sqrt(normA * normB);
      var valAc = denom > 0 ? corr / denom : 0;
      ac[lag] = valAc;
      acValues.push(valAc);
    }

    acValues.sort(function (a, b) { return a - b; });
    var medianAc = acValues.length ? acValues[Math.floor(acValues.length * 0.5)] : 0;

    // Score each lag with autocorrelation + harmonic reinforcement + perceptual tempo prior (~118 BPM, Ellis-style log-Gaussian)
    var bestLag = lagMin;
    var bestScore = -1;
    var bestRawAc = 0;
    for (var lag2 = lagMin; lag2 <= lagMax; lag2++) {
      var candBpm = (envRate * 60) / lag2;
      var prior = Math.exp(-0.5 * Math.pow(Math.log2(candBpm / 118) / 0.65, 2));
      var harm2 = (lag2 * 2 <= lagMax) ? ac[lag2 * 2] * 0.25 : 0;
      var score = (ac[lag2] + harm2) * (0.35 + 0.65 * prior);
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag2;
        bestRawAc = ac[lag2];
      }
    }

    // Parabolic interpolation around bestLag for sub-frame BPM precision
    var refinedLag = bestLag;
    if (bestLag > lagMin && bestLag < lagMax) {
      var y0 = ac[bestLag - 1];
      var y1 = ac[bestLag];
      var y2 = ac[bestLag + 1];
      var denomP = (y0 - 2 * y1 + y2);
      if (Math.abs(denomP) > 1e-9) {
        var shift = 0.5 * (y0 - y2) / denomP;
        if (shift > -0.5 && shift < 0.5) refinedLag = bestLag + shift;
      }
    }

    var estimatedBpm = (envRate * 60) / refinedLag;
    var prominence = Math.max(0, bestRawAc - medianAc);
    var confidence = Math.max(0, Math.min(1, bestRawAc * 0.65 + prominence * 0.65));
    var confidenceLevel = confidence >= 0.55 ? 'high' : (confidence >= 0.3 ? 'medium' : 'low');

    var halfLag = Math.round(refinedLag * 2);
    var doubleLag = Math.round(refinedLag / 2);
    var halfAc = (halfLag >= lagMin && halfLag <= lagMax) ? ac[halfLag] : 0;
    var doubleAc = (doubleLag >= lagMin && doubleLag <= lagMax) ? ac[doubleLag] : 0;
    var octaveAmbiguous = bestRawAc > 0 && (halfAc >= bestRawAc * 0.65 || doubleAc >= bestRawAc * 0.65);

    // Estimate beat phase offset for visual markers
    var beatPeriodFrames = refinedLag;
    var bestPhase = 0;
    var bestPhaseEnergy = -1;
    var phaseSteps = Math.max(1, Math.min(Math.round(beatPeriodFrames), 200));
    for (var p = 0; p < phaseSteps; p++) {
      var phaseSum = 0;
      for (var pos = p; pos < frameCount; pos += beatPeriodFrames) {
        phaseSum += flux[Math.round(pos)] || 0;
      }
      if (phaseSum > bestPhaseEnergy) {
        bestPhaseEnergy = phaseSum;
        bestPhase = p;
      }
    }
    var beatTimes = [];
    for (var bPos = bestPhase; bPos < frameCount; bPos += beatPeriodFrames) {
      beatTimes.push(+(bPos / envRate).toFixed(3));
    }

    var rounded = Math.round(estimatedBpm);
    var status = confidenceLevel === 'low' ? 'low_confidence' : 'ok';
    var msg = status === 'low_confidence'
      ? 'Low confidence (' + Math.round(confidence * 100) + '%): tempo may drift, use rubato, or lack crisp percussive beats. Check half-time/double-time candidates.'
      : 'Estimated ' + estimatedBpm.toFixed(1) + ' BPM (' + confidenceLevel + ' confidence, ' + Math.round(confidence * 100) + '%).' +
        (octaveAmbiguous ? ' Strong half-time or double-time periodicity detected — compare ×0.5 and ×2.' : '');

    return {
      status: status,
      source: 'audio_estimation',
      bpm: +estimatedBpm.toFixed(1),
      roundedBpm: rounded,
      halfTimeBpm: +(estimatedBpm / 2).toFixed(1),
      doubleTimeBpm: +(estimatedBpm * 2).toFixed(1),
      confidence: +confidence.toFixed(2),
      confidenceLevel: confidenceLevel,
      octaveAmbiguous: octaveAmbiguous,
      durationSec: +durationSec.toFixed(2),
      envelope: downsampleEnvelope(flux, 180),
      beatTimes: beatTimes,
      message: msg
    };
  }

  function downsampleEnvelope(arr, buckets) {
    if (!arr || !arr.length) return [];
    var out = [];
    var maxVal = 0;
    var step = arr.length / buckets;
    for (var i = 0; i < buckets; i++) {
      var lo = Math.floor(i * step);
      var hi = Math.max(lo + 1, Math.floor((i + 1) * step));
      var peak = 0;
      for (var j = lo; j < hi && j < arr.length; j++) {
        if (arr[j] > peak) peak = arr[j];
      }
      if (peak > maxVal) maxVal = peak;
      out.push(peak);
    }
    if (maxVal > 0) {
      for (var k = 0; k < out.length; k++) out[k] = +(out[k] / maxVal).toFixed(3);
    }
    return out;
  }

  function synthesizeBeatSample(bpm, durationSec, sampleRate) {
    var sr = sampleRate || 22050;
    var dur = durationSec || 8;
    var total = Math.floor(sr * dur);
    var pcm = new Float32Array(total);
    var beatSec = 60 / bpm;
    var numBeats = Math.floor(dur / beatSec);
    for (var b = 0; b < numBeats; b++) {
      var start = Math.floor(b * beatSec * sr);
      var accent = (b % 4 === 0);
      var clickLen = Math.min(Math.floor(sr * 0.085), total - start);
      var freq = accent ? 880 : 520;
      var amp = accent ? 0.85 : 0.55;
      for (var n = 0; n < clickLen; n++) {
        var t = n / sr;
        var env = Math.exp(-t * 48);
        var thump = Math.sin(2 * Math.PI * (accent ? 130 : 95) * t) * Math.exp(-t * 32) * 0.45;
        pcm[start + n] += (Math.sin(2 * Math.PI * freq * t) * env * amp + thump);
      }
    }
    return { samples: pcm, sampleRate: sr, durationSec: dur, expectedBpm: bpm };
  }

  function synthesizeSilence(durationSec, sampleRate) {
    var sr = sampleRate || 22050;
    var dur = durationSec || 4;
    return { samples: new Float32Array(Math.floor(sr * dur)), sampleRate: sr, durationSec: dur };
  }

  function synthesizeAmbientDrone(durationSec, sampleRate) {
    var sr = sampleRate || 22050;
    var dur = durationSec || 6;
    var total = Math.floor(sr * dur);
    var pcm = new Float32Array(total);
    for (var i = 0; i < total; i++) {
      var t = i / sr;
      pcm[i] = 0.25 * Math.sin(2 * Math.PI * 220 * t) + 0.15 * Math.sin(2 * Math.PI * 330 * t);
    }
    return { samples: pcm, sampleRate: sr, durationSec: dur };
  }

  function readVlq(bytes, state) {
    var val = 0;
    var byte = 0;
    var count = 0;
    do {
      if (state.offset >= state.end || count >= 4) throw new Error('Invalid MIDI variable-length quantity');
      byte = bytes[state.offset++];
      val = (val << 7) | (byte & 0x7f);
      count += 1;
    } while (byte & 0x80);
    return val;
  }

  function parseMidiTempo(arrayBuffer) {
    var bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    if (bytes.length < 14 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'MThd') {
      return {
        status: 'error',
        source: 'midi_meta',
        bpm: null,
        message: 'Not a valid Standard MIDI File (missing MThd header).'
      };
    }
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var headerLen = view.getUint32(4);
    var format = view.getUint16(8);
    var trackCount = view.getUint16(10);
    var division = view.getUint16(12);
    var smpte = (division & 0x8000) !== 0;
    var offset = 8 + Math.max(6, headerLen);
    var tempoEvents = [];

    for (var t = 0; t < trackCount && offset + 8 <= bytes.length; t++) {
      var chunk = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
      var len = view.getUint32(offset + 4);
      var end = Math.min(offset + 8 + len, bytes.length);
      if (chunk !== 'MTrk') { offset = end; continue; }
      var state = { offset: offset + 8, end: end };
      var tick = 0;
      var running = 0;
      while (state.offset < state.end) {
        tick += readVlq(bytes, state);
        if (state.offset >= state.end) break;
        var status = bytes[state.offset++];
        if (status < 0x80) { state.offset -= 1; status = running; }
        else if (status < 0xf0) { running = status; }
        if (status === 0xff) {
          var metaType = bytes[state.offset++];
          var metaLen = readVlq(bytes, state);
          if (metaType === 0x51 && metaLen === 3 && state.offset + 3 <= state.end) {
            var us = (bytes[state.offset] << 16) | (bytes[state.offset + 1] << 8) | bytes[state.offset + 2];
            if (us >= 30000 && us <= 3000000) {
              tempoEvents.push({ tick: tick, us: us, bpm: +(60000000 / us).toFixed(2) });
            }
          }
          state.offset += metaLen;
          if (metaType === 0x2f) break;
        } else if (status === 0xf0 || status === 0xf7) {
          state.offset += readVlq(bytes, state);
        } else {
          var type = status & 0xf0;
          state.offset += (type === 0xc0 || type === 0xd0) ? 1 : 2;
        }
      }
      offset = end;
    }

    if (smpte) {
      return {
        status: 'ok',
        source: 'midi_meta',
        bpm: null,
        roundedBpm: null,
        confidence: 1,
        confidenceLevel: 'exact',
        tempoEvents: [],
        format: format,
        trackCount: trackCount,
        message: 'MIDI file uses SMPTE timecode instead of a BPM tempo map.'
      };
    }

    tempoEvents.sort(function (a, b) { return a.tick - b.tick; });
    var hasMeta = tempoEvents.length > 0;
    var bpm = hasMeta ? tempoEvents[0].bpm : 120;
    return {
      status: 'ok',
      source: 'midi_meta',
      bpm: +bpm.toFixed(1),
      roundedBpm: Math.round(bpm),
      halfTimeBpm: +(bpm / 2).toFixed(1),
      doubleTimeBpm: +(bpm * 2).toFixed(1),
      confidence: 1,
      confidenceLevel: 'exact',
      octaveAmbiguous: false,
      tempoChanges: Math.max(0, tempoEvents.length - 1),
      hasExplicitTempoEvent: hasMeta,
      format: format,
      trackCount: trackCount,
      division: division,
      message: hasMeta
        ? 'Exact MIDI Set-Tempo meta event (0x51): ' + bpm.toFixed(1) + ' BPM' + (tempoEvents.length > 1 ? ' (' + (tempoEvents.length - 1) + ' later tempo change' + (tempoEvents.length > 2 ? 's' : '') + ')' : '') + '.'
        : 'No 0x51 Set-Tempo meta event stored — Standard MIDI default is 120.0 BPM.'
    };
  }

  return {
    MIN_BPM: MIN_BPM,
    MAX_BPM: MAX_BPM,
    classifyFile: classifyFile,
    mixToMono: mixToMono,
    estimateBpmFromPcm: estimateBpmFromPcm,
    synthesizeBeatSample: synthesizeBeatSample,
    synthesizeSilence: synthesizeSilence,
    synthesizeAmbientDrone: synthesizeAmbientDrone,
    parseMidiTempo: parseMidiTempo
  };
});
