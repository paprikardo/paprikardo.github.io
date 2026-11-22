// Generated practice tracks: a backing band plus a guide melody, transposed through
// the singer's chosen range. Everything is synthesised in the browser with the Web
// Audio API, so no audio files ship with the app and the guide pitch is exact.

// Melody notes: [beat, length in beats, semitones above the key's home note].
// Chords: [beat, length, chord tones (semitones), bass note (semitones)].

export const TRACKS = [
  {
    id: 'neon-climb',
    name: 'Neon climb',
    blurb: 'Synth-pop backing, no melody: four bars per key (I–V–vi–IV), then up a half step.',
    trains: 'Sing your own exercise over it',
    style: 'synthpop',
    bpm: 120,
    swing: 0.5,
    bars: 4,
    breath: false,
    melody: [],
    chords: [
      [0, 4, [0, 4, 7], 0],
      [4, 4, [7, 11, 14], 7],
      [8, 4, [9, 12, 16], 9],
      [12, 4, [5, 9, 12], 5],
    ],
  },
  {
    id: 'sunday-turn',
    name: 'Sunday turn',
    blurb: 'Gospel phrase that climbs to the octave and turns back home.',
    trains: 'Range and smooth turns',
    style: 'gospel',
    bpm: 72,
    swing: 0.62,
    bars: 2,
    melody: [
      [0, 0.5, 0], [0.5, 0.5, 4], [1, 1, 7], [2, 0.5, 9], [2.5, 1, 12], [3.5, 0.25, 9], [3.75, 0.25, 7],
      [4, 0.5, 9], [4.5, 0.5, 7], [5, 0.5, 4], [5.5, 0.25, 2], [5.75, 0.25, 4], [6, 0.5, 2], [6.5, 1.5, 0],
    ],
    chords: [
      [0, 4, [0, 4, 7, 11, 14], 0],
      [4, 2, [5, 9, 12, 16], 5],
      [6, 2, [0, 4, 7, 11, 14], 0],
    ],
  },
  {
    id: 'soul-run',
    name: 'Soul run',
    blurb: 'A quick pentatonic run down, then a lifted answer back up.',
    trains: 'Agility and rhythm',
    style: 'soul',
    bpm: 66,
    swing: 0.5,
    bars: 2,
    melody: [
      [0, 0.75, 7], [0.75, 0.25, 9], [1, 0.5, 7], [1.5, 0.5, 4], [2, 0.5, 2], [2.5, 0.25, 4], [2.75, 0.25, 2], [3, 1, 0],
      [5, 0.5, 4], [5.5, 0.5, 7], [6, 0.5, 9], [6.5, 0.5, 12], [7, 0.25, 9], [7.25, 0.75, 7],
    ],
    chords: [
      [0, 4, [0, 4, 7, 10, 14], 0],
      [4, 4, [5, 9, 12, 16], 5],
    ],
  },
  {
    id: 'blue-note',
    name: 'Blue note',
    blurb: 'A shuffle lick through the blue note, answered from the top.',
    trains: 'Riffs and the flat fifth',
    style: 'blues',
    bpm: 68,
    swing: 0.67,
    bars: 2,
    melody: [
      [0, 0.5, 0], [0.5, 0.5, 3], [1, 0.5, 5], [1.5, 0.5, 6], [2, 1, 7], [3, 0.5, 10], [3.5, 0.5, 7],
      [4, 0.5, 10], [4.5, 0.5, 12], [5, 0.5, 10], [5.5, 0.5, 7], [6, 0.5, 5], [6.5, 0.5, 3], [7, 1, 0],
    ],
    chords: [
      [0, 4, [0, 4, 7, 10], 0],
      [4, 2, [5, 9, 12, 15], 5],
      [6, 2, [0, 4, 7, 10], 0],
    ],
  },
  {
    id: 'open-sky',
    name: 'Open sky',
    blurb: 'Ballad arpeggio up to the ninth, floating back down.',
    trains: 'Legato and register changes',
    style: 'ballad',
    bpm: 76,
    swing: 0.5,
    bars: 2,
    melody: [
      [0, 0.5, 0], [0.5, 0.5, 4], [1, 0.5, 7], [1.5, 0.5, 11], [2, 1, 12], [3, 0.5, 14], [3.5, 0.5, 12],
      [4, 0.5, 11], [4.5, 0.5, 9], [5, 0.5, 7], [5.5, 0.5, 4], [6, 0.5, 5], [6.5, 0.5, 2], [7, 1, 0],
    ],
    chords: [
      [0, 4, [0, 4, 7, 11], 0],
      [4, 2, [9, 12, 16, 19], 9],
      [6, 2, [7, 11, 14, 17], 7],
    ],
  },
];

