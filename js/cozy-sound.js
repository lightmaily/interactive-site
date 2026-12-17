(function initCozySoundModule(root) {
  'use strict';

  const SFX_STORAGE_KEY = 'cozy_sound_enabled';
  const MUSIC_STORAGE_KEY = 'cozy_music_enabled';
  const MUSIC_POS_STORAGE_KEY = 'cozy_music_pos_v1';
  const BG_MUSIC_URL = '/audio/bg-music.m4a?v=2';
  const BG_MUSIC_VOLUME = 0.55;
  const SFX_SAMPLE_RATE = 22050;

  // If loaded inside a same-origin iframe whose parent already runs CozySound
  // (e.g. embedded Admin Panel overlay), reuse parent audio with 0 ms interruption.
  let parentSound = null;
  try {
    if (root && root.parent && root.parent !== root && root.parent.CozySound) {
      parentSound = root.parent.CozySound;
    }
  } catch {
    parentSound = null;
  }

  function syncLocalMusicButtons(enabled, isPlaying) {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    const active = Boolean(enabled && isPlaying);
    document.querySelectorAll('[data-cozy-music-btn]').forEach((btn) => {
      btn.textContent = active ? '🎵' : '🔕';
      btn.title = active
        ? 'Фоновая музыка: играет (нажмите, чтобы выключить)'
        : 'Включить фоновую музыку';
      btn.classList?.toggle('opacity-60', !active);
    });
  }

  if (parentSound) {
    const syncFromParent = () => {
      try {
        syncLocalMusicButtons(parentSound.isMusicEnabled(), parentSound.isMusicPlaying());
      } catch {}
    };
    const proxyToggle = () => {
      if (!parentSound.isMusicPlaying()) {
        parentSound.setMusicEnabled(true);
      } else {
        parentSound.setMusicEnabled(false);
      }
      syncFromParent();
    };
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      const bindBtns = () => {
        document.querySelectorAll('[data-cozy-music-btn]').forEach((btn) => {
          btn.addEventListener('click', proxyToggle);
        });
        syncFromParent();
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindBtns, { once: true });
      } else {
        bindBtns();
      }
      // Also forward user gestures in the iframe to unlock parent audio if it was still waiting
      const onEmbeddedGesture = (e) => {
        if (e?.target?.closest?.('[data-cozy-music-btn]')) return;
        try {
          if (parentSound.isMusicEnabled() && !parentSound.isMusicPlaying()) {
            parentSound.startMusic();
          }
          syncFromParent();
        } catch {}
      };
      ['touchend', 'pointerup', 'click', 'keydown'].forEach((evt) => {
        root.addEventListener?.(evt, onEmbeddedGesture, { capture: true, passive: true });
      });
    }
    if (root && typeof root === 'object') {
      root.CozySound = parentSound;
    }
    return;
  }

  let cachedSfx = null;
  let sfxAudioEl = null;
  let musicAudioEl = null;
  let musicPlaying = false;
  let wrongVariantIdx = 0;
  let gestureListenersAttached = false;
  let lastSavedPosMs = 0;

  function saveMusicPosition() {
    if (!musicAudioEl || !Number.isFinite(musicAudioEl.currentTime)) return;
    try {
      root.sessionStorage?.setItem(
        MUSIC_POS_STORAGE_KEY,
        JSON.stringify({
          t: musicAudioEl.currentTime,
          ts: Date.now(),
          playing: !musicAudioEl.paused
        })
      );
    } catch {}
  }

  function restoreMusicPosition(el) {
    try {
      const raw = root.sessionStorage?.getItem(MUSIC_POS_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || !Number.isFinite(saved.t) || !Number.isFinite(saved.ts)) return;
      const elapsedSec = Math.max(0, (Date.now() - saved.ts) / 1000);
      if (elapsedSec > 30) return;
      const targetTime = saved.playing ? saved.t + elapsedSec : saved.t;
      const applySeek = () => {
        try {
          const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
          el.currentTime = dur > 0 ? targetTime % dur : targetTime;
        } catch {}
      };
      if (el.readyState >= 1) {
        applySeek();
      } else {
        el.addEventListener('loadedmetadata', applySeek, { once: true });
      }
    } catch {}
  }

  function notifyMusicUi() {
    syncLocalMusicButtons(isMusicEnabled(), isMusicPlaying());
    root.app?.syncMusicButton?.();
  }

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

  function isMusicPlaying() {
    if (!musicAudioEl) return false;
    return Boolean(musicPlaying && !musicAudioEl.paused && !musicAudioEl.ended);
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

  function synthesizeWavDataUri(notes, totalDurationSec, sampleRate = SFX_SAMPLE_RATE) {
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
      const endSample = Math.min(numSamples, startSample + durSamples);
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
        samples[i] += wave * env;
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
      const correctBase = [
        synthesizeWavDataUri([
          { freq: 523.25, start: 0, duration: 0.18, gain: 0.34 },
          { freq: 659.25, start: 0.075, duration: 0.28, gain: 0.3 }
        ], 0.38),
        synthesizeWavDataUri([
          { freq: 587.33, start: 0, duration: 0.18, gain: 0.34 },
          { freq: 880.0, start: 0.075, duration: 0.3, gain: 0.28 }
        ], 0.4),
        synthesizeWavDataUri([
          { freq: 659.25, start: 0, duration: 0.17, gain: 0.32 },
          { freq: 783.99, start: 0.07, duration: 0.28, gain: 0.3 }
        ], 0.38)
      ];

      const comboTiers = [
        synthesizeWavDataUri([
          { freq: 587.33, start: 0, duration: 0.16, gain: 0.3 },
          { freq: 739.99, start: 0.065, duration: 0.18, gain: 0.3 },
          { freq: 880.0, start: 0.13, duration: 0.3, gain: 0.32, harmonic3: 0.1 }
        ], 0.45),
        synthesizeWavDataUri([
          { freq: 659.25, start: 0, duration: 0.16, gain: 0.3 },
          { freq: 830.61, start: 0.06, duration: 0.18, gain: 0.3 },
          { freq: 987.77, start: 0.12, duration: 0.32, gain: 0.32, harmonic3: 0.12 }
        ], 0.46),
        synthesizeWavDataUri([
          { freq: 739.99, start: 0, duration: 0.15, gain: 0.28 },
          { freq: 932.33, start: 0.055, duration: 0.18, gain: 0.3 },
          { freq: 1108.73, start: 0.11, duration: 0.34, gain: 0.32, harmonic3: 0.15 }
        ], 0.48),
        synthesizeWavDataUri([
          { freq: 783.99, start: 0, duration: 0.14, gain: 0.26 },
          { freq: 987.77, start: 0.05, duration: 0.16, gain: 0.28 },
          { freq: 1174.66, start: 0.1, duration: 0.2, gain: 0.3, harmonic3: 0.12 },
          { freq: 1567.98, start: 0.15, duration: 0.36, gain: 0.26, harmonic2: 0.15 }
        ], 0.54)
      ];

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

  function ensureMusicElement() {
    if (musicAudioEl) return musicAudioEl;
    if (typeof root.Audio !== 'function') return null;
    musicAudioEl = new root.Audio(BG_MUSIC_URL);
    musicAudioEl.loop = true;
    musicAudioEl.preload = 'auto';
    musicAudioEl.setAttribute?.('playsinline', '');
    musicAudioEl.volume = BG_MUSIC_VOLUME;
    restoreMusicPosition(musicAudioEl);
    musicAudioEl.addEventListener('play', () => {
      musicPlaying = true;
      removeGestureListeners();
      notifyMusicUi();
    });
    musicAudioEl.addEventListener('pause', () => {
      musicPlaying = false;
      saveMusicPosition();
      notifyMusicUi();
    });
    musicAudioEl.addEventListener('timeupdate', () => {
      const now = Date.now();
      if (now - lastSavedPosMs >= 450) {
        lastSavedPosMs = now;
        saveMusicPosition();
      }
    });
    musicAudioEl.addEventListener('ended', () => {
      if (isMusicEnabled()) {
        try {
          musicAudioEl.currentTime = 0;
          const replay = musicAudioEl.play();
          if (replay && typeof replay.catch === 'function') replay.catch(() => {});
        } catch {}
      }
    });
    return musicAudioEl;
  }

  function startMusic() {
    if (!isMusicEnabled()) return false;
    const el = ensureMusicElement();
    if (!el) return false;
    if (isMusicPlaying()) return true;
    try {
      el.volume = BG_MUSIC_VOLUME;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          musicPlaying = true;
          removeGestureListeners();
          notifyMusicUi();
        }).catch(() => {
          musicPlaying = false;
          attachGestureListeners();
          notifyMusicUi();
        });
      } else {
        musicPlaying = true;
        removeGestureListeners();
        notifyMusicUi();
      }
      return true;
    } catch {
      attachGestureListeners();
      return false;
    }
  }

  function stopMusic() {
    musicPlaying = false;
    removeGestureListeners();
    if (musicAudioEl) {
      try {
        musicAudioEl.pause();
      } catch {}
    }
    notifyMusicUi();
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
    if (isMusicEnabled() && !isMusicPlaying()) {
      startMusic();
    }
    return true;
  }

  const onGestureStart = (e) => {
    if (e?.target?.closest?.('#header-music-btn, [data-cozy-music-btn]')) return;
    if (!isMusicEnabled()) {
      removeGestureListeners();
      return;
    }
    if (!isMusicPlaying()) {
      startMusic();
    } else {
      removeGestureListeners();
    }
  };

  function attachGestureListeners() {
    if (gestureListenersAttached || !root || typeof root.addEventListener !== 'function') return;
    gestureListenersAttached = true;
    root.addEventListener('touchend', onGestureStart, { capture: true, passive: true });
    root.addEventListener('pointerup', onGestureStart, { capture: true, passive: true });
    root.addEventListener('click', onGestureStart, { capture: true, passive: true });
    root.addEventListener('keydown', onGestureStart, { capture: true, passive: true });
    root.addEventListener('input', onGestureStart, { capture: true, passive: true });
  }

  function removeGestureListeners() {
    if (!gestureListenersAttached || !root || typeof root.removeEventListener !== 'function') return;
    gestureListenersAttached = false;
    root.removeEventListener('touchend', onGestureStart, true);
    root.removeEventListener('pointerup', onGestureStart, true);
    root.removeEventListener('click', onGestureStart, true);
    root.removeEventListener('keydown', onGestureStart, true);
    root.removeEventListener('input', onGestureStart, true);
  }

  function bindStandaloneMusicButtons() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    document.querySelectorAll('[data-cozy-music-btn]').forEach((btn) => {
      if (btn.dataset.cozyMusicBound === '1') return;
      btn.dataset.cozyMusicBound = '1';
      btn.addEventListener('click', () => {
        if (!isMusicPlaying()) {
          setMusicEnabled(true);
        } else {
          setMusicEnabled(false);
        }
      });
    });
    notifyMusicUi();
  }

  // Try starting background music immediately on open; if the WebView blocks autoplay,
  // keep retrying on valid media-activation gestures (touchend/pointerup/click/keydown/input)
  // until playback actually starts.
  const tryInitialAutoplay = () => {
    bindStandaloneMusicButtons();
    if (!isMusicEnabled()) return;
    attachGestureListeners();
    startMusic();
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', tryInitialAutoplay, { once: true });
    } else {
      tryInitialAutoplay();
    }
  } else {
    attachGestureListeners();
  }

  if (root && typeof root.addEventListener === 'function') {
    root.addEventListener('pagehide', saveMusicPosition);
    root.addEventListener('beforeunload', saveMusicPosition);
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (musicAudioEl && !musicAudioEl.paused) {
          try { musicAudioEl.pause(); } catch {}
        }
      } else if (document.visibilityState === 'visible' && isMusicEnabled()) {
        startMusic();
      }
    });
  }

  const api = Object.freeze({
    isEnabled,
    setEnabled,
    isMusicEnabled,
    isMusicPlaying,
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
