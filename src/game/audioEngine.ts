export interface AudioSettings {
  muted: boolean;
  sfxVolume: number;
  ambienceVolume: number;
  musicVolume: number;
}

class ProceduralBoxingAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private settings: AudioSettings = {
    muted: false,
    sfxVolume: 0.85,
    ambienceVolume: 0.35,
    musicVolume: 0.4,
  };

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public updateSettings(patch: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...patch };
    if (this.ambienceGain && this.ctx) {
      const target = this.settings.muted ? 0 : this.settings.ambienceVolume * 0.14;
      this.ambienceGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const navActivation = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    if (navActivation && !navActivation.hasBeenActive) {
      return;
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
      this.startCrowdAmbience();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = lastOut * 2.4;
    }
    this.noiseBuffer = buffer;
  }

  private startCrowdAmbience(): void {
    if (!this.ctx || !this.noiseBuffer || this.ambienceSource) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.7;

    const gain = this.ctx.createGain();
    gain.gain.value = this.settings.muted ? 0 : this.settings.ambienceVolume * 0.14;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();

    this.ambienceSource = src;
    this.ambienceGain = gain;
  }

  private sfxGain(): number {
    return this.settings.muted ? 0 : this.settings.sfxVolume;
  }

  public playWhoosh(weight: 'light' | 'medium' | 'heavy'): void {
    const vol = this.sfxGain();
    if (!this.ctx || !this.noiseBuffer || vol <= 0.01) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFreq = weight === 'light' ? 920 : weight === 'medium' ? 640 : 420;
    const pitchJitter = 0.92 + Math.random() * 0.16;
    filter.frequency.setValueAtTime(baseFreq * pitchJitter, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + 0.14);
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    const peak = (weight === 'heavy' ? 0.24 : 0.15) * vol;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.16);
  }

  public playImpact(params: {
    weight: 'light' | 'medium' | 'heavy';
    blocked: boolean;
    counter: boolean;
  }): void {
    const vol = this.sfxGain();
    if (!this.ctx || !this.noiseBuffer || vol <= 0.01) return;
    const now = this.ctx.currentTime;

    // Low body/leather thump oscillator
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = params.blocked ? 'triangle' : 'sine';
    const startHz = params.blocked
      ? 110
      : params.weight === 'heavy'
        ? 165
        : params.weight === 'medium'
          ? 145
          : 125;
    osc.frequency.setValueAtTime(startHz * (0.94 + Math.random() * 0.12), now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (params.weight === 'heavy' ? 0.22 : 0.12));

    const amp =
      (params.blocked ? 0.22 : params.weight === 'heavy' ? 0.58 : params.weight === 'medium' ? 0.42 : 0.28) *
      vol;
    oscGain.gain.setValueAtTime(amp, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + (params.weight === 'heavy' ? 0.24 : 0.14));

    osc.connect(oscGain);
    oscGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);

    // Crisp leather slap transient
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = params.blocked ? 'lowpass' : 'bandpass';
    filter.frequency.value = params.blocked ? 420 : params.counter ? 2100 : 1250;
    filter.Q.value = 1.2;

    const nGain = this.ctx.createGain();
    const nAmp = (params.blocked ? 0.18 : params.counter ? 0.52 : 0.34) * vol;
    nGain.gain.setValueAtTime(nAmp, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + 0.11);

    // Counter ring accent
    if (params.counter && !params.blocked) {
      const ping = this.ctx.createOscillator();
      const pingGain = this.ctx.createGain();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(640, now);
      ping.frequency.exponentialRampToValueAtTime(980, now + 0.09);
      pingGain.gain.setValueAtTime(0.18 * vol, now);
      pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      ping.connect(pingGain);
      pingGain.connect(this.ctx.destination);
      ping.start(now);
      ping.stop(now + 0.15);
    }

    // Swell crowd briefly on heavy hits
    if (params.weight === 'heavy' && !params.blocked && this.ambienceGain && !this.settings.muted) {
      const base = this.settings.ambienceVolume * 0.14;
      this.ambienceGain.gain.cancelScheduledValues(now);
      this.ambienceGain.gain.setValueAtTime(base * 2.5, now + 0.05);
      this.ambienceGain.gain.exponentialRampToValueAtTime(Math.max(0.001, base), now + 1.1);
    }
  }

  public playBell(strikes = 1): void {
    const vol = this.sfxGain();
    if (!this.ctx || vol <= 0.01) return;
    const baseNow = this.ctx.currentTime;
    const partials = [784, 1568, 2110, 2945];

    for (let s = 0; s < strikes; s++) {
      const t = baseNow + s * 0.24;
      partials.forEach((freq, idx) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        const pVol = (0.22 / (idx + 1)) * vol;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(pVol, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 1.35 / (idx * 0.5 + 1));
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 1.4);
      });
    }
  }

  public playKnockdown(isKo: boolean): void {
    const vol = this.sfxGain();
    if (!this.ctx || vol <= 0.01) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isKo ? 130 : 105, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + (isKo ? 0.75 : 0.45));

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;

    gain.gain.setValueAtTime(0.45 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isKo ? 0.85 : 0.5));

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.9);

    if (isKo) {
      this.playBell(3);
    }
  }

  public playCountdownBeep(isFight: boolean): void {
    const vol = this.sfxGain();
    if (!this.ctx || vol <= 0.01) return;
    if (isFight) {
      this.playBell(1);
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    gain.gain.setValueAtTime(0.18 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playVictoryFanfare(): void {
    const vol = this.settings.muted ? 0 : Math.max(this.settings.musicVolume, this.settings.sfxVolume * 0.55);
    if (!this.ctx || vol <= 0.01) return;
    const now = this.ctx.currentTime;

    // Warm Vegas PPV championship brass chord cadence (C major triumph)
    const chords: Array<{ start: number; dur: number; freqs: number[] }> = [
      { start: 0.05, dur: 0.75, freqs: [261.63, 392.0, 523.25] },
      { start: 0.72, dur: 0.85, freqs: [293.66, 440.0, 587.33] },
      { start: 1.48, dur: 2.35, freqs: [261.63, 329.63, 392.0, 523.25] },
    ];

    for (const chord of chords) {
      const t0 = now + chord.start;
      for (const freq of chord.freqs) {
        const osc = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t0);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(980, t0);
        lp.frequency.exponentialRampToValueAtTime(1650, t0 + 0.25);
        lp.frequency.exponentialRampToValueAtTime(720, t0 + chord.dur);

        const peak = (0.065 / Math.sqrt(chord.freqs.length)) * vol;
        gain.gain.setValueAtTime(0.0008, t0);
        gain.gain.linearRampToValueAtTime(peak, t0 + 0.12);
        gain.gain.exponentialRampToValueAtTime(0.0008, t0 + chord.dur);

        osc.connect(lp);
        lp.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t0);
        osc.stop(t0 + chord.dur + 0.05);
      }
    }

    // Swell arena crowd roar for championship celebration
    if (this.ambienceGain && !this.settings.muted) {
      const base = Math.max(0.002, this.settings.ambienceVolume * 0.14);
      this.ambienceGain.gain.cancelScheduledValues(now);
      this.ambienceGain.gain.setValueAtTime(base, now);
      this.ambienceGain.gain.linearRampToValueAtTime(base * 3.1, now + 0.65);
      this.ambienceGain.gain.exponentialRampToValueAtTime(base * 1.45, now + 4.5);
    }
  }

  public playBeltPresentationChime(): void {
    const vol = this.sfxGain();
    if (!this.ctx || vol <= 0.01) return;
    const now = this.ctx.currentTime;

    // Shimmering 24K gold championship harmonic triad chime
    const notes = [880, 1318.51, 1760, 2637.02];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const peak = (0.11 / (idx * 0.45 + 1)) * vol;
      gain.gain.setValueAtTime(0.0008, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0006, t + 1.45);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 1.5);
    });
  }
}

export const boxingAudio = new ProceduralBoxingAudio();