// Backing-only tracks have no melody: then low/high are the first and last key.
// Tracks offered in the app (the melodic ones are kept for later).
export const BACKING_TRACKS = ['neon-climb'];

// Chord loops for backing tracks, one chord per bar. Tones and bass are semitones
// above the key's home note.
const I = [[0, 4, 7], 0], ii = [[2, 5, 9], 2], IV = [[5, 9, 12], 5], V = [[7, 11, 14], 7], vi = [[9, 12, 16], 9];
const i = [[0, 3, 7], 0], bIII = [[3, 7, 10], 3], bVI = [[8, 12, 15], 8], bVII = [[10, 14, 17], 10];
export const LOOPS = [
  { id: 'pop', name: 'I–V–vi–IV', blurb: 'The classic pop loop', bars: [I, V, vi, IV] },
  { id: 'doowop', name: 'I–vi–IV–V', blurb: 'Fifties feel, pulls back home', bars: [I, vi, IV, V] },
  { id: 'emotional', name: 'vi–IV–I–V', blurb: 'Starts minor, more emotional', bars: [vi, IV, I, V], home: I },
  { id: 'groove', name: 'I–IV', blurb: 'Two-chord groove', bars: [I, IV, I, IV] },
  { id: 'jazzy', name: 'I–vi–ii–V', blurb: 'Turnaround, a bit jazzy', bars: [I, vi, ii, V] },
  { id: 'minor', name: 'i–♭VI–♭III–♭VII', blurb: 'Minor key, epic', bars: [i, bVI, bIII, bVII], minor: true },
  { id: 'drone', name: 'I only', blurb: 'One chord, easiest for scales', bars: [I, I, I, I] },
];

export const span = (t) => {
  const s = t.melody.map((n) => n[2]);
  return s.length ? { lo: Math.min(...s), hi: Math.max(...s) } : { lo: 0, hi: 0 };
};

// Home notes for each repetition: the lowest sung note starts at `low`, rising a
// semitone each time until the highest sung note would pass `high`.
export function plan(track, { low, high, direction = 'up', maxKeys = Infinity }) {
  const { lo, hi } = span(track);
  const first = low - lo;
  const last = Math.max(first, high - hi);
  let roots = [];
  for (let r = first; r <= last; r++) roots.push(r);
  if (direction === 'down') roots.reverse();
  if (direction === 'updown') roots = roots.concat(roots.slice(0, -1).reverse());
  return roots.slice(0, maxKeys);
}

const hz = (m) => 440 * 2 ** ((m - 69) / 12);

// Bring chord tones into a comfortable piano register around the key.
function voice(root, tones, center = 60) {
  const base = root + 12 * Math.round((center - (root + 6)) / 12);
  return tones.map((s) => base + s);
}

function adsr(param, t, dur, { a = 0.005, d = 0.2, s = 0.6, r = 0.2, peak = 1 }) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + a);
  const sus = Math.max(peak * s, 0.0001);
  if (dur > a + d) {
    param.exponentialRampToValueAtTime(sus, t + a + d);
    param.setValueAtTime(sus, t + dur);
  } else {
    param.setValueAtTime(peak, t + Math.max(dur, a));
  }
  param.linearRampToValueAtTime(0, t + Math.max(dur, a) + r);
  return t + Math.max(dur, a) + r;
}

function noiseBuffer(ctx) {
  const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function reverbIR(ctx, seconds = 1.8) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2);
  }
  return b;
}

