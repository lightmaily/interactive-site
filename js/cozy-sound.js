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
      return saved === null ? true : saved === '1';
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
      return saved === null ? true : saved === '1';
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

  // Synthesize a silky-smooth, quiet, seamlessly-looping music-box "Jingle Bells" (C major, ~100 BPM)
  function getJingleBellsMusicUri() {
    if (cachedMusicUri) return cachedMusicUri;
    if (typeof root.btoa !== 'function') return null;

    const NOTE = {
      C3: 130.81, F3: 174.61, G3: 196.0,
      C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0,
      C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99
    };
    const beat = 0.6; // ~100 BPM, relaxed dreamy winter lullaby pace

    // [noteFreq, beatOffset, durationBeats]
    const melody = [
      // Bar 1: Jin-gle bells
      [NOTE.E5, 0, 1], [NOTE.E5, 1, 1], [NOTE.E5, 2, 2],
      // Bar 2: Jin-gle bells
      [NOTE.E5, 4, 1], [NOTE.E5, 5, 1], [NOTE.E5, 6, 2],
      // Bar 3: Jin-gle all the
      [NOTE.E5, 8, 1], [NOTE.G5, 9, 1], [NOTE.C5, 10, 1.5], [NOTE.D5, 11.5, 0.5],
      // Bar 4: way!
      [NOTE.E5, 12, 4],
      // Bar 5: Oh what fun it
      [NOTE.F5, 16, 1], [NOTE.F5, 17, 1], [NOTE.F5, 18, 1.5], [NOTE.F5, 19.5, 0.5],
      // Bar 6: is to ride in a
      [NOTE.F5, 20, 1], [NOTE.E5, 21, 1], [NOTE.E5, 22, 1], [NOTE.E5, 23, 0.5], [NOTE.E5, 23.5, 0.5],
      // Bar 7: one-horse o-pen
      [NOTE.E5, 24, 1], [NOTE.D5, 25, 1], [NOTE.D5, 26, 1], [NOTE.E5, 27, 1],
      // Bar 8: sleigh, hey!
      [NOTE.D5, 28, 2], [NOTE.G5, 30, 2],

      // Bar 9-12: Repeat Jin-gle bells, jin-gle bells, jin-gle all the way!
      [NOTE.E5, 32, 1], [NOTE.E5, 33, 1], [NOTE.E5, 34, 2],
      [NOTE.E5, 36, 1], [NOTE.E5, 37, 1], [NOTE.E5, 38, 2],
      [NOTE.E5, 40, 1], [NOTE.G5, 41, 1], [NOTE.C5, 42, 1.5], [NOTE.D5, 43.5, 0.5],
      [NOTE.E5, 44, 4],
      // Bar 13-16: Oh what fun it is to ride in a one-horse o-pen sleigh!
      [NOTE.F5, 48, 1], [NOTE.F5, 49, 1], [NOTE.F5, 50, 1.5], [NOTE.F5, 51.5, 0.5],
      [NOTE.F5, 52, 1], [NOTE.E5, 53, 1], [NOTE.E5, 54, 1], [NOTE.E5, 55, 0.5], [NOTE.E5, 55.5, 0.5],
      [NOTE.G5, 56, 1], [NOTE.G5, 57, 1], [NOTE.F5, 58, 1], [NOTE.D5, 59, 1],
      [NOTE.C5, 60, 4]
    ];

    // Warm overlapping legato chord pads underneath so there are zero harsh gaps
    const pads = [
      [NOTE.C4, 0, 4.4], [NOTE.G4, 0, 4.4],
      [NOTE.C4, 4, 4.4], [NOTE.G4, 4, 4.4],
      [NOTE.C4, 8, 4.4], [NOTE.E4, 8, 4.4],
      [NOTE.C4, 12, 4.4], [NOTE.G4, 12, 4.4],
      [NOTE.F3, 16, 4.4], [NOTE.C4, 16, 4.4],
      [NOTE.C4, 20, 4.4], [NOTE.G4, 20, 4.4],
      [NOTE.G3, 24, 4.4], [NOTE.D4, 24, 4.4],
      [NOTE.G3, 28, 4.4], [NOTE.D4, 28, 4.4],
      [NOTE.C4, 32, 4.4], [NOTE.G4, 32, 4.4],
      [NOTE.C4, 36, 4.4], [NOTE.G4, 36, 4.4],
      [NOTE.C4, 40, 4.4], [NOTE.E4, 40, 4.4],
      [NOTE.C4, 44, 4.4], [NOTE.G4, 44, 4.4],
      [NOTE.F3, 48, 4.4], [NOTE.C4, 48, 4.4],
      [NOTE.C4, 52, 4.4], [NOTE.G4, 52, 4.4],
      [NOTE.G3, 56, 4.4], [NOTE.D4, 56, 4.4],
      [NOTE.C4, 60, 4.4], [NOTE.G4, 60, 4.4]
    ];

    const notes = [];
    for (const [freq, startBeat, durBeats] of melody) {
      notes.push({
        freq,
        start: startBeat * beat,
        duration: Math.max(0.45, durBeats * beat * 1.45),
        gain: 0.14,
        harmonic2: 0.08,
        harmonic3: 0,
        attack: 0.055,
        release: 0.16,
        decayScale: 0.72
      });
    }
    for (const [freq, startBeat, durBeats] of pads) {
      notes.push({
        freq,
        start: startBeat * beat,
        duration: durBeats * beat,
        gain: 0.065,
        harmonic2: 0.03,
        harmonic3: 0,
        attack: 0.22,
        release: 0.35,
        decayScale: 1.15
      });
    }

    try {
      cachedMusicUri = synthesizeWavDataUri(notes, 64 * beat, MUSIC_SAMPLE_RATE, { wrapLoop: true });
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
