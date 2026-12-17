(function initCozySoundModule(root) {
  'use strict';

  const SFX_STORAGE_KEY = 'cozy_sound_enabled';
  const MUSIC_STORAGE_KEY = 'cozy_music_enabled';
  const SFX_SAMPLE_RATE = 22050;
  const MUSIC_SAMPLE_RATE = 16000;

  let cachedSfx = null;
  let cachedMusicUri = null;
  let sfxAudioEl = null;
  let musicAudioEl = null;
  let musicPlaying = false;
  let wrongVariantIdx = 0;

  function isEnabled() {
    try {
      const saved = root.localStorage?.getItem(SFX_STORAGE_KEY);
      return saved === null || saved === undefined ? true : saved === '1';
    } catch {
      return true;
    }
  }

  function setEnabled(next) {
    try {
      root.localStorage?.setItem(SFX_STORAGE_KEY, next ? '1' : '0');
    } catch {}
    return Boolean(next);
  }

  function isMusicEnabled() {
    try {
      const saved = root.localStorage?.getItem(MUSIC_STORAGE_KEY);
      return saved === null || saved === undefined ? true : saved === '1';
    } catch {
      return true;
    }
  }

  function setMusicEnabled(next) {
    const val = Boolean(next);
    try {
      root.localStorage?.setItem(MUSIC_STORAGE_KEY, val ? '1' : '0');
    } catch {}
    if (val) {
      startMusic();
    } else {
      stopMusic();
    }
    return val;
  }

  function synthesizeWavDataUri(notes, totalDurationSec, sampleRate = SFX_SAMPLE_RATE, { wrapLoop = false } = {}) {
    const numSamples = Math.max(1, Math.floor(sampleRate * totalDurationSec));
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    const samples = new Float32Array(numSamples);

    for (let n = 0; n < notes.length; n++) {
      const note = notes[n];
      const startSample = Math.max(0, Math.floor((note.start || 0) * sampleRate));
      const durSec = note.duration || 0.2;
      const durSamples = Math.max(1, Math.floor(durSec * sampleRate));
      const endSample = wrapLoop ? startSample + durSamples : Math.min(numSamples, startSample + durSamples);
      const freq = note.freq || 440;
      const gain = note.gain ?? 0.3;
      const harmonic2 = note.harmonic2 ?? 0.22;
      const harmonic3 = note.harmonic3 ?? 0;
      const decayFactor = durSec * (note.decayScale ?? 0.38);
      const attackSec = note.attack ?? 0.012;
      const releaseSec = note.release ?? 0.04;
      const twoPiF = 2 * Math.PI * freq;

      for (let i = startSample; i < endSample; i++) {
        const localT = (i - startSample) / sampleRate;
        const attack = Math.min(1, localT / attackSec);
        const remainingT = durSec - localT;
        const release = releaseSec > 0 ? Math.min(1, Math.max(0, remainingT / releaseSec)) : 1;
        const decay = Math.exp(-localT / Math.max(0.02, decayFactor));
        const env = attack * release * decay * gain;
        const phase = twoPiF * localT;
        let wave = Math.sin(phase);
        if (harmonic2) wave += harmonic2 * Math.sin(phase * 2);
        if (harmonic3) wave += harmonic3 * Math.sin(phase * 3);
        const targetIdx = wrapLoop ? (i % numSamples) : i;
        samples[targetIdx] += wave * env;
      }
    }

    for (let i = 0; i < numSamples; i++) {
      const clamped = Math.max(-0.95, Math.min(0.95, samples[i]));
      view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
    }

    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return `data:audio/wav;base64,${root.btoa(binary)}`;
  }

  function getSfxClips() {
    if (cachedSfx) return cachedSfx;
    if (typeof root.btoa !== 'function') return null;

    try {
      // 3 warm variations for normal single correct answer (streak 1)
      const correctBase = [
        synthesizeWavDataUri([
          { freq: 523.25, start: 0, duration: 0.18, gain: 0.34 }, // C5
          { freq: 659.25, start: 0.075, duration: 0.28, gain: 0.3 } // E5
        ], 0.38),
        synthesizeWavDataUri([
          { freq: 587.33, start: 0, duration: 0.18, gain: 0.34 }, // D5
          { freq: 880.0, start: 0.075, duration: 0.3, gain: 0.28 } // A5
        ], 0.4),
        synthesizeWavDataUri([
          { freq: 659.25, start: 0, duration: 0.17, gain: 0.32 }, // E5
          { freq: 783.99, start: 0.07, duration: 0.28, gain: 0.3 } // G5
        ], 0.38)
      ];

      // Ascending combo tiers (streak 2, 3, 4, 5+) with rising pitch & festive bell shimmer
      const comboTiers = [
        // Streak 2 (D5 -> F#5 -> A5)
        synthesizeWavDataUri([
          { freq: 587.33, start: 0, duration: 0.16, gain: 0.3 },
          { freq: 739.99, start: 0.065, duration: 0.18, gain: 0.3 },
          { freq: 880.0, start: 0.13, duration: 0.3, gain: 0.32, harmonic3: 0.1 }
        ], 0.45),
        // Streak 3 (E5 -> G#5 -> B5)
        synthesizeWavDataUri([
          { freq: 659.25, start: 0, duration: 0.16, gain: 0.3 },
          { freq: 830.61, start: 0.06, duration: 0.18, gain: 0.3 },
          { freq: 987.77, start: 0.12, duration: 0.32, gain: 0.32, harmonic3: 0.12 }
        ], 0.46),
        // Streak 4 (F#5 -> A#5 -> C#6)
        synthesizeWavDataUri([
          { freq: 739.99, start: 0, duration: 0.15, gain: 0.28 },
          { freq: 932.33, start: 0.055, duration: 0.18, gain: 0.3 },
          { freq: 1108.73, start: 0.11, duration: 0.34, gain: 0.32, harmonic3: 0.15 }
        ], 0.48),
        // Streak 5+ (Festive sparkle burst: G5 -> B5 -> D6 -> G6)
        synthesizeWavDataUri([
          { freq: 783.99, start: 0, duration: 0.14, gain: 0.26 },
          { freq: 987.77, start: 0.05, duration: 0.16, gain: 0.28 },
          { freq: 1174.66, start: 0.1, duration: 0.2, gain: 0.3, harmonic3: 0.12 },
          { freq: 1567.98, start: 0.15, duration: 0.36, gain: 0.26, harmonic2: 0.15 }
        ], 0.54)
      ];

      // 3 soft, gentle variations for regular wrong answer
      const wrongBase = [
        synthesizeWavDataUri([
          { freq: 245.0, start: 0, duration: 0.15, gain: 0.3, harmonic2: 0.1 },
          { freq: 185.0, start: 0.075, duration: 0.22, gain: 0.28, harmonic2: 0.08 }
        ], 0.32),
        synthesizeWavDataUri([
          { freq: 220.0, start: 0, duration: 0.14, gain: 0.3, harmonic2: 0.12 },
          { freq: 164.81, start: 0.08, duration: 0.22, gain: 0.26, harmonic2: 0.08 }
        ], 0.32),
        synthesizeWavDataUri([
          { freq: 261.63, start: 0, duration: 0.13, gain: 0.28, harmonic2: 0.1 },
          { freq: 196.0, start: 0.07, duration: 0.22, gain: 0.26, harmonic2: 0.08 }
        ], 0.32)
      ];

      // Distinct combo-break sound (gentle descending 4-note wind-down when streak >= 2 is lost)
      const comboBreak = synthesizeWavDataUri([
        { freq: 440.0, start: 0, duration: 0.13, gain: 0.28, harmonic2: 0.12 },
        { freq: 370.0, start: 0.08, duration: 0.14, gain: 0.28, harmonic2: 0.1 },
        { freq: 311.13, start: 0.16, duration: 0.16, gain: 0.26, harmonic2: 0.08 },
        { freq: 220.0, start: 0.24, duration: 0.28, gain: 0.3, harmonic2: 0.06 }
      ], 0.55);

      const finishHigh = synthesizeWavDataUri([
        { freq: 523.25, start: 0, duration: 0.28, gain: 0.28 },
        { freq: 659.25, start: 0.09, duration: 0.28, gain: 0.28 },
        { freq: 783.99, start: 0.18, duration: 0.32, gain: 0.3 },
        { freq: 1046.5, start: 0.27, duration: 0.48, gain: 0.32, harmonic3: 0.12 }
      ], 0.78);

      const finishMid = synthesizeWavDataUri([
        { freq: 440.0, start: 0, duration: 0.26, gain: 0.28 },
        { freq: 523.25, start: 0.1, duration: 0.28, gain: 0.28 },
        { freq: 659.25, start: 0.2, duration: 0.4, gain: 0.3 }
      ], 0.62);

      cachedSfx = {
        correctBase,
        comboTiers,
        wrongBase,
        comboBreak,
        finishHigh,
        finishMid
      };
      return cachedSfx;
    } catch {
      return null;
    }
  }

  // Synthesize a warm, acoustic Grand Piano C418-style "Jingle Bells" loop
  function getJingleBellsMusicUri() {
    if (cachedMusicUri) return cachedMusicUri;
    if (typeof root.btoa !== 'function') return null;

    const N = {
      F2: 87.31, G2: 98.0, A2: 110.0, B2: 123.47,
      C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94,
      C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88
    };

    const beat = 0.78; // ~77 BPM — intimate, nostalgic C418 grand piano pace
    const totalBeats = 64;
    const totalSec = totalBeats * beat;
    const sampleRate = MUSIC_SAMPLE_RATE;
    const numSamples = Math.floor(totalSec * sampleRate);
    const samples = new Float32Array(numSamples);

    // Acoustic Grand Piano note synthesizer:
    // - Twin-string slight unison detune (characteristic grand piano warmth)
    // - Rich piano overtones (1st..5th) where higher partials decay much faster than the fundamental
    // - Natural hammer strike transient + warm wooden sustain tail
    const addGrandPiano = (freq, startBeat, durBeats, gain = 0.14) => {
      const startSample = Math.floor(startBeat * beat * sampleRate);
      const durSec = Math.max(0.9, durBeats * beat * 1.55);
      const durSamples = Math.floor(durSec * sampleRate);
      const w1 = 2 * Math.PI * freq;
      const wDetuned = 2 * Math.PI * (freq * 1.0009); // subtle grand-piano unison string pair
      // Lower notes ring longer on a real grand piano
      const bodyDecay = Math.min(2.6, Math.max(0.85, 240 / freq));

      for (let i = 0; i < durSamples; i++) {
        const t = i / sampleRate;
        const attack = Math.min(1, t / 0.014);
        const release = Math.min(1, Math.max(0, (durSec - t) / 0.3));
        const mainDecay = Math.exp(-t / bodyDecay);
        const env = attack * release * mainDecay * gain;

        // Higher piano harmonics fade quickly after the hammer hits the string
        const d2 = Math.exp(-t / (bodyDecay * 0.48));
        const d3 = Math.exp(-t / (bodyDecay * 0.24));
        const d4 = Math.exp(-t / (bodyDecay * 0.12));
        const d5 = Math.exp(-t / (bodyDecay * 0.06));

        const fundamental = 0.62 * Math.sin(w1 * t) + 0.38 * Math.sin(wDetuned * t);
        const h2 = 0.34 * d2 * Math.sin(w1 * 2 * t);
        const h3 = 0.14 * d3 * Math.sin(w1 * 3 * t);
        const h4 = 0.06 * d4 * Math.sin(w1 * 4 * t);
        const h5 = 0.025 * d5 * Math.sin(w1 * 5 * t);

        samples[(startSample + i) % numSamples] += (fundamental + h2 + h3 + h4 + h5) * env;
      }
    };

    // Keep melody in the rich, warm middle octave of a grand piano (C4-G4, never bell-like high E5-G5!)
    const melody = [
      // First half: tender single-note grand piano melody
      [N.E4, 0, 1.1], [N.E4, 1, 1.1], [N.E4, 2, 2.2],
      [N.E4, 4, 1.1], [N.E4, 5, 1.1], [N.E4, 6, 2.2],
      [N.E4, 8, 1.1], [N.G4, 9, 1.1], [N.C4, 10, 1.6], [N.D4, 11.5, 0.7],
      [N.E4, 12, 3.8],

      [N.F4, 16, 1.1], [N.F4, 17, 1.1], [N.F4, 18, 1.6], [N.F4, 19.5, 0.6],
      [N.F4, 20, 1.1], [N.E4, 21, 1.1], [N.E4, 22, 1.1], [N.E4, 23, 0.6], [N.E4, 23.5, 0.6],
      [N.E4, 24, 1.1], [N.D4, 25, 1.1], [N.D4, 26, 1.1], [N.E4, 27, 1.1],
      [N.D4, 28, 2.2], [N.G4, 30, 2.2],

      // Second half: warm rich middle octave with gentle lower-octave piano doubling (deep & cozy)
      [N.E4, 32, 1.1], [N.E3, 32, 1.4, 0.06], [N.E4, 33, 1.1], [N.E4, 34, 2.2], [N.E3, 34, 2.2, 0.06],
      [N.E4, 36, 1.1], [N.E4, 37, 1.1], [N.E4, 38, 2.2], [N.E3, 38, 2.2, 0.06],
      [N.E4, 40, 1.1], [N.G4, 41, 1.1], [N.C4, 42, 1.6], [N.D4, 43.5, 0.7],
      [N.E4, 44, 3.8], [N.C4, 44, 3.8, 0.055],

      [N.F4, 48, 1.1], [N.F4, 49, 1.1], [N.F4, 50, 1.6], [N.F4, 51.5, 0.6],
      [N.F4, 52, 1.1], [N.E4, 53, 1.1], [N.E4, 54, 1.1], [N.E4, 55, 0.6], [N.E4, 55.5, 0.6],
      [N.G4, 56, 1.1], [N.G4, 57, 1.1], [N.F4, 58, 1.1], [N.D4, 59, 1.1],
      [N.C4, 60, 4.2], [N.C3, 60, 4.2, 0.08]
    ];

    for (const item of melody) {
      addGrandPiano(item[0], item[1], item[2], item[3] ?? 0.13);
    }

    // Lush C418 left-hand grand piano voicings (Cmaj7 / Am9 / Fmaj7 / Dm9 / G6)
    const chords = [
      { start: 0, notes: [N.C3, N.G3, N.B3] },
      { start: 4, notes: [N.A2, N.E3, N.B3] },
      { start: 8, notes: [N.F2, N.C3, N.A3] },
      { start: 12, notes: [N.C3, N.G3, N.D4] },
      { start: 16, notes: [N.F2, N.C3, N.E3, N.A3] },
      { start: 20, notes: [N.E3, N.G3, N.B3] },
      { start: 24, notes: [N.D3, N.A3, N.C4] },
      { start: 28, notes: [N.G2, N.D3, N.A3] },

      { start: 32, notes: [N.C3, N.G3, N.B3] },
      { start: 36, notes: [N.A2, N.E3, N.B3] },
      { start: 40, notes: [N.F2, N.C3, N.A3] },
      { start: 44, notes: [N.C3, N.G3, N.D4] },
      { start: 48, notes: [N.F2, N.C3, N.E3, N.A3] },
      { start: 52, notes: [N.A2, N.E3, N.B3] },
      { start: 56, notes: [N.G2, N.D3, N.B3] },
      { start: 60, notes: [N.C3, N.G3, N.B3, N.D4] }
    ];

    for (const ch of chords) {
      ch.notes.forEach((freq, idx) => {
        addGrandPiano(freq, ch.start + idx * 0.075, 3.8, idx === 0 ? 0.105 : 0.068);
      });
    }

    // Warm wooden-room grand piano reverb (subtle, natural, seamlessly wrapped)
    const reverbTaps = [
      { delaySec: 0.14, gain: 0.2 },
      { delaySec: 0.29, gain: 0.14 },
      { delaySec: 0.47, gain: 0.09 },
      { delaySec: 0.71, gain: 0.05 }
    ];
    const wet = new Float32Array(numSamples);
    for (let i = 0; i < numSamples; i++) {
      wet[i] = samples[i];
    }
    for (const tap of reverbTaps) {
      const d = Math.floor(tap.delaySec * sampleRate);
      const g = tap.gain;
      for (let i = 0; i < numSamples; i++) {
        wet[(i + d) % numSamples] += samples[i] * g;
      }
    }

    // Warm 2-stage low-pass filter to give authentic woody grand-piano body without glassy ring
    let lp1 = 0;
    let lp2 = 0;
    const alpha = 0.18;
    for (let i = 0; i < numSamples; i++) {
      lp1 += alpha * (wet[i] - lp1);
      lp2 += alpha * (lp1 - lp2);
      wet[i] = lp2 * 1.15;
    }

    // Encode PCM WAV
    try {
      const buffer = new ArrayBuffer(44 + numSamples * 2);
      const view = new DataView(buffer);
      const writeStr = (offset, str) => {
        for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
      };
      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + numSamples * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, numSamples * 2, true);

      for (let i = 0; i < numSamples; i++) {
        const clamped = Math.max(-0.95, Math.min(0.95, wet[i]));
        view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
      }

      if (typeof root.Blob === 'function' && root.URL && typeof root.URL.createObjectURL === 'function') {
        cachedMusicUri = root.URL.createObjectURL(new root.Blob([buffer], { type: 'audio/wav' }));
        return cachedMusicUri;
      }

      const bytes = new Uint8Array(buffer);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
      }
      cachedMusicUri = `data:audio/wav;base64,${root.btoa(binary)}`;
      return cachedMusicUri;
    } catch {
      return null;
    }
  }

  function playSfxUri(src) {
    if (!isEnabled() || !src || typeof root.Audio !== 'function') return false;
    try {
      if (!sfxAudioEl) {
        sfxAudioEl = new root.Audio();
        sfxAudioEl.preload = 'auto';
        sfxAudioEl.setAttribute?.('playsinline', '');
      }
      sfxAudioEl.pause();
      sfxAudioEl.src = src;
      sfxAudioEl.currentTime = 0;
      sfxAudioEl.volume = 0.85;
      const p = sfxAudioEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  function startMusic() {
    if (!isMusicEnabled() || typeof root.Audio !== 'function') return false;
    const src = getJingleBellsMusicUri();
    if (!src) return false;

    try {
      if (!musicAudioEl) {
        musicAudioEl = new root.Audio();
        musicAudioEl.loop = true;
        musicAudioEl.preload = 'auto';
        musicAudioEl.setAttribute?.('playsinline', '');
        musicAudioEl.src = src;
        musicAudioEl.addEventListener('ended', () => {
          if (isMusicEnabled() && musicPlaying) {
            try {
              musicAudioEl.currentTime = 0;
              const replay = musicAudioEl.play();
              if (replay && typeof replay.catch === 'function') replay.catch(() => {});
            } catch {}
          }
        });
      }
      musicAudioEl.volume = 0.1;
      const p = musicAudioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          musicPlaying = true;
        }).catch(() => {
          musicPlaying = false;
        });
      } else {
        musicPlaying = true;
      }
      return true;
    } catch {
      return false;
    }
  }

  function stopMusic() {
    musicPlaying = false;
    if (musicAudioEl) {
      try {
        musicAudioEl.pause();
      } catch {}
    }
  }

  function playCorrect(streak = 1) {
    const clips = getSfxClips();
    if (!clips) return false;
    const s = Math.max(1, Math.floor(Number(streak) || 1));
    if (s >= 2) {
      const tierIdx = Math.min(s - 2, clips.comboTiers.length - 1);
      return playSfxUri(clips.comboTiers[tierIdx]);
    }
    const pick = clips.correctBase[Math.floor(Math.random() * clips.correctBase.length)];
    return playSfxUri(pick);
  }

  function playWrong(options = {}) {
    const clips = getSfxClips();
    if (!clips) return false;
    const brokeStreak = Number(options?.brokeStreak) || 0;
    if (brokeStreak >= 2) {
      return playSfxUri(clips.comboBreak);
    }
    const pick = clips.wrongBase[wrongVariantIdx % clips.wrongBase.length];
    wrongVariantIdx += 1;
    return playSfxUri(pick);
  }

  function playFinish(ratio = 1) {
    const clips = getSfxClips();
    if (!clips) return false;
    return playSfxUri(ratio >= 0.7 ? clips.finishHigh : clips.finishMid);
  }

  function playClick() {
    return playCorrect(1);
  }

  function unlock() {
    getSfxClips();
    if (isMusicEnabled() && !musicPlaying) {
      startMusic();
    }
    return true;
  }

  // Start background music gently on first user tap if enabled, and pause when hidden
  if (root && typeof root.addEventListener === 'function') {
    const onFirstTap = () => {
      if (isMusicEnabled() && !musicPlaying) {
        startMusic();
      }
      root.removeEventListener('pointerdown', onFirstTap, true);
      root.removeEventListener('touchstart', onFirstTap, true);
      root.removeEventListener('click', onFirstTap, true);
    };
    root.addEventListener('pointerdown', onFirstTap, { capture: true, passive: true });
    root.addEventListener('touchstart', onFirstTap, { capture: true, passive: true });
    root.addEventListener('click', onFirstTap, { capture: true, passive: true });
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (musicAudioEl) {
          try { musicAudioEl.pause(); } catch {}
        }
      } else if (document.visibilityState === 'visible' && isMusicEnabled() && musicPlaying) {
        startMusic();
      }
    });
  }

  const api = Object.freeze({
    isEnabled,
    setEnabled,
    isMusicEnabled,
    setMusicEnabled,
    startMusic,
    stopMusic,
    unlock,
    playCorrect,
    playWrong,
    playFinish,
    playClick
  });

  if (root && typeof root === 'object') {
    root.CozySound = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
