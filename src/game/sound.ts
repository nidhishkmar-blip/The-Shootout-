// Lightweight Web Audio API sound synthesizer for The Shootout
// No external audio assets required; unlocks cleanly on first user interaction.

class ShootoutSound {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private celebrationGain: GainNode | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (mute) {
      this.stopCelebration();
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopCelebration();
    }
    return this.muted;
  }

  public stopCelebration(): void {
    if (this.celebrationGain && this.ctx) {
      try {
        this.celebrationGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.celebrationGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
        this.celebrationGain.disconnect();
      } catch {
        // ignore audio teardown errors
      }
    }
    this.celebrationGain = null;
  }

  private getCelebrationBus(ctx: AudioContext): GainNode {
    if (!this.celebrationGain) {
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(1.0, ctx.currentTime);
      bus.connect(ctx.destination);
      this.celebrationGain = bus;
    }
    return this.celebrationGain;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2.5;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Slightly pink-weighted noise for realistic stadium crowd and net swish
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 1.4;
    }
    this.noiseBuffer = buffer;
  }

  private ready(): AudioContext | null {
    if (this.muted) return null;
    this.unlock();
    return this.ctx && this.ctx.state === 'running' ? this.ctx : null;
  }

  public playClick(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.05);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playAimLock(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.07);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playWhistle(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(2720, now);
    osc2.frequency.setValueAtTime(2860, now);

    // Subtle pea-whistle flutter
    lfo.frequency.setValueAtTime(38, now);
    lfoGain.gain.setValueAtTime(75, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.02);
    gain.gain.setValueAtTime(0.055, now + 0.19);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    lfo.start(now);
    osc1.start(now);
    osc2.start(now);
    lfo.stop(now + 0.29);
    osc1.stop(now + 0.29);
    osc2.stop(now + 0.29);
  }

  public playKick(powerPct: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const intensity = 0.55 + Math.min(1, Math.max(0, powerPct / 100)) * 0.45;

    // Leather thump
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165 * intensity, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    gain.gain.setValueAtTime(0.32 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);

    // Crisp boot snap transient
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100 * intensity, now);
      filter.Q.setValueAtTime(1.8, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.24 * intensity, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.09);
    }
  }

  public playNetSwish(): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(900, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.38);
  }

  public playGoalRoar(): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // Layered stadium roar
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.linearRampToValueAtTime(760, now + 0.35);
    filter.frequency.linearRampToValueAtTime(420, now + 1.9);
    filter.Q.setValueAtTime(0.65, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.18);
    gain.gain.setValueAtTime(0.24, now + 0.85);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.0);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 2.05);

    // Subtle brass chord celebratory accent
    const notes = [392.0, 493.88, 587.33]; // G major triad
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      oGain.gain.setValueAtTime(0.001, now + i * 0.045);
      oGain.gain.linearRampToValueAtTime(0.045, now + i * 0.045 + 0.04);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.connect(oGain);
      oGain.connect(ctx.destination);
      osc.start(now + i * 0.045);
      osc.stop(now + 0.58);
    });
  }

  public playSave(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Glove parry punch
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.11);
    gain.gain.setValueAtTime(0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);

    // Crowd gasp
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now + 0.06);
      filter.frequency.exponentialRampToValueAtTime(260, now + 0.9);
      filter.Q.setValueAtTime(1.1, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now + 0.06);
      nGain.gain.linearRampToValueAtTime(0.18, now + 0.22);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now + 0.06);
      noise.stop(now + 1.05);
    }
  }

  public playPostClang(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Metallic inharmonic ring
    const freqs = [285, 534, 812, 1290];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'square' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.985, now + 0.65);
      const amp = idx === 0 ? 0.11 : 0.09 / idx;
      gain.gain.setValueAtTime(amp, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.55 + idx * 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.85);
    });
    this.playMissGroan(0.12);
  }

  public playMissGroan(delay = 0.08): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime + delay;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(210, now + 0.95);
    filter.Q.setValueAtTime(1.0, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 1.1);
  }

  public playCrackerPop(delay = 0, pitchMul = 1, gainScale = 1): void {
    const ctx = this.ready();
    if (!ctx) return;
    const bus = this.getCelebrationBus(ctx);
    const t = ctx.currentTime + Math.max(0, delay);

    // Sharp firecracker snap transient
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920 * pitchMul, t);
    osc.frequency.exponentialRampToValueAtTime(135, t + 0.032);
    oGain.gain.setValueAtTime(0.16 * gainScale, t);
    oGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.038);
    osc.connect(oGain);
    oGain.connect(bus);
    osc.start(t);
    osc.stop(t + 0.045);

    // Crisp high-frequency powder crackle burst
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime((1800 + Math.random() * 1900) * pitchMul, t);
      filter.Q.setValueAtTime(1.6, t);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.28 * gainScale, t);
      nGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.065);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(bus);
      noise.start(t, Math.random() * 1.2);
      noise.stop(t + 0.075);
    }
  }

  public playFireworkBurst(intensity = 1, withCrackers = true): void {
    const ctx = this.ready();
    if (!ctx) return;
    const bus = this.getCelebrationBus(ctx);
    const now = ctx.currentTime;
    const scale = Math.max(0.45, Math.min(1.3, intensity));

    // Aerial mortar boom
    const boomOsc = ctx.createOscillator();
    const boomGain = ctx.createGain();
    boomOsc.type = 'sine';
    boomOsc.frequency.setValueAtTime(128, now);
    boomOsc.frequency.exponentialRampToValueAtTime(32, now + 0.34);
    boomGain.gain.setValueAtTime(0.32 * scale, now);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    boomOsc.connect(boomGain);
    boomGain.connect(bus);
    boomOsc.start(now);
    boomOsc.stop(now + 0.4);

    // Resonant sky explosion tail
    if (this.noiseBuffer) {
      const burstNoise = ctx.createBufferSource();
      burstNoise.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now);
      lp.frequency.exponentialRampToValueAtTime(240, now + 0.65);

      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.28 * scale, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);

      burstNoise.connect(lp);
      lp.connect(bGain);
      bGain.connect(bus);
      burstNoise.start(now, Math.random() * 0.8);
      burstNoise.stop(now + 0.72);
    }

    // Multi-pop firecracker sparkle cluster right after the mortar boom
    if (withCrackers) {
      const popCount = 5 + Math.floor(Math.random() * 5);
      for (let i = 0; i < popCount; i++) {
        const delay = 0.04 + i * 0.045 + Math.random() * 0.06;
        const pitch = 0.82 + Math.random() * 0.55;
        const gScale = (0.55 + Math.random() * 0.45) * scale;
        this.playCrackerPop(delay, pitch, gScale);
      }
    }
  }

  public playVictoryCelebration(): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.stopCelebration();
    const bus = this.getCelebrationBus(ctx);
    const now = ctx.currentTime;

    // Extended stadium crowd celebration roar
    if (this.noiseBuffer) {
      const roar = ctx.createBufferSource();
      roar.buffer = this.noiseBuffer;
      roar.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.linearRampToValueAtTime(860, now + 0.65);
      filter.frequency.linearRampToValueAtTime(620, now + 3.6);
      filter.Q.setValueAtTime(0.58, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.25);
      gain.gain.setValueAtTime(0.28, now + 2.2);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 4.4);

      roar.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      roar.start(now);
      roar.stop(now + 4.5);
    }

    // Uplifting stadium championship brass chord
    const fanfare = [
      { freq: 392.0, delay: 0.0, dur: 0.35 },
      { freq: 493.88, delay: 0.11, dur: 0.35 },
      { freq: 587.33, delay: 0.22, dur: 0.45 },
      { freq: 783.99, delay: 0.34, dur: 0.95 },
    ];
    fanfare.forEach((n) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      gain.gain.setValueAtTime(0.0001, now + n.delay);
      gain.gain.linearRampToValueAtTime(0.065, now + n.delay + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + n.delay + n.dur);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.dur + 0.04);
    });
  }
}

export const sound = new ShootoutSound();