function instruments(ctx, out, verb) {
  const noise = noiseBuffer(ctx);
  const osc = (type, f, t, end, dest, gain = 1, detune = 0) => {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    const g = ctx.createGain(); g.gain.value = gain;
    o.connect(g).connect(dest);
    o.start(t); o.stop(end + 0.05);
    return o;
  };
  const voiceBus = (gain, send) => {
    const g = ctx.createGain(); g.gain.value = gain;
    g.connect(out);
    if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(verb); }
    return g;
  };

  return {
    epiano(m, t, dur, vel = 0.5, bus) {
      const env = ctx.createGain();
      const end = adsr(env.gain, t, dur, { a: 0.004, d: 1.1, s: 0.22, r: 0.35, peak: vel });
      env.connect(bus);
      const f = hz(m);
      osc('sine', f, t, end, env, 1);
      osc('sine', f * 2, t, Math.min(end, t + 0.6), env, 0.22);
      osc('triangle', f * 3, t, Math.min(end, t + 0.12), env, 0.05);
    },
    organ(m, t, dur, vel = 0.25, bus) {
      const env = ctx.createGain();
      const end = adsr(env.gain, t, dur, { a: 0.02, d: 0.1, s: 0.9, r: 0.12, peak: vel });
      env.connect(bus);
      const f = hz(m);
      [[1, 1], [2, 0.55], [3, 0.3], [4, 0.18], [6, 0.08]].forEach(([h, a]) => osc('sine', f * h, t, end, env, a));
    },
    pad(m, t, dur, vel = 0.12, bus) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.4;
      const env = ctx.createGain();
      const end = adsr(env.gain, t, dur, { a: 0.35, d: 0.6, s: 0.8, r: 0.7, peak: vel });
      lp.connect(env).connect(bus);
      osc('sawtooth', hz(m), t, end, lp, 0.5, -7);
      osc('sawtooth', hz(m), t, end, lp, 0.5, 7);
    },
    bass(m, t, dur, vel = 0.55, bus) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      const env = ctx.createGain();
      const end = adsr(env.gain, t, dur * 0.92, { a: 0.006, d: 0.35, s: 0.55, r: 0.08, peak: vel });
      lp.connect(env).connect(bus);
      osc('triangle', hz(m), t, end, lp, 0.9);
      osc('sine', hz(m), t, end, lp, 0.7);
    },
    guide(m, t, dur, vel = 0.32, bus, glideFrom = null) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      const env = ctx.createGain();
      const end = adsr(env.gain, t, dur * 0.94, { a: 0.03, d: 0.12, s: 0.85, r: 0.07, peak: vel });
      lp.connect(env).connect(bus);
      const f = hz(m);
      const vib = ctx.createOscillator(); vib.frequency.value = 5.3;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(dur > 0.6 ? f * 0.006 : 0, t + Math.min(dur, 0.6));
      vib.connect(depth);
      vib.start(t); vib.stop(end + 0.05);
      [['triangle', 1, 0.8], ['sine', 1, 0.6], ['sine', 2, 0.12]].forEach(([type, h, a]) => {
        const o = osc(type, f * h, t, end, lp, a);
        depth.connect(o.frequency);
        if (glideFrom != null) { o.frequency.setValueAtTime(hz(glideFrom) * h, t); o.frequency.exponentialRampToValueAtTime(f * h, t + 0.08); }
      });
    },
    kick(t, vel = 0.9, bus) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
      g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      o.connect(g).connect(bus); o.start(t); o.stop(t + 0.4);
    },
    snare(t, vel = 0.45, bus, clap = false) {
      const n = ctx.createBufferSource(); n.buffer = noise;
      const f = ctx.createBiquadFilter(); f.type = clap ? 'bandpass' : 'highpass'; f.frequency.value = clap ? 1500 : 1300;
      const g = ctx.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + (clap ? 0.16 : 0.2));
      n.connect(f).connect(g).connect(bus); n.start(t); n.stop(t + 0.25);
      if (!clap) {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 185;
        const g2 = ctx.createGain(); g2.gain.setValueAtTime(vel * 0.6, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        o.connect(g2).connect(bus); o.start(t); o.stop(t + 0.1);
      }
    },
    hat(t, vel = 0.12, bus, open = false) {
      const n = ctx.createBufferSource(); n.buffer = noise;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
      const g = ctx.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + (open ? 0.22 : 0.05));
      n.connect(f).connect(g).connect(bus); n.start(t); n.stop(t + 0.25);
    },
    stab(m, t, dur, vel = 0.12, bus) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
      lp.frequency.setValueAtTime(5200, t); lp.frequency.exponentialRampToValueAtTime(1400, t + 0.25);
      const env = ctx.createGain();
      const end = adsr(env.gain, t, dur, { a: 0.004, d: 0.18, s: 0.35, r: 0.08, peak: vel });
      lp.connect(env).connect(bus);
      [-9, 9].forEach((dt) => osc('sawtooth', hz(m), t, end, lp, 0.5, dt));
    },
    arp(m, t, dur, vel = 0.1, bus) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(4000, t); lp.frequency.exponentialRampToValueAtTime(900, t + 0.12);
      const env = ctx.createGain();
      const end = adsr(env.gain, t, dur, { a: 0.002, d: 0.1, s: 0.2, r: 0.05, peak: vel });
      lp.connect(env).connect(bus);
      osc('square', hz(m), t, end, lp, 0.65);
    },
    synthBass(m, t, dur, vel = 0.5, bus) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
      lp.frequency.setValueAtTime(1600, t); lp.frequency.exponentialRampToValueAtTime(260, t + Math.min(dur, 0.2));
      const env = ctx.createGain();
      const end = adsr(env.gain, t, dur * 0.85, { a: 0.003, d: 0.12, s: 0.7, r: 0.04, peak: vel });
      lp.connect(env).connect(bus);
      osc('sawtooth', hz(m), t, end, lp, 0.6, -5);
      osc('square', hz(m), t, end, lp, 0.4, 5);
      osc('sine', hz(m) / 2, t, end, env, 0.25);
    },
    crash(t, vel = 0.16, bus) {
      const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 5000;
      const g = ctx.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
      n.connect(f).connect(g).connect(bus); n.start(t); n.stop(t + 1.7);
    },
    voiceBus,
  };
}

