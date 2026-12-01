/**
 * Procedural Web Audio API sound engine for REDLINE // SHIFT (V2).
 * Features RPM-synced dual-osc engine, sector key-shifting 124 BPM synthwave
 * soundtrack (kick, snare, bass, arp, 16th hi-hats, Gear-6/Phase lead),
 * and tactile SFX.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Optional custom MP3 soundtrack (drop public/assets/soundtrack.mp3 to override procedural music)
  private customTrackLoaded = false;
  private customTrackAttempted = false;
  private customTrackSource: AudioBufferSourceNode | null = null;
  private customTrackGain: GainNode | null = null;
  private customTrackBuffer: AudioBuffer | null = null;

  private muted = false;
  private started = false;
  private musicTimer = 0;
  private stepIndex = 0;
  private currentGear = 1;
  private currentSector = 0;
  private phaseActive = false;
  private isPlaying = false;

  // Base D minor synthwave patterns
  private readonly bassNotes = [73.42, 73.42, 87.31, 73.42, 65.41, 65.41, 58.27, 65.41]; // D2, F2, C2, Bb1
  private readonly arpNotes = [
    293.66, 349.23, 440.0, 523.25, 587.33, 523.25, 440.0, 349.23,
    261.63, 329.63, 392.0, 493.88, 523.25, 493.88, 392.0, 329.63,
  ];
  private readonly leadNotes = [
    587.33, 0, 659.25, 0, 698.46, 0, 880.0, 0,
    783.99, 0, 698.46, 0, 659.25, 0, 587.33, 0,
  ];
  // Musical key shifts per sector (semitones: D -> E -> G -> A)
  private readonly sectorSemitones = [0, 2, 5, 7];

  public init(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.56;
    this.masterGain.connect(this.ctx.destination);

    // Continuous dual-oscillator engine synth
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 320;
    this.engineFilter.Q.value = 4.5;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 55;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 110.5;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.started = true;

    if (!this.customTrackAttempted) {
      this.customTrackAttempted = true;
      void this.tryLoadCustomSoundtrack();
    }
  }

  private async tryLoadCustomSoundtrack(): Promise<void> {
    if (!this.ctx || !this.masterGain) return;
    try {
      const res = await fetch('./assets/soundtrack.mp3');
      if (!res.ok) return;
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) return; // Vite SPA fallback check
      const arr = await res.arrayBuffer();
      this.customTrackBuffer = await this.ctx.decodeAudioData(arr);
      this.customTrackGain = this.ctx.createGain();
      this.customTrackGain.gain.value = 0;
      this.customTrackGain.connect(this.masterGain);
      this.customTrackLoaded = true;
      this.startCustomTrackLoop();
    } catch {
      // No custom soundtrack present — seamlessly use procedural synthwave soundtrack
    }
  }

  private startCustomTrackLoop(): void {
    if (!this.ctx || !this.customTrackBuffer || !this.customTrackGain) return;
    if (this.customTrackSource) {
      try {
        this.customTrackSource.stop();
      } catch {
        // ignore
      }
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.customTrackBuffer;
    src.loop = true;
    src.connect(this.customTrackGain);
    src.start(0);
    this.customTrackSource = src;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.56, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public update(
    dt: number,
    engineActive: boolean,
    musicActive: boolean,
    gear: number,
    rpm: number,
    isOverheating: boolean,
    sectorIndex: number,
    phaseActive: boolean
  ): void {
    this.isPlaying = musicActive;
    this.currentGear = gear;
    this.currentSector = sectorIndex;
    this.phaseActive = phaseActive;

    if (!this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain) {
      return;
    }

    const now = this.ctx.currentTime;
    if (engineActive) {
      const phasePitch = phaseActive ? 1.18 : 1.0;
      const baseFreq = (46 + gear * 11 + rpm * (95 + gear * 14)) * phasePitch;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.03);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.03);
      this.engineFilter.frequency.setTargetAtTime(240 + rpm * 1550 + gear * 140, now, 0.04);
      this.engineGain.gain.setTargetAtTime(0.055 + rpm * 0.032, now, 0.05);

      if (musicActive && isOverheating && Math.floor(now * 8) !== Math.floor((now - dt) * 8)) {
        this.playTone(980, 0.04, 'square', 0.035, 840);
      }

      if (musicActive) {
        if (this.customTrackLoaded && this.customTrackGain && this.customTrackSource) {
          this.customTrackGain.gain.setTargetAtTime(1.25, now, 0.2);
          this.customTrackSource.playbackRate.setTargetAtTime(phaseActive ? 1.055 : 1.0, now, 0.15);
        } else {
          // Adaptive 124 BPM (132 BPM during Hyper-Phase!)
          const bpm = phaseActive ? 132 : 124;
          const stepDuration = 60 / bpm / 4;
          this.musicTimer += dt;
          if (this.musicTimer >= stepDuration) {
            this.musicTimer -= stepDuration;
            this.triggerMusicStep(this.stepIndex);
            this.stepIndex = (this.stepIndex + 1) % 32;
          }
        }
      } else if (this.customTrackLoaded && this.customTrackGain) {
        this.customTrackGain.gain.setTargetAtTime(0.42, now, 0.25);
      }
    } else {
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.12);
      if (this.customTrackLoaded && this.customTrackGain) {
        this.customTrackGain.gain.setTargetAtTime(0.36, now, 0.35);
      }
    }
  }

  private transpose(freq: number): number {
    const semi = this.sectorSemitones[this.currentSector % this.sectorSemitones.length];
    return freq * Math.pow(2, semi / 12);
  }

  private triggerMusicStep(step: number): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.isPlaying) return;

    // 4-on-the-floor kick
    if (step % 4 === 0) {
      this.playKick();
    }
    // Gated synth snare on beats 2 & 4
    if (step % 8 === 4 && this.currentGear >= 2) {
      this.playSnare();
    }
    // Crisp 16th-note hi-hat groove at Gear 4+ or Hyper-Phase
    if ((this.currentGear >= 4 || this.phaseActive) && step % 2 === 1) {
      this.playHiHat(step % 4 === 3 ? 0.055 : 0.03);
    }
    // Driving 8th-note synth bass (transposed by sector!)
    if (step % 2 === 0) {
      const bassFreq = this.transpose(this.bassNotes[Math.floor(step / 4) % this.bassNotes.length]);
      this.playTone(bassFreq, 0.14, 'sawtooth', 0.09, bassFreq * 0.99);
    }
    // High-energy arpeggio unlocks at Gear 3+
    if (this.currentGear >= 3 || this.phaseActive) {
      const arpFreq = this.transpose(this.arpNotes[step % this.arpNotes.length]);
      const octaveBoost = (this.currentGear >= 5 || this.phaseActive) && step % 4 === 0 ? 2 : 1;
      this.playTone(arpFreq * octaveBoost, 0.09, 'triangle', 0.065);
    }
    // Soaring synth lead melody in Gear 6 or Hyper-Phase!
    if (this.currentGear >= 6 || this.phaseActive) {
      const leadRaw = this.leadNotes[step % this.leadNotes.length];
      if (leadRaw > 0) {
        const leadFreq = this.transpose(leadRaw) * (this.phaseActive ? 1.5 : 1);
        this.playTone(leadFreq, 0.2, 'sawtooth', 0.055, leadFreq * 1.005);
      }
    }
  }

  private playKick(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.11);
    gain.gain.setValueAtTime(0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  private playSnare(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.09);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
  }

  private playHiHat(volume: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.035);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7200;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFreq?: number
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  public playCountdownBeep(final: boolean): void {
    if (final) {
      this.playTone(587.33, 0.22, 'triangle', 0.15, 880);
      this.playTone(880, 0.28, 'sine', 0.13, 1174.66);
    } else {
      this.playTone(440, 0.11, 'triangle', 0.1, 420);
    }
  }

  public playPerfectUpshift(gear: number): void {
    const root = 330 + gear * 55;
    this.playTone(root, 0.16, 'triangle', 0.13, root * 1.5);
    this.playTone(root * 1.5, 0.22, 'sine', 0.1, root * 2.0);
    this.playTone(1400, 0.07, 'sine', 0.06, 650);
  }

  public playEarlyShift(): void {
    this.playTone(220, 0.08, 'triangle', 0.07, 180);
  }

  public playDownshift(): void {
    this.playTone(320, 0.12, 'sawtooth', 0.09, 150);
    this.playTone(180, 0.15, 'triangle', 0.08, 290);
  }

  public playPhaseShift(): void {
    this.playTone(110, 0.45, 'sawtooth', 0.14, 660);
    this.playTone(330, 0.5, 'triangle', 0.13, 1320);
    setTimeout(() => this.playTone(880, 0.35, 'sine', 0.11, 1760), 90);
  }

  public playOvertake(): void {
    this.playTone(440, 0.15, 'triangle', 0.12, 659.25);
    setTimeout(() => this.playTone(659.25, 0.2, 'triangle', 0.13, 987.77), 70);
    setTimeout(() => this.playTone(987.77, 0.28, 'sine', 0.12, 1318.5), 140);
  }

  public playGateSuccess(overdrive: boolean): void {
    if (overdrive) {
      this.playTone(523.25, 0.18, 'triangle', 0.12);
      setTimeout(() => this.playTone(659.25, 0.18, 'triangle', 0.12), 55);
      setTimeout(() => this.playTone(783.99, 0.26, 'sine', 0.14), 110);
    } else {
      this.playTone(440, 0.12, 'sine', 0.1, 587.33);
      setTimeout(() => this.playTone(587.33, 0.18, 'triangle', 0.1), 60);
    }
  }

  public playDamage(): void {
    this.playTone(160, 0.32, 'sawtooth', 0.16, 42);
    this.playTone(115, 0.36, 'square', 0.11, 34);
  }

  public playSectorShift(): void {
    const notes = [293.66, 440, 587.33, 880];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.25, 'triangle', 0.09), idx * 65);
    });
  }
}
