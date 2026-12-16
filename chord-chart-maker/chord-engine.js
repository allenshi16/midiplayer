(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChordEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var FLAT_NAMES  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  var NOTE_TO_PC = {
    'C': 0, 'B#': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3,
    'E': 4, 'Fb': 4, 'F': 5, 'E#': 5, 'F#': 6, 'Gb': 6, 'G': 7,
    'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11, 'Cb': 11
  };
  var FLAT_KEYS = { 'F': true, 'Bb': true, 'Eb': true, 'Ab': true, 'Db': true, 'Gb': true, 'Dm': true, 'Gm': true, 'Cm': true, 'Fm': true, 'Bbm': true, 'Ebm': true };

  var QUALITIES = {
    '':      [0, 4, 7],
    'maj':   [0, 4, 7],
    'm':     [0, 3, 7],
    'min':   [0, 3, 7],
    '-':     [0, 3, 7],
    'dim':   [0, 3, 6],
    'aug':   [0, 4, 8],
    '+':     [0, 4, 8],
    '5':     [0, 7],
    'sus2':  [0, 2, 7],
    'sus4':  [0, 5, 7],
    'sus':   [0, 5, 7],
    '6':     [0, 4, 7, 9],
    'm6':    [0, 3, 7, 9],
    '7':     [0, 4, 7, 10],
    'maj7':  [0, 4, 7, 11],
    'M7':    [0, 4, 7, 11],
    'm7':    [0, 3, 7, 10],
    'min7':  [0, 3, 7, 10],
    'mMaj7': [0, 3, 7, 11],
    'dim7':  [0, 3, 6, 9],
    'm7b5':  [0, 3, 6, 10],
    '7sus4': [0, 5, 7, 10],
    'add9':  [0, 4, 7, 14],
    'madd9': [0, 3, 7, 14],
    '9':     [0, 4, 7, 10, 14],
    'maj9':  [0, 4, 7, 11, 14],
    'm9':    [0, 3, 7, 10, 14]
  };

  var KEYS = [
    'C', 'G', 'D', 'A', 'E', 'B', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb',
    'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm'
  ];

  var TEMPLATES = {
    'pop-axis': {
      id: 'pop-axis',
      name: 'I–V–vi–IV Pop',
      title: 'Pop Four-Chord Progression',
      key: 'C',
      timeSig: '4/4',
      bpm: 110,
      sections: [
        { name: 'Verse', bars: ['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F'] },
        { name: 'Chorus', bars: ['C', 'G/B', 'Am7', 'Fmaj7', 'C', 'G', 'F', 'C'] }
      ]
    },
    'jazz-251': {
      id: 'jazz-251',
      name: 'ii–V–I Jazz',
      title: 'Jazz ii–V–I Turnaround',
      key: 'C',
      timeSig: '4/4',
      bpm: 108,
      sections: [
        { name: 'Section A', bars: ['Dm7', 'G7', 'Cmaj7', 'A7', 'Dm7', 'G7', 'Em7', 'A7'] },
        { name: 'Bridge', bars: ['Fmaj7', 'Fm6', 'Em7', 'A7', 'Dm7', 'G7', 'Cmaj7', 'Cmaj7'] }
      ]
    },
    'blues-12': {
      id: 'blues-12',
      name: '12-Bar Blues',
      title: '12-Bar Blues in A',
      key: 'A',
      timeSig: '4/4',
      bpm: 96,
      sections: [
        { name: 'Chorus (12 Bars)', bars: ['A7', 'A7', 'A7', 'A7', 'D7', 'D7', 'A7', 'A7', 'E7', 'D7', 'A7', 'E7'] }
      ]
    },
    'pachelbel': {
      id: 'pachelbel',
      name: 'Pachelbel Sequence',
      title: 'Canon Progression in D',
      key: 'D',
      timeSig: '4/4',
      bpm: 76,
      sections: [
        { name: 'Main Loop', bars: ['D', 'A', 'Bm', 'F#m', 'G', 'D', 'G', 'A'] }
      ]
    },
    'waltz-34': {
      id: 'waltz-34',
      name: '3/4 Folk Waltz',
      title: 'Traditional 3/4 Waltz',
      key: 'G',
      timeSig: '3/4',
      bpm: 104,
      sections: [
        { name: 'Verse', bars: ['G', 'C', 'D7', 'G', 'G', 'C', 'D7', 'G'] },
        { name: 'Bridge', bars: ['Em', 'Am7', 'D7', 'G'] }
      ]
    }
  };

  function normalizeAccidental(str) {
    return String(str || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  }

  function pcToName(pc, preferFlat) {
    var idx = ((pc % 12) + 12) % 12;
    return preferFlat ? FLAT_NAMES[idx] : SHARP_NAMES[idx];
  }

  function parseChord(rawSymbol) {
    var s = normalizeAccidental(rawSymbol);
    if (!s || s === '-' || /^n\.?c\.?$/i.test(s)) {
      return { valid: true, isRest: true, symbol: s || 'N.C.', midiNotes: [] };
    }
    var slashParts = s.split('/');
    if (slashParts.length > 2) {
      return { valid: false, symbol: rawSymbol, error: 'Too many slash bass notes' };
    }
    var main = slashParts[0];
    var bassStr = slashParts[1] || '';

    var m = main.match(/^([A-G][#b]?)(.*)$/);
    if (!m) {
      return { valid: false, symbol: rawSymbol, error: 'Invalid chord root: ' + rawSymbol };
    }
    var rootName = m[1];
    var quality = m[2];
    if (NOTE_TO_PC[rootName] === undefined) {
      return { valid: false, symbol: rawSymbol, error: 'Unknown root note: ' + rootName };
    }
    if (!Object.prototype.hasOwnProperty.call(QUALITIES, quality)) {
      return { valid: false, symbol: rawSymbol, error: 'Unsupported chord quality: ' + quality };
    }

    var rootPc = NOTE_TO_PC[rootName];
    var bassPc = rootPc;
    var bassName = rootName;
    if (bassStr) {
      if (NOTE_TO_PC[bassStr] === undefined) {
        return { valid: false, symbol: rawSymbol, error: 'Invalid bass note: ' + bassStr };
      }
      bassPc = NOTE_TO_PC[bassStr];
      bassName = bassStr;
    }

    // Build clean voicing: bass in octave 3 (48..59), upper chord tones in octave 4 (60..76)
    var bassMidi = 48 + bassPc;
    var intervals = QUALITIES[quality];
    var chordRootMidi = 60 + rootPc;
    if (chordRootMidi > 67) chordRootMidi -= 12; // keep upper voicing centered around middle C
    var midiNotes = [bassMidi];
    for (var i = 0; i < intervals.length; i++) {
      var note = chordRootMidi + intervals[i];
      if (note <= bassMidi) note += 12;
      if (midiNotes.indexOf(note) === -1) midiNotes.push(note);
    }

    return {
      valid: true,
      isRest: false,
      symbol: rootName + quality + (bassStr ? '/' + bassName : ''),
      root: rootName,
      rootPc: rootPc,
      quality: quality,
      intervals: intervals.slice(),
      bass: bassName,
      bassPc: bassPc,
      midiNotes: midiNotes
    };
  }

  function parseBarText(barText) {
    var tokens = String(barText || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [parseChord('N.C.')];
    return tokens.map(parseChord);
  }

  function transposeChord(symbol, semitones, preferFlat) {
    var parsed = parseChord(symbol);
    if (!parsed.valid || parsed.isRest) return symbol;
    var newRoot = pcToName(parsed.rootPc + semitones, preferFlat);
    var hasSlash = String(symbol).indexOf('/') !== -1;
    var newBass = hasSlash ? '/' + pcToName(parsed.bassPc + semitones, preferFlat) : '';
    return newRoot + parsed.quality + newBass;
  }

  function transposeKeyName(keyName, semitones) {
    var m = String(keyName || 'C').match(/^([A-G][#b]?)(m?)$/);
    if (!m || NOTE_TO_PC[m[1]] === undefined) return keyName;
    var minor = m[2] === 'm';
    var pc = ((NOTE_TO_PC[m[1]] + semitones) % 12 + 12) % 12;
    var sharpCand = SHARP_NAMES[pc] + (minor ? 'm' : '');
    var flatCand = FLAT_NAMES[pc] + (minor ? 'm' : '');
    if (KEYS.indexOf(sharpCand) !== -1) return sharpCand;
    return flatCand;
  }

  function transposeChart(chart, semitones) {
    var nextKey = transposeKeyName(chart.key, semitones);
    var preferFlat = !!FLAT_KEYS[nextKey];
    return {
      title: chart.title,
      key: nextKey,
      timeSig: chart.timeSig,
      bpm: chart.bpm,
      sections: (chart.sections || []).map(function (sec) {
        return {
          name: sec.name,
          bars: (sec.bars || []).map(function (bar) {
            var tokens = String(bar || '').trim().split(/\s+/).filter(Boolean);
            if (!tokens.length) return '';
            return tokens.map(function (tok) { return transposeChord(tok, semitones, preferFlat); }).join(' ');
          })
        };
      })
    };
  }

  function cloneTemplate(templateId) {
    var tpl = TEMPLATES[templateId] || TEMPLATES['pop-axis'];
    return {
      title: tpl.title,
      key: tpl.key,
      timeSig: tpl.timeSig,
      bpm: tpl.bpm,
      sections: tpl.sections.map(function (s) { return { name: s.name, bars: s.bars.slice() }; })
    };
  }

  function parseTimeSig(timeSig) {
    var m = String(timeSig || '4/4').match(/^(\d+)\/(\d+)$/);
    if (!m) return { num: 4, den: 4, beatsPerBar: 4 };
    var num = Number(m[1]);
    var den = Number(m[2]);
    // In 6/8, 6 eighth notes = 3 quarter-note beats per bar
    var beatsPerBar = num * (4 / den);
    return { num: num, den: den, beatsPerBar: beatsPerBar };
  }

  function formatPlainText(chart) {
    var lines = [
      (chart.title || 'Untitled Chord Chart'),
      'Key: ' + (chart.key || 'C') + ' | Time: ' + (chart.timeSig || '4/4') + ' | Tempo: ' + (chart.bpm || 110) + ' BPM',
      ''
    ];
    (chart.sections || []).forEach(function (sec) {
      lines.push('[' + (sec.name || 'Section') + ']');
      for (var i = 0; i < sec.bars.length; i += 4) {
        var row = sec.bars.slice(i, i + 4).map(function (b) { return (b || 'N.C.').trim(); });
        lines.push('| ' + row.join(' | ') + ' |');
      }
      lines.push('');
    });
    return lines.join('\n').trim();
  }

  function formatChordPro(chart) {
    var lines = [
      '{title: ' + (chart.title || 'Untitled Chord Chart') + '}',
      '{key: ' + (chart.key || 'C') + '}',
      '{time: ' + (chart.timeSig || '4/4') + '}',
      '{tempo: ' + (chart.bpm || 110) + '}',
      ''
    ];
    (chart.sections || []).forEach(function (sec) {
      lines.push('{comment: ' + (sec.name || 'Section') + '}');
      for (var i = 0; i < sec.bars.length; i += 4) {
        var row = sec.bars.slice(i, i + 4).map(function (b) {
          var toks = String(b || 'N.C.').trim().split(/\s+/).filter(Boolean);
          return toks.map(function (t) { return '[' + t + ']'; }).join(' ');
        });
        lines.push(row.join('  |  '));
      }
      lines.push('');
    });
    return lines.join('\n').trim();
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

  function exportChartMidi(chart, options) {
    options = options || {};
    var tpq = 480;
    var bpm = Math.max(40, Math.min(240, Math.round(Number(options.bpm || chart.bpm) || 110)));
    var style = options.style || 'block'; // 'block' | 'pulse' | 'arpeggio'
    var ts = parseTimeSig(options.timeSig || chart.timeSig || '4/4');
    var barTicks = Math.round(ts.beatsPerBar * tpq);
    var usPerBeat = Math.round(60000000 / bpm);
    var denPow = Math.round(Math.log(ts.den) / Math.LN2);

    var events = [];
    events.push({ tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff] });
    events.push({ tick: 0, order: 1, bytes: [0xff, 0x58, 0x04, ts.num & 0xff, denPow & 0xff, 0x18, 0x08] });
    var label = String(chart.title || 'Chord Chart').slice(0, 64);
    var nameBytes = [0xff, 0x03, label.length];
    for (var c = 0; c < label.length; c++) nameBytes.push(label.charCodeAt(c) & 0x7f);
    events.push({ tick: 0, order: 2, bytes: nameBytes });
    events.push({ tick: 0, order: 3, bytes: [0xc0, 0x00] });

    var curTick = 0;
    var noteCount = 0;
    var barCount = 0;
    var invalidChords = [];

    (chart.sections || []).forEach(function (sec) {
      (sec.bars || []).forEach(function (barText) {
        barCount += 1;
        var chords = parseBarText(barText);
        var slotTicks = Math.max(120, Math.floor(barTicks / chords.length));
        chords.forEach(function (ch, idx) {
          var start = curTick + idx * slotTicks;
          var end = (idx === chords.length - 1) ? (curTick + barTicks) : (start + slotTicks);
          if (!ch.valid) { invalidChords.push(ch.symbol); return; }
          if (ch.isRest || !ch.midiNotes.length) return;

          if (style === 'pulse') {
            var pulseStep = Math.round(tpq); // quarter-note pulses
            for (var pt = start; pt < end; pt += pulseStep) {
              var pDur = Math.min(Math.round(pulseStep * 0.85), end - pt);
              if (pDur < 60) break;
              ch.midiNotes.forEach(function (n, ni) {
                var vel = pt === start ? (ni === 0 ? 96 : 84) : (ni === 0 ? 74 : 66);
                events.push({ tick: pt, order: 5, bytes: [0x90, n, vel] });
                events.push({ tick: pt + pDur, order: 4, bytes: [0x80, n, 0] });
                noteCount += 1;
              });
            }
          } else if (style === 'arpeggio') {
            var arpStep = Math.round(tpq / 2); // eighth-note arpeggio
            var stepIdx = 0;
            for (var at = start; at < end; at += arpStep) {
              var aDur = Math.min(Math.round(arpStep * 0.92), end - at);
              if (aDur < 60) break;
              var note = ch.midiNotes[stepIdx % ch.midiNotes.length];
              var velA = stepIdx === 0 ? 94 : 76;
              events.push({ tick: at, order: 5, bytes: [0x90, note, velA] });
              events.push({ tick: at + aDur, order: 4, bytes: [0x80, note, 0] });
              noteCount += 1;
              stepIdx += 1;
            }
          } else {
            var dur = Math.max(60, end - start - 20);
            ch.midiNotes.forEach(function (n, ni) {
              var velB = ni === 0 ? 94 : 80;
              events.push({ tick: start, order: 5, bytes: [0x90, n, velB] });
              events.push({ tick: start + dur, order: 4, bytes: [0x80, n, 0] });
              noteCount += 1;
            });
          }
        });
        curTick += barTicks;
      });
    });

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
    var endDelta = Math.max(0, curTick - prevTick);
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
      timeSig: ts.num + '/' + ts.den,
      barCount: barCount,
      noteCount: noteCount,
      invalidChords: invalidChords
    };
  }

  return {
    KEYS: KEYS,
    QUALITIES: QUALITIES,
    TEMPLATES: TEMPLATES,
    parseChord: parseChord,
    parseBarText: parseBarText,
    transposeChord: transposeChord,
    transposeChart: transposeChart,
    cloneTemplate: cloneTemplate,
    parseTimeSig: parseTimeSig,
    formatPlainText: formatPlainText,
    formatChordPro: formatChordPro,
    exportChartMidi: exportChartMidi
  };
});
