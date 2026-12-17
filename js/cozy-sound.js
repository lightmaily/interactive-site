(function initCozySoundModule(root) {
  'use strict';

  const STORAGE_KEY = 'cozy_sound_enabled';
  let audioCtx = null;
  let unlocked = false;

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
    if (next) unlock();
    return Boolean(next);
  }

  function ensureContext() {
    const AudioCtx = root.AudioContext || root.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!audioCtx) {
        audioCtx = new AudioCtx();
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function unlock() {
    if (!isEnabled()) return false;
    const ctx = ensureContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (!unlocked) {
        // 1-sample silent buffer unlocks iOS / Telegram WKWebView audio session
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
        unlocked = true;
      }
      return true;
    } catch {
      return false;
    }
  }

  function withRunningContext(fn) {
    if (!isEnabled()) return false;
    const ctx = ensureContext();
    if (!ctx) return false;

    const run = () => {
      try {
        fn(ctx);
      } catch {}
    };

    if (ctx.state === 'running') {
      run();
      return true;
    }

    try {
      const p = ctx.resume();
      if (p && typeof p.then === 'function') {
        p.then(run).catch(() => {});
      } else {
        run();
      }
      return true;
    } catch {
      return false;
    }
  }

  function playTone(ctx, { freq, startOffset = 0, duration = 0.2, type = 'sine', peakGain = 0.2 }) {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.025);
  }

  function playCorrect() {
    return withRunningContext(ctx => {
      // Warm two-note bell chime (like a garland bulb lighting up)
      playTone(ctx, { freq: 587.33, startOffset: 0, duration: 0.18, type: 'sine', peakGain: 0.22 }); // D5
      playTone(ctx, { freq: 880.0, startOffset: 0.075, duration: 0.28, type: 'triangle', peakGain: 0.18 }); // A5
    });
  }

  function playWrong() {
    return withRunningContext(ctx => {
      // Soft muted low wood-tap
      playTone(ctx, { freq: 220.0, startOffset: 0, duration: 0.15, type: 'triangle', peakGain: 0.2 });
      playTone(ctx, { freq: 175.0, startOffset: 0.07, duration: 0.18, type: 'sine', peakGain: 0.16 });
    });
  }

  function playFinish(ratio = 1) {
    return withRunningContext(ctx => {
      // Warm festive triad arpeggio
      const notes = ratio >= 0.7 ? [523.25, 659.25, 783.99, 1046.5] : [440.0, 523.25, 659.25];
      notes.forEach((freq, idx) => {
        playTone(ctx, { freq, startOffset: idx * 0.085, duration: 0.34, type: 'sine', peakGain: 0.2 });
      });
    });
  }

  function playClick() {
    return withRunningContext(ctx => {
      playTone(ctx, { freq: 660, startOffset: 0, duration: 0.06, type: 'sine', peakGain: 0.12 });
    });
  }

  // Unlock audio session on first user gesture (required by iOS / Telegram WKWebView)
  if (root && typeof root.addEventListener === 'function') {
    const onFirstGesture = () => {
      unlock();
      if (unlocked) {
        root.removeEventListener('pointerdown', onFirstGesture, true);
        root.removeEventListener('touchstart', onFirstGesture, true);
        root.removeEventListener('click', onFirstGesture, true);
      }
    };
    root.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
    root.addEventListener('touchstart', onFirstGesture, { capture: true, passive: true });
    root.addEventListener('click', onFirstGesture, { capture: true, passive: true });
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