// Each repetition: the sung phrase, then one bar where the band resolves and
// leans into the next key so there is time to breathe.
export function layout(track, roots) {
  const phraseBeats = track.bars * 4;
  const unit = phraseBeats + (track.breath === false ? 0 : 4);
  return { countIn: 4, phraseBeats, unit, totalBeats: 4 + roots.length * unit + 4 };
}

// Same track at another tempo or with fewer bars per key (chords keep their order).
export function variant(track, { bpm, bars, loop } = {}) {
  const t = { ...track };
  if (bpm) t.bpm = bpm;
  const L = loop && LOOPS.find((l) => l.id === loop);
  if (L) {
    t.chords = L.bars.map(([tones, bass], k) => [k * 4, 4, tones, bass]);
    t.homeChord = (L.home || (L.minor ? i : I))[0];
    t.bars = 4;
  }
  const base = t;
  if (bars && bars !== base.bars) {
    const k = bars / base.bars;
    t.chords = base.chords.map(([b, len, tones, bass]) => [b * k, len * k, tones, bass]);
    t.melody = base.melody.map(([b, len, m]) => [b * k, len * k, m]);
    t.bars = bars;
  }
  return t;
}

export async function render(track, { low, high, direction = 'up', maxKeys = Infinity, guide = 0.8, backing = 1, sampleRate = 44100, channels = 2, onProgress } = {}) {
  const roots = plan(track, { low, high, direction, maxKeys });
  const L = layout(track, roots);
  const spb = 60 / track.bpm;
  const swingT = (b) => {
    const whole = Math.floor(b), frac = b - whole;
    const s = Math.abs(frac - 0.5) < 1e-6 ? track.swing : frac;
    return (whole + s) * spb;
  };
  const duration = L.totalBeats * spb + 2.5;
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Ctx(channels, Math.ceil(duration * sampleRate), sampleRate);
  const master = ctx.createGain(); master.gain.value = 0.8;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.2;
  master.connect(comp).connect(ctx.destination);
  const verb = ctx.createConvolver(); verb.buffer = reverbIR(ctx);
  const verbOut = ctx.createGain(); verbOut.gain.value = 0.5; verb.connect(verbOut).connect(master);
  const I = instruments(ctx, master, verb);
  const keys = I.voiceBus(0.55 * backing, 0.35);
  const bassBus = I.voiceBus(0.7 * backing, 0.05);
  const drums = I.voiceBus(0.55 * backing, 0.12);
  const guideBus = I.voiceBus(guide, 0.3);

  const pitch = [];
  const HOP = 0.04;
  const markPitch = (m, t0, t1) => {
    for (let i = Math.ceil(t0 / HOP); i * HOP < t1; i++) pitch[i] = m;
  };

  const comp1 = (root, chord, b0) => {
    // chord: [beat, len, tones, bass]
    const [cb, len, tones, bassS] = chord;
    const t = b0 + cb;
    const notes = voice(root, tones);
    const bassNote = root + bassS - 12 * Math.ceil((root + bassS - 43) / 12);
    if (track.style === 'gospel') {
      notes.forEach((m) => I.organ(m, swingT(t) , len * spb, 0.07, keys));
      for (let k = 0; k < len; k++) notes.forEach((m) => I.epiano(m + 12, swingT(t + k + 0.5), 0.3 * spb, 0.12, keys));
      I.bass(bassNote, swingT(t), 1.5 * spb, 0.6, bassBus);
      if (len >= 2) I.bass(bassNote + 7, swingT(t + 1.5), 0.5 * spb, 0.5, bassBus);
      if (len >= 4) { I.bass(bassNote, swingT(t + 2), 1 * spb, 0.55, bassBus); I.bass(bassNote + 9, swingT(t + 3), 0.5 * spb, 0.45, bassBus); I.bass(bassNote + 11, swingT(t + 3.5), 0.5 * spb, 0.45, bassBus); }
    } else if (track.style === 'soul') {
      notes.forEach((m) => I.epiano(m, swingT(t), 0.9 * spb, 0.16, keys));
      if (len >= 2) notes.forEach((m) => I.epiano(m, swingT(t + 1.5), 0.4 * spb, 0.12, keys));
      if (len >= 4) notes.forEach((m) => I.epiano(m, swingT(t + 2.75), 0.9 * spb, 0.13, keys));
      notes.forEach((m) => I.pad(m, swingT(t), len * spb, 0.035, keys));
      const line = len >= 4 ? [[0, 0.75, 0], [0.75, 0.25, 0], [1.5, 0.5, 12], [2.5, 0.5, 7], [3, 0.5, 10], [3.5, 0.5, 12]] : [[0, 1, 0], [1, 1, 7]];
      line.forEach(([b, l, s]) => I.bass(bassNote + s, swingT(t + b), l * spb, 0.6, bassBus));
    } else if (track.style === 'blues') {
      for (let k = 0; k < len; k++) {
        if (k % 2 === 1) notes.forEach((m) => I.epiano(m, swingT(t + k), 0.4 * spb, 0.13, keys));
        notes.forEach((m) => I.epiano(m, swingT(t + k + 0.5), 0.3 * spb, 0.09, keys));
      }
      const walk = [0, 4, 7, 9, 10, 9, 7, 4];
      for (let k = 0; k < len; k++) I.bass(bassNote + walk[k % walk.length], swingT(t + k), 0.95 * spb, 0.6, bassBus);
    } else if (track.style === 'synthpop') {
      // off-beat saw stabs, 16th arpeggio, pulsing 8th bass, soft pad
      const up = voice(root, tones, 66);
      for (let k = 0; k < len; k++) up.forEach((m) => I.stab(m, swingT(t + k + 0.5), 0.35 * spb, 0.075, keys));
      const arpNotes = [up[0] + 12, up[1] + 12, up[2] + 12, up[1] + 12];
      for (let k = 0; k < len * 4; k++) I.arp(arpNotes[k % 4], swingT(t + k / 4), 0.22 * spb, k % 4 ? 0.045 : 0.06, keys);
      notes.forEach((m) => I.pad(m, swingT(t), len * spb, 0.03, keys));
      for (let k = 0; k < len * 2; k++) I.synthBass(bassNote + (k % 4 === 3 ? 12 : 0), swingT(t + k / 2), 0.5 * spb, 0.42, bassBus);
    } else {
      // ballad: broken chords in eighths over a pad
      const arp = [notes[0], notes[2] ?? notes[1], notes[1], notes[3] ?? notes[2] + 12];
      for (let k = 0; k < len * 2; k++) I.epiano(arp[k % arp.length] + (k % 4 === 3 ? 0 : 0), swingT(t + k / 2), 0.9 * spb, 0.11, keys);
      notes.forEach((m) => I.pad(m, swingT(t), len * spb, 0.04, keys));
      I.bass(bassNote, swingT(t), len * spb, 0.5, bassBus);
    }
  };

  const groove = (b0, bars) => {
    for (let bar = 0; bar < bars; bar++) {
      const t = b0 + bar * 4;
      if (track.style === 'ballad') {
        [0, 2].forEach((k) => I.hat(swingT(t + k), 0.05, drums));
        continue;
      }
      if (track.style === 'synthpop') {
        for (let k = 0; k < 4; k++) I.kick(swingT(t + k), 0.8, drums);
        [1, 3].forEach((k) => { I.snare(swingT(t + k), 0.32, drums); I.snare(swingT(t + k), 0.3, drums, true); });
        for (let k = 0; k < 16; k++) I.hat(swingT(t + k / 4), k % 4 === 2 ? 0.1 : 0.045, drums, k % 4 === 2);
        continue;
      }
      const kicks = track.style === 'soul' ? [0, 1.75, 2.5] : track.style === 'gospel' ? [0, 2.5] : [0, 2];
      kicks.forEach((k) => I.kick(swingT(t + k), 0.85, drums));
      [1, 3].forEach((k) => I.snare(swingT(t + k), 0.4, drums, track.style === 'gospel'));
      for (let k = 0; k < 8; k++) I.hat(swingT(t + k / 2), k % 2 ? 0.07 : 0.11, drums, track.style === 'gospel' && k === 7);
    }
  };

  // count-in: four clicks over the first chord, with the first note as a cue
  const r0 = roots[0];
  for (let k = 0; k < 4; k++) I.hat(k * spb, k ? 0.16 : 0.22, drums, false);
  voice(r0, track.chords[0][2]).forEach((m) => I.epiano(m, 2 * spb, 2 * spb, 0.12, keys));
  if (track.melody.length) I.guide(r0 + track.melody[0][2], 2 * spb, 1.5 * spb, guide * 0.5, guideBus);
  else {
    // a soft home chord with the home note at the bottom, to find the first key
    [r0, ...voice(r0, track.homeChord || [0, 4, 7], 62)].forEach((m) => I.epiano(m, 2 * spb, 2 * spb, 0.16, keys));
  }

  roots.forEach((root, i) => {
    const b0 = L.countIn + i * L.unit;
    track.chords.forEach((c) => comp1(root, c, b0));
    groove(b0, track.bars);
    track.melody.forEach(([b, len, s]) => {
      const t0 = swingT(b0 + b), t1 = swingT(b0 + b + len);
      I.guide(root + s, t0, t1 - t0, 0.32, guideBus);
      markPitch(root + s, t0 + 0.02, t1 - 0.03);
    });
    if (track.breath === false) {
      I.crash(swingT(b0), i === 0 ? 0.2 : 0.14, drums);
      return;
    }
    // breathing bar: home chord, then the next key's dominant
    const bb = b0 + L.phraseBeats;
    const next = roots[i + 1];
    comp1(root, [0, next == null ? 4 : 2, track.chords[0][2], track.chords[0][3]], bb);
    if (next != null) comp1(next, [2, 2, [7, 11, 14, 17], 7], bb);
    groove(bb, 1);
  });
  const end = L.countIn + roots.length * L.unit;
  comp1(roots.at(-1), [0, 4, track.chords[0][2], track.chords[0][3]], end);
  I.kick(swingT(end), 0.7, drums);

  if (onProgress && ctx.suspend) {
    for (let at = 2; at < duration - 0.5; at += 2) {
      try { ctx.suspend(at).then(() => { onProgress(at / duration); ctx.resume(); }); } catch { break; }
    }
  }
  const buf = await ctx.startRendering();
  onProgress?.(1);
  // normalise to -1 dBFS
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i])); }
  const gain = peak > 0 ? 0.89 / peak : 1;
  const midi = Array.from({ length: Math.ceil(duration / HOP) }, (_, i) => pitch[i] ?? null);
  return { wav: encodeWav(buf, gain), pitch: { hop: HOP, midi, exact: true }, duration, roots };
}

function encodeWav(buf, gain = 1) {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const v = Math.max(-1, Math.min(1, data[c][i] * gain));
    out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2;
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
