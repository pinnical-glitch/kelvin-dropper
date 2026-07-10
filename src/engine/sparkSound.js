/**
 * SparkSoundEngine — procedural spark discharge sound using Web Audio API.
 *
 * No audio files needed. Generates white noise, shapes it through
 * a bandpass filter with rapid frequency sweep, and applies a
 * sharp gain envelope to simulate the crack/snap of an electric spark.
 *
 * Emil Kowalski: "Feedback: confirming the interface heard the user."
 * Audio feedback on spark makes the simulation feel visceral and real.
 */
export class SparkSoundEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.enabled = true;
  }

  /** Lazily create AudioContext (must happen after user gesture). */
  _ensureContext() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  /** Generate a 1-second white noise AudioBuffer (created once, reused). */
  _getNoiseBuffer(ctx) {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = ctx.sampleRate; // 1 second
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /**
   * Play a spark discharge sound.
   * @param {number} [intensity=1] — 0..1, controls volume and filter sweep range
   */
  play(intensity = 1) {
    if (!this.enabled) return;

    try {
      const ctx = this._ensureContext();
      const now = ctx.currentTime;
      const vol = Math.max(0.15, Math.min(0.5, 0.2 + intensity * 0.3));

      // ── Main crack layer ──────────────────────────────────────────
      // White noise → bandpass (sweeping frequency) → gain envelope
      const noise = ctx.createBufferSource();
      noise.buffer = this._getNoiseBuffer(ctx);
      noise.loop = false;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.Q.value = 2 + intensity * 8;
      // Frequency sweeps from high to low for the "snap" character
      bandpass.frequency.setValueAtTime(3000 + intensity * 4000, now);
      bandpass.frequency.exponentialRampToValueAtTime(400, now + 0.12);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.001); // instant attack
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08); // fast decay

      noise.connect(bandpass);
      bandpass.connect(gain);
      gain.connect(ctx.destination);

      noise.start(now);
      noise.stop(now + 0.12);

      // ── Low thud / body layer ─────────────────────────────────────
      // Lower frequency rumble for physicality
      const thud = ctx.createBufferSource();
      thud.buffer = this._getNoiseBuffer(ctx);

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 200 + intensity * 300;
      lowpass.Q.value = 1;

      const thudGain = ctx.createGain();
      thudGain.gain.setValueAtTime(0, now);
      thudGain.gain.linearRampToValueAtTime(vol * 0.35, now + 0.002);
      thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

      thud.connect(lowpass);
      lowpass.connect(thudGain);
      thudGain.connect(ctx.destination);

      thud.start(now);
      thud.stop(now + 0.08);

      // ── High sizzle tail ──────────────────────────────────────────
      // Tiny high-frequency crackle that lingers
      if (intensity > 0.3) {
        const sizzle = ctx.createBufferSource();
        sizzle.buffer = this._getNoiseBuffer(ctx);

        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 4000 + Math.random() * 3000;
        highpass.Q.value = 1;

        const sizzleGain = ctx.createGain();
        sizzleGain.gain.setValueAtTime(0, now + 0.03);
        sizzleGain.gain.linearRampToValueAtTime(vol * 0.12, now + 0.035);
        sizzleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

        sizzle.connect(highpass);
        highpass.connect(sizzleGain);
        sizzleGain.connect(ctx.destination);

        sizzle.start(now + 0.03);
        sizzle.stop(now + 0.18);
      }
    } catch {
      // AudioContext may be unavailable — fail silently
    }
  }

  /** Toggle sound on/off */
  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  /** Clean up */
  dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }
}
