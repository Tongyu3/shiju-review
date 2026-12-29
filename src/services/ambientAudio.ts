export type AmbientPreset = 'off' | 'rain' | 'library' | 'fireplace';

/**
 * Pure Web Audio API procedural ASMR ambient soundscape generator.
 * Zero bundled audio bloat, 100% offline, smooth fade-in/out.
 */
class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private nodes: AudioNode[] = [];
  private crackleTimer: number | null = null;
  private activePreset: AmbientPreset = 'off';
  private volume = 0.18;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'pink' | 'brown', seconds = 4): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * seconds;
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      if (type === 'pink') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.05;
          b6 = white * 0.115926;
        }
      } else {
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          data[i] = (lastOut + 0.02 * white) / 1.02;
          lastOut = data[i];
          data[i] *= 1.8;
        }
      }
    }
    return buffer;
  }

  public stop(): void {
    this.activePreset = 'off';
    if (this.crackleTimer !== null) {
      window.clearInterval(this.crackleTimer);
      this.crackleTimer = null;
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.35);
      } catch {
        // ignore
      }
    }
    const oldNodes = this.nodes;
    this.nodes = [];
    window.setTimeout(() => {
      for (const n of oldNodes) {
        try {
          if ('stop' in n && typeof (n as AudioBufferSourceNode).stop === 'function') {
            (n as AudioBufferSourceNode).stop();
          }
          n.disconnect();
        } catch {
          // ignore
        }
      }
    }, 380);
  }

  public setVolume(nextVol: number): void {
    this.volume = Math.max(0.02, Math.min(0.5, nextVol));
    if (this.masterGain && this.ctx && this.activePreset !== 'off') {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.linearRampToValueAtTime(this.volume, now + 0.15);
    }
  }

  public start(preset: AmbientPreset, volume = this.volume): void {
    this.volume = Math.max(0.02, Math.min(0.5, volume));
    if (preset === 'off') {
      this.stop();
      return;
    }
    if (this.activePreset === preset && this.nodes.length > 0) {
      this.setVolume(this.volume);
      return;
    }

    this.stop();
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.activePreset = preset;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(this.volume, ctx.currentTime + 0.65);
    master.connect(ctx.destination);
    this.masterGain = master;

    const created: AudioNode[] = [master];

    if (preset === 'rain') {
      // Soft late-night rain: pink noise through warm dual-shelf filter + slow breeze LFO
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'pink', 5);
      src.loop = true;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 1850;

      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 240;

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.12;
      lfoGain.gain.value = 320;
      lfo.connect(lfoGain);
      lfoGain.connect(lowpass.frequency);

      src.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(master);
      src.start();
      lfo.start();
      created.push(src, lowpass, highpass, lfo, lfoGain);
    } else if (preset === 'library') {
      // Cozy quiet room air + occasional gentle page-turn whisper
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown', 5);
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;

      const roomGain = ctx.createGain();
      roomGain.gain.value = 0.72;

      src.connect(filter);
      filter.connect(roomGain);
      roomGain.connect(master);
      src.start();
      created.push(src, filter, roomGain);

      // Soft periodic paper rustle
      this.crackleTimer = window.setInterval(() => {
        if (!this.ctx || !this.masterGain || this.activePreset !== 'library') return;
        if (Math.random() > 0.45) return;
        const t = this.ctx.currentTime;
        const rustleBuf = this.createNoiseBuffer(this.ctx, 'pink', 0.45);
        const rSrc = this.ctx.createBufferSource();
        rSrc.buffer = rustleBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2200 + Math.random() * 800;
        bp.Q.value = 1.6;
        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.24, t + 0.12);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
        rSrc.connect(bp);
        bp.connect(env);
        env.connect(this.masterGain);
        rSrc.start(t);
        rSrc.stop(t + 0.44);
      }, 3800);
    } else if (preset === 'fireplace') {
      // Warm fireplace low rumble + soft wood crackles
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown', 4);
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;

      src.connect(lp);
      lp.connect(master);
      src.start();
      created.push(src, lp);

      this.crackleTimer = window.setInterval(() => {
        if (!this.ctx || !this.masterGain || this.activePreset !== 'fireplace') return;
        if (Math.random() > 0.55) return;
        const t = this.ctx.currentTime;
        const buf = this.createNoiseBuffer(this.ctx, 'pink', 0.06);
        const pop = this.ctx.createBufferSource();
        pop.buffer = buf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2600 + Math.random() * 2000;
        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(0.32 * Math.random() + 0.1, t + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        pop.connect(hp);
        hp.connect(env);
        env.connect(this.masterGain);
        pop.start(t);
        pop.stop(t + 0.055);
      }, 650);
    }

    this.nodes = created;
  }
}

export const ambientAudio = new AmbientAudioEngine();
