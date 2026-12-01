/**
 * Procedural Web Audio API sound engine for REDLINE // SHIFT.
 * Zero external audio files required — 100% deterministic in browser.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private muted = false;
  private started = false;
  private musicTimer = 0;
  private stepIndex = 0;
  private currentGear = 1;
  private isPlaying = false;

  // Synthwave bass + arp notes (D minor / Outrun feel)
  private readonly bassNotes = [73.42, 73.42, 87.31, 73.42, 65.41, 65.41, 58.27, 65.41]; // D2, F2, C2, Bb1
  private readonly arpNotes = [
    293.66, 349.23, 440.0, 523.25, 587.33, 523.25, 440.0, 349.23,
    261.63, 329.63, 392.0, 493.88, 523.25, 493.88, 392.0, 329.63,
  ];

  public init(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.42;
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
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public update(dt: number, playing: boolean, gear: number, rpm: number, isOverheating: boolean): void {
    this.isPlaying = playing;
    this.currentGear = gear;

    if (!this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain) {
      return;
    }

    const now = this.ctx.currentTime;
    if (playing) {
      const baseFreq = 46 + gear * 11 + rpm * (95 + gear * 14);
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.03);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.03);
      this.engineFilter.frequency.setTargetAtTime(240 + rpm * 1500 + gear * 140, now, 0.04);
      this.engineGain.gain.setTargetAtTime(0.11 + rpm * 0.06, now, 0.05);

      // Subtle overheat alarm tick
      if (isOverheating && Math.floor(now * 8) !== Math.floor((now - dt) * 8)) {
        this.playTone(980, 0.04, 'square', 0.05, 840);
      }

      // Adaptive 124 BPM 16th-note synthwave pulse
      const stepDuration = 60 / 124 / 4; // ~0.121s
      this.musicTimer += dt;
      if (this.musicTimer >= stepDuration) {
        this.musicTimer -= stepDuration;
        this.triggerMusicStep(this.stepIndex);
        this.stepIndex = (this.stepIndex + 1) % 32;
      }
    } else {
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.12);
    }
  }

  private triggerMusicStep(step: number): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.isPlaying) return;

    // 4-on-the-floor kick
    if (step % 4 === 0) {
      this.playKick();
    }
    // Gated synth snare on 4 and 12 (beats 2 and 4)
    if (step % 8 === 4 && this.currentGear >= 2) {
      this.playSnare();
    }
    // Driving 8th-note synth bass
    if (step % 2 === 0) {
      const bassFreq = this.bassNotes[Math.floor(step / 4) % this.bassNotes.length];
      this.playTone(bassFreq, 0.14, 'sawtooth', 0.09, bassFreq * 0.99);
    }
    // High-energy arpeggio unlocks at Gear 3+
    if (this.currentGear >= 3) {
      const arpFreq = this.arpNotes[step % this.arpNotes.length];
      const octaveBoost = this.currentGear >= 5 && step % 4 === 0 ? 2 : 1;
      this.playTone(arpFreq * octaveBoost, 0.09, 'triangle', 0.065);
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

  public playPerfectUpshift(gear: number): void {
    const root = 330 + gear * 55;
    this.playTone(root, 0.16, 'triangle', 0.22, root * 1.5);
    this.playTone(root * 1.5, 0.22, 'sine', 0.16, root * 2.0);
    // Turbo flutter chirp
    this.playTone(1400, 0.07, 'sine', 0.09, 650);
  }

  public playEarlyShift(): void {
    this.playTone(220, 0.08, 'triangle', 0.12, 180);
  }

  public playDownshift(): void {
    // Punchy heel-toe rev-match bark
    this.playTone(320, 0.12, 'sawtooth', 0.16, 150);
    this.playTone(180, 0.15, 'triangle', 0.14, 290);
  }

  public playGateSuccess(overdrive: boolean): void {
    if (overdrive) {
      this.playTone(523.25, 0.18, 'triangle', 0.2);
      setTimeout(() => this.playTone(659.25, 0.18, 'triangle', 0.2), 55);
      setTimeout(() => this.playTone(783.99, 0.26, 'sine', 0.22), 110);
    } else {
      this.playTone(440, 0.12, 'sine', 0.16, 587.33);
      setTimeout(() => this.playTone(587.33, 0.18, 'triangle', 0.16), 60);
    }
  }

  public playDamage(): void {
    this.playTone(160, 0.32, 'sawtooth', 0.26, 42);
    this.playTone(115, 0.36, 'square', 0.18, 34);
  }

  public playSectorShift(): void {
    const notes = [293.66, 440, 587.33, 880];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.25, 'triangle', 0.14), idx * 65);
    });
  }
}
