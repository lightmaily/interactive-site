(function initCozySoundModule(root) {
  'use strict';

  const STORAGE_KEY = 'cozy_sound_enabled';
  const SAMPLE_RATE = 22050;
  let cachedClips = null;
  let audioEl = null;

  function isEnabled() {
    try {
      const saved = root.localStorage?.getItem(STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  }

  function setEnabled(next) {
    try {
      root.localStorage?.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {}
    return Boolean(next);
  }

  // Synthesize a clean 16-bit mono PCM WAV data URI from a sequence of notes
  // Using HTML5 <audio> with WAV data URIs bypasses iOS WKWebView / Silent Mode WebAudio muting.
  function synthesizeWavDataUri(notes, totalDurationSec) {
    const numSamples = Math.max(1, Math.floor(SAMPLE_RATE * totalDurationSec));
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
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, SAMPLE_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    for (let i = 0; i < numSamples; i++) {
      const t = i / SAMPLE_RATE;
      let sample = 0;

      for (let n = 0; n < notes.length; n++) {
        const note = notes[n];
        const localT = t - (note.start || 0);
        if (localT < 0 || localT > note.duration) continue;

        const attack = Math.min(1, localT / 0.012);
        const decay = Math.exp(-localT / (note.duration * 0.38));
        const env = attack * decay * (note.gain ?? 0.35);

        const phase = 2 * Math.PI * note.freq * localT;
        // Fundamental + gentle 2nd harmonic for warm cozy bell tone
        const wave = Math.sin(phase) + 0.25 * Math.sin(phase * 2);
        sample += wave * env;
      }

      const clamped = Math.max(-0.95, Math.min(0.95, sample));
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

  function getClips() {
    if (cachedClips) return cachedClips;
    if (typeof root.btoa !== 'function') return null;
    try {
      cachedClips = {
        correct: synthesizeWavDataUri([
          { freq: 587.33, start: 0, duration: 0.2, gain: 0.34 }, // D5
          { freq: 880.0, start: 0.08, duration: 0.32, gain: 0.3 } // A5
        ], 0.42),
        wrong: synthesizeWavDataUri([
          { freq: 240.0, start: 0, duration: 0.16, gain: 0.32 },
          { freq: 180.0, start: 0.08, duration: 0.22, gain: 0.28 }
        ], 0.32),
        finishHigh: synthesizeWavDataUri([
          { freq: 523.25, start: 0, duration: 0.28, gain: 0.3 }, // C5
          { freq: 659.25, start: 0.09, duration: 0.28, gain: 0.3 }, // E5
          { freq: 783.99, start: 0.18, duration: 0.32, gain: 0.3 }, // G5
          { freq: 1046.5, start: 0.27, duration: 0.45, gain: 0.32 } // C6
        ], 0.75),
        finishMid: synthesizeWavDataUri([
          { freq: 440.0, start: 0, duration: 0.26, gain: 0.3 },
          { freq: 523.25, start: 0.1, duration: 0.28, gain: 0.3 },
          { freq: 659.25, start: 0.2, duration: 0.38, gain: 0.3 }
        ], 0.6),
        click: synthesizeWavDataUri([
          { freq: 660.0, start: 0, duration: 0.09, gain: 0.28 }
        ], 0.11)
      };
      return cachedClips;
    } catch {
      return null;
    }
  }

  function playClip(clipName) {
    if (!isEnabled()) return false;
    if (typeof root.Audio !== 'function') return false;
    const clips = getClips();
    const src = clips?.[clipName];
    if (!src) return false;

    try {
      if (!audioEl) {
        audioEl = new root.Audio();
        audioEl.preload = 'auto';
        audioEl.setAttribute?.('playsinline', '');
      }
      audioEl.pause();
      audioEl.src = src;
      audioEl.currentTime = 0;
      audioEl.volume = 0.85;
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  function unlock() {
    // Pre-generate clips cleanly so playback inside user taps is synchronous
    getClips();
    return true;
  }

  function playCorrect() {
    return playClip('correct');
  }

  function playWrong() {
    return playClip('wrong');
  }

  function playFinish(ratio = 1) {
    return playClip(ratio >= 0.7 ? 'finishHigh' : 'finishMid');
  }

  function playClick() {
    return playClip('click');
  }

  const api = Object.freeze({
    isEnabled,
    setEnabled,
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
