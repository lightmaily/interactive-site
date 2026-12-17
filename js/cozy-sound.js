(function initCozySoundModule(root) {
  'use strict';

  const STORAGE_KEY = 'cozy_sound_enabled';
  let audioCtx = null;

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

  function getContext() {
    if (!isEnabled()) return null;
    const AudioCtx = root.AudioContext || root.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!audioCtx) {
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function playTone(ctx, { freq, startOffset = 0, duration = 0.18, type = 'sine', peakGain = 0.08 }) {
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
    osc.stop(now + duration + 0.02);
  }

  function playCorrect() {
    const ctx = getContext();
    if (!ctx) return false;
    // Warm two-note bell chime (like a garland bulb lighting up)
    playTone(ctx, { freq: 587.33, startOffset: 0, duration: 0.16, type: 'sine', peakGain: 0.065 }); // D5
    playTone(ctx, { freq: 880.0, startOffset: 0.075, duration: 0.24, type: 'triangle', peakGain: 0.055 }); // A5
    return true;
  }

  function playWrong() {
    const ctx = getContext();
    if (!ctx) return false;
    // Soft muted low wood-tap
    playTone(ctx, { freq: 220.0, startOffset: 0, duration: 0.14, type: 'triangle', peakGain: 0.06 });
    playTone(ctx, { freq: 185.0, startOffset: 0.07, duration: 0.16, type: 'sine', peakGain: 0.05 });
    return true;
  }

  function playFinish(ratio = 1) {
    const ctx = getContext();
    if (!ctx) return false;
    // Warm festive triad arpeggio
    const notes = ratio >= 0.7 ? [523.25, 659.25, 783.99, 1046.5] : [440.0, 523.25, 659.25];
    notes.forEach((freq, idx) => {
      playTone(ctx, { freq, startOffset: idx * 0.085, duration: 0.32, type: 'sine', peakGain: 0.06 });
    });
    return true;
  }

  function playClick() {
    const ctx = getContext();
    if (!ctx) return false;
    playTone(ctx, { freq: 660, startOffset: 0, duration: 0.045, type: 'sine', peakGain: 0.028 });
    return true;
  }

  const api = Object.freeze({
    isEnabled,
    setEnabled,
    playCorrect,
    playWrong,
    playFinish,
    playClick
  });

  if (root && typeof root === 'object') {
    root.CozySound = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
