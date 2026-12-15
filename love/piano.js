/* piano.js — Random piano note when a memory node is clicked (reminiscent feel / low register).
   Pure Web Audio synthesis, zero audio assets: fundamental + 4 overtones (slightly detuned) +
   low-pass filter emulating the piano body's decay + reverb with a procedurally generated
   impulse response (spatial tail).

   Why no audio files: assets would add loading/licensing/size costs, whereas a synthesized
   timbre can vary dynamically with semantic parameters like "an octave lower in the deep layer" —
   a file can't do that.

   Lazy AudioContext creation: browsers require a user gesture before sound; the first node
   click is exactly that gesture, which is when new AudioContext() runs.

   API: Piano.play(deep)  deep=true → pool one octave lower (deep memories sink lower) */
const Piano = (() => {
  'use strict';

  /* ---------- Note pool: A-minor pentatonic scale (no semitone clashes, harmonious however randomized) ----------
     surface: A2 C3 D3 E3 G3 A3 — the low register carries a "times past" quality
     deep:    same scale transposed an octave down — deep memories rest further below */
  const POOL = {
    surface: [110.00, 130.81, 146.83, 164.81, 196.00, 220.00],
    deep:    [55.00,  65.41,  73.42,  82.41,  98.00,  110.00]
  };

  let ac = null, dry = null, wet = null, master = null;
  let an = null;                          // spectrum tap: master → analyser (parallel, doesn't affect audio output)
  let lastPlay = 0;                       // AudioContext time of the most recent keystroke (seconds)
  let lastIdx = -1;                       // avoid hitting the same key twice in a row (repeats feel mechanical)

  function ensureCtx() {
    if (ac) return true;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain();
      master.gain.value = 0.6;
      master.connect(ac.destination);
      // Spectrum visualization tap: graph.js's background spectrum bars read from here
      // when a note rings, so the background pulses with the real piano spectrum
      // (fftSize 256 = 128 frequency bins, sufficient and cheap)
      an = ac.createAnalyser();
      an.fftSize = 256;
      an.smoothingTimeConstant = 0.72;    // built-in spectrum smoothing, keeps visuals from twitching
      master.connect(an);
      // Dry signal: the direct piano-body part
      dry = ac.createGain();
      dry.gain.value = 0.55;
      dry.connect(master);
      // Wet signal: the reverb tail. The impulse response uses no audio file —
      // 2.8 seconds of exponentially decaying white noise is itself the impulse
      // response of an "empty room"; it sounds like memory to anyone
      const conv = ac.createConvolver();
      conv.buffer = buildIR(2.8);
      wet = ac.createGain();
      wet.gain.value = 0.45;
      wet.connect(conv);
      conv.connect(master);
      return true;
    } catch (e) {
      console.warn('[Piano] AudioContext 不可用：', e);
      return false;
    }
  }

  // Procedurally generated reverb IR: stereo white noise × exponential decay envelope
  function buildIR(seconds) {
    const len = Math.floor(ac.sampleRate * seconds);
    const ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
    }
    return ir;
  }

  /* One note: additive synthesis with multiple overtones + ADSR envelope + piano-body low-pass.
     Higher frequencies decay faster (a real piano's physics); a uniform duration approximates that here. */
  function strike(freq) {
    const t = ac.currentTime;
    const dur = 3.2;
    // Overtone table: [frequency multiple, amplitude]. 4.01 instead of 4 — slight detuning makes the timbre more "wooden" and real
    const HARMONICS = [[1, 1], [2, 0.42], [3, 0.2], [4.01, 0.09]];

    // Piano-body low-pass: bright first, then dark — rich highs at the moment of hammer strike, energy collapsing toward the fundamental afterwards
    const body = ac.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.setValueAtTime(Math.min(freq * 9, 6000), t);
    body.frequency.exponentialRampToValueAtTime(freq * 2.2, t + 2.4);
    body.Q.value = 0.4;

    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.5, t + 0.012);          // hammer-strike attack
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);         // long tail decay
    env.connect(body);
    body.connect(dry);
    body.connect(wet);

    HARMONICS.forEach(([mul, amp]) => {
      const o = ac.createOscillator();
      o.type = mul === 1 ? 'triangle' : 'sine';   // triangle wave on the fundamental adds some thickness
      // each overtone detuned randomly by ±0.075% — perfectly exact integer multiples sound electronic
      o.frequency.value = freq * mul * (1 + (Math.random() * 0.0015 - 0.00075));
      const og = ac.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(env);
      o.start(t);
      o.stop(t + dur + 0.1);
    });
  }

  function play(deep) {
    if (!ensureCtx()) return;
    if (ac.state === 'suspended') ac.resume();   // iOS and similar platforms need a manual resume
    const pool = POOL[deep ? 'deep' : 'surface'];
    let i = Math.floor(Math.random() * pool.length);
    if (i === lastIdx) i = (i + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length;
    lastIdx = i;
    lastPlay = ac.currentTime;
    strike(pool[i]);
  }

  return { play, getAnalyser: () => an, lastPlayAt: () => lastPlay };
})();
