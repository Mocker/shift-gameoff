import { SoundEngine } from './audio';
import { HighwayScene } from './scene';
import {
  ActiveGate,
  CalloutEvent,
  GamePhase,
  GEARS,
  HudSnapshot,
  MAX_SHIELDS,
  PHASE_DURATION_SEC,
  REDLINE_MAX,
  REDLINE_MIN,
  RunGrade,
  SECTORS,
  ZONE_DURATION_SEC,
} from './types';

const BEST_SCORE_KEY = 'redline_shift_best_v1';

export class RedlineGame {
  private readonly scene: HighwayScene;
  private readonly audio: SoundEngine;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;

  private phase: GamePhase = 'title';
  private countdownTimer = 0;
  private lastCountdownStep = -1;

  private gear = 1;
  private rpm = 0.24;
  private speedKmh = 95;
  private heat = 0;
  private shields = MAX_SHIELDS;
  private score = 0;
  private bestScore = 0;
  private combo = 1;
  private maxCombo = 1;
  private distanceKm = 0;
  private topSpeedKmh = 95;
  private perfectShifts = 0;
  private overtakes = 0;
  private sectorIndex = 0;

  // V2 Hyper-Phase & Rival state
  private phaseCharge = 0; // 0..1
  private phaseActive = false;
  private phaseRemaining = 0;
  private rivalGapMeters = 48;
  private rivalSpeedKmh = 210;

  private elapsed = 0;
  private runTime = 0;
  private gameOverCooldown = 0;
  private hitStopTimer = 0;
  private boostPulse = 0;
  private driftPulse = 0;
  private damageFlash = 0;
  private glitchFlash = 0;
  private leftShiftFlash = 0;
  private rightShiftFlash = 0;
  private curveTarget = 0;
  private curveTimer = 0;

  private lastLeftShiftMs = -1000;
  private lastRightShiftMs = -1000;
  // State before the last shift made with a full PHASE bar, so the first key of an L+R chord can be undone
  private preChordShift: {
    gear: number;
    rpm: number;
    heat: number;
    combo: number;
    maxCombo: number;
    perfectShifts: number;
    score: number;
  } | null = null;

  private gates: ActiveGate[] = [];
  private nextGateId = 1;
  private spawnTimer = 5.0;
  private gateCycle = 0;

  private calloutId = 1;
  private lastCallout: CalloutEvent | null = null;
  private lastFrameTime = performance.now();

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.scene = new HighwayScene(canvas);
    this.audio = new SoundEngine();
    this.onHudUpdate = onHudUpdate;

    try {
      const saved = localStorage.getItem(BEST_SCORE_KEY);
      if (saved) this.bestScore = parseInt(saved, 10) || 0;
    } catch {
      // Ignore storage errors in sandboxed iframes
    }

    this.bindInputs();
    this.emitHud();
    requestAnimationFrame(this.loop);
  }

  private bindInputs(): void {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;

      if (e.code === 'KeyM') {
        this.toggleMute();
        return;
      }

      const isRightShift = e.code === 'ShiftRight' || e.code === 'ArrowRight' || e.code === 'KeyD';
      const isLeftShift = e.code === 'ShiftLeft' || e.code === 'ArrowLeft' || e.code === 'KeyA';
      const isLaunch = e.code === 'Space' || e.code === 'Enter';

      if (isRightShift || isLeftShift || isLaunch) {
        e.preventDefault();
      }

      if (this.phase === 'title') {
        if (isRightShift || isLeftShift || isLaunch) {
          this.startGame();
        }
        return;
      }

      if (this.phase === 'gameover') {
        if (this.gameOverCooldown <= 0 && (isRightShift || isLeftShift || isLaunch)) {
          this.startGame();
        }
        return;
      }

      if (isRightShift) {
        this.upshift();
      } else if (isLeftShift) {
        this.downshift();
      }
    });
  }

  public startGame(): void {
    this.audio.init();
    this.phase = 'countdown';
    this.countdownTimer = 2.4;
    this.lastCountdownStep = 4;

    this.gear = 1;
    this.rpm = 0.25;
    this.speedKmh = 0;
    this.heat = 0;
    this.shields = MAX_SHIELDS;
    this.score = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.distanceKm = 0;
    this.topSpeedKmh = 95;
    this.perfectShifts = 0;
    this.overtakes = 0;
    this.sectorIndex = 0;

    this.phaseCharge = 0;
    this.phaseActive = false;
    this.phaseRemaining = 0;
    this.rivalGapMeters = 48;
    this.rivalSpeedKmh = 210;

    this.runTime = 0;
    this.hitStopTimer = 0;
    this.boostPulse = 0;
    this.driftPulse = 0;
    this.damageFlash = 0;
    this.glitchFlash = 0;
    this.curveTarget = 0;
    this.curveTimer = 2.5;
    this.gates = [];
    this.spawnTimer = 4.5;
    this.gateCycle = 0;
    this.lastCallout = null;

    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.init();
    this.audio.toggleMute();
    this.emitHud();
  }

  public triggerPhaseShift(): void {
    if (this.phase !== 'playing') return;
    if (this.phaseActive || this.phaseCharge < 1.0) return;

    this.phaseActive = true;
    this.phaseRemaining = PHASE_DURATION_SEC;
    this.phaseCharge = 0;
    this.heat = 0;
    this.boostPulse = 1.0;
    this.glitchFlash = 1.0;
    this.hitStopTimer = 0.045;
    this.scene.triggerShake(0.6);
    this.scene.spawnBurst(0xffe600, 28, 12);
    this.scene.spawnBurst(0x00f0ff, 18, 10);
    this.audio.playPhaseShift();
    this.pushCallout('HYPER-PHASE!', '2X SCORE  •  INVINCIBLE  •  HEAT 0%', 'phase');
  }

  private checkChordPhase(side: 'left' | 'right'): boolean {
    const now = performance.now();
    if (side === 'left') {
      this.lastLeftShiftMs = now;
      if (now - this.lastRightShiftMs <= 170 && this.phaseCharge >= 1.0 && !this.phaseActive) {
        this.undoChordFirstShift();
        this.triggerPhaseShift();
        return true;
      }
    } else {
      this.lastRightShiftMs = now;
      if (now - this.lastLeftShiftMs <= 170 && this.phaseCharge >= 1.0 && !this.phaseActive) {
        this.undoChordFirstShift();
        this.triggerPhaseShift();
        return true;
      }
    }
    this.preChordShift =
      this.phaseCharge >= 1.0 && !this.phaseActive
        ? {
            gear: this.gear,
            rpm: this.rpm,
            heat: this.heat,
            combo: this.combo,
            maxCombo: this.maxCombo,
            perfectShifts: this.perfectShifts,
            score: this.score,
          }
        : null;
    return false;
  }

  private undoChordFirstShift(): void {
    const prev = this.preChordShift;
    if (!prev) return;
    this.preChordShift = null;
    this.gear = prev.gear;
    this.rpm = prev.rpm;
    this.heat = prev.heat;
    this.combo = prev.combo;
    this.maxCombo = prev.maxCombo;
    this.perfectShifts = prev.perfectShifts;
    this.score = prev.score;
  }

  private addPhaseCharge(amount: number): void {
    if (this.phaseActive) return;
    const prev = this.phaseCharge;
    this.phaseCharge = Math.min(1.0, this.phaseCharge + amount);
    if (prev < 1.0 && this.phaseCharge >= 1.0) {
      this.pushCallout('PHASE READY!', 'HIT L+R SHIFT TOGETHER!', 'phase');
    }
  }

  private beginRaceFromCountdown(hyperLaunch: boolean): void {
    this.phase = 'playing';
    if (hyperLaunch) {
      this.gear = 2;
      this.rpm = 0.35;
      this.speedKmh = 165;
      this.combo = 2;
      this.maxCombo = 2;
      this.perfectShifts += 1;
      this.score += 500;
      this.addPhaseCharge(0.25);
      this.boostPulse = 1.0;
      this.glitchFlash = 0.55;
      this.scene.triggerShake(0.42);
      this.scene.spawnBurst(0xffe600, 24, 10);
      this.audio.playPerfectUpshift(3);
      this.pushCallout('HYPER LAUNCH!', '+500  •  INSTANT GEAR 2  •  x2 COMBO', 'perfect');
    } else {
      this.gear = 1;
      this.rpm = 0.28;
      this.speedKmh = 95;
      this.boostPulse = 0.45;
      this.audio.playCountdownBeep(true);
      this.scene.spawnBurst(0x00f0ff, 12, 6);
      this.pushCallout('GO! SHIFT!', 'HIT R-SHIFT IN THE GOLD REDLINE ZONE', 'good');
    }
  }

  public upshift(): void {
    if (this.phase === 'title' || (this.phase === 'gameover' && this.gameOverCooldown <= 0)) {
      this.startGame();
      return;
    }

    this.audio.init();
    this.rightShiftFlash = 1.0;

    // Starting grid rev / Hyper Launch!
    if (this.phase === 'countdown') {
      if (this.countdownTimer <= 0.62 && this.rpm >= REDLINE_MIN && this.rpm <= 0.98) {
        this.beginRaceFromCountdown(true);
      } else {
        this.rpm = Math.min(0.95, this.rpm + 0.22);
        this.scene.spawnBurst(0x00f0ff, 6, 4);
        this.audio.playEarlyShift();
      }
      return;
    }

    if (this.phase !== 'playing') return;
    if (this.checkChordPhase('right')) return;

    const inSweetSpot = this.rpm >= REDLINE_MIN && this.rpm <= REDLINE_MAX;
    const isLate = this.rpm > REDLINE_MAX;
    const phaseMult = this.phaseActive ? 2 : 1;

    if (this.gear < 6) {
      if (inSweetSpot) {
        this.gear += 1;
        this.rpm = 0.27;
        this.combo += 1;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.perfectShifts += 1;
        const pts = 250 * this.combo * phaseMult;
        this.score += pts;
        this.heat = Math.max(0, this.heat - 0.14);
        this.addPhaseCharge(0.22);
        this.boostPulse = 1.0;
        this.scene.triggerShake(0.26);
        this.scene.spawnBurst(0x00f0ff, 14, 7);
        this.audio.playPerfectUpshift(this.gear);
        this.pushCallout('PERFECT SHIFT!', `+${pts}  •  x${this.combo} COMBO`, 'perfect');
      } else if (isLate) {
        this.gear += 1;
        this.rpm = 0.34;
        this.score += 100 * this.combo * phaseMult;
        this.boostPulse = 0.45;
        this.audio.playPerfectUpshift(this.gear);
        this.pushCallout('LATE SHIFT', `GEAR ${this.gear}`, 'good');
      } else {
        this.gear += 1;
        this.rpm = 0.16;
        if (this.rpm < 0.45 && this.combo > 1) {
          this.combo = 1;
        }
        this.audio.playEarlyShift();
        this.pushCallout('EARLY SHIFT', 'WAIT FOR GOLD REDLINE', 'warn');
      }
    } else {
      // Gear 6 Overdrive Surge
      if (inSweetSpot) {
        this.rpm = 0.52;
        this.combo += 1;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.perfectShifts += 1;
        const pts = 350 * this.combo * phaseMult;
        this.score += pts;
        this.heat = this.phaseActive ? 0 : Math.min(0.95, this.heat + 0.18);
        this.addPhaseCharge(0.2);
        this.boostPulse = 1.0;
        this.scene.triggerShake(0.35);
        this.scene.spawnBurst(0xffe600, 18, 9);
        this.audio.playPerfectUpshift(7);
        this.pushCallout('OVERDRIVE SURGE!', `+${pts}  •  WATCH HEAT`, 'perfect');
      } else {
        this.audio.playEarlyShift();
      }
    }
  }

  public downshift(): void {
    if (this.phase === 'title' || (this.phase === 'gameover' && this.gameOverCooldown <= 0)) {
      this.startGame();
      return;
    }
    if (this.phase !== 'playing') return;

    this.audio.init();
    this.leftShiftFlash = 1.0;
    if (this.checkChordPhase('left')) return;

    if (this.gear > 1) {
      this.gear -= 1;
      this.rpm = Math.min(0.72, this.rpm + 0.22);
      this.heat = Math.max(0, this.heat - 0.32);
      this.driftPulse = 0.78;
      this.audio.playDownshift();
      this.scene.spawnBurst(0xffae00, 8, 5);

      const upcoming = this.getNextUnresolvedGate();
      if (upcoming && upcoming.kind === 'downshift' && upcoming.z < 165 && this.gear <= upcoming.targetGear) {
        this.pushCallout('DRIFT LOCKED!', `GEAR ${this.gear} SAFE FOR GATE`, 'good');
      } else {
        this.pushCallout(`DOWNSHIFT → G${this.gear}`, 'HEAT VENTED', 'good');
      }
    } else {
      this.audio.playEarlyShift();
    }
  }

  private pushCallout(text: string, subtext: string | undefined, tone: CalloutEvent['tone']): void {
    this.lastCallout = {
      id: this.calloutId++,
      text,
      subtext,
      tone,
    };
  }

  private getNextUnresolvedGate(): ActiveGate | null {
    let best: ActiveGate | null = null;
    for (const g of this.gates) {
      if (!g.resolved && g.z > 0) {
        if (!best || g.z < best.z) best = g;
      }
    }
    return best;
  }

  private spawnNextGate(): void {
    this.gateCycle += 1;
    let kind: ActiveGate['kind'];
    let targetGear = 3;
    let curveDir = 0;

    if (this.heat > 0.55 && this.gateCycle % 2 === 1) {
      kind = 'coolant';
      targetGear = 0;
    } else if (this.gateCycle % 2 === 1) {
      kind = 'overdrive';
      targetGear = Math.min(5, 4 + Math.floor(this.sectorIndex / 2));
      curveDir = (Math.random() - 0.5) * 0.4;
    } else {
      kind = 'downshift';
      targetGear = this.sectorIndex >= 2 && Math.random() < 0.45 ? 2 : 3;
      curveDir = Math.random() < 0.5 ? -1 : 1;
    }

    this.gates.push({
      id: this.nextGateId++,
      kind,
      z: 255,
      targetGear,
      curveDir,
      resolved: false,
    });
  }

  private applyDamage(reason: string, sub: string): void {
    this.shields -= 1;
    this.combo = 1;
    this.damageFlash = 1.0;
    this.glitchFlash = 1.0;
    this.hitStopTimer = 0.055;
    this.scene.triggerShake(1.1);
    this.scene.spawnBurst(0xff1e40, 24, 12);
    this.audio.playDamage();
    this.pushCallout(reason, sub, 'danger');

    if (this.shields <= 0) {
      this.endRun();
    }
  }

  private computeGrade(): RunGrade {
    const s = Math.floor(this.score);
    if (s >= 35000 || (s >= 25000 && this.overtakes >= 3)) return 'S+';
    if (s >= 20000) return 'S';
    if (s >= 10000) return 'A';
    if (s >= 4500) return 'B';
    return 'C';
  }

  private endRun(): void {
    this.phase = 'gameover';
    this.phaseActive = false;
    this.gameOverCooldown = 0.65;
    if (this.score > this.bestScore) {
      this.bestScore = Math.floor(this.score);
      try {
        localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
      } catch {
        // ignore
      }
    }
    this.emitHud();
  }

  private loop = (now: number): void => {
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsed += rawDt;

    // Micro hit-stop freeze for arcade impact punch!
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - rawDt);
      this.glitchFlash = Math.max(0, this.glitchFlash - rawDt * 2.4);
      this.emitHud();
      requestAnimationFrame(this.loop);
      return;
    }

    const dt = rawDt;
    this.boostPulse = Math.max(0, this.boostPulse - dt * 1.9);
    this.driftPulse = Math.max(0, this.driftPulse - dt * 1.6);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
    this.glitchFlash = Math.max(0, this.glitchFlash - dt * 3.2);
    this.leftShiftFlash = Math.max(0, this.leftShiftFlash - dt * 4.5);
    this.rightShiftFlash = Math.max(0, this.rightShiftFlash - dt * 4.5);

    if (this.phase === 'gameover') {
      this.gameOverCooldown = Math.max(0, this.gameOverCooldown - dt);
    }

    if (this.phase === 'countdown') {
      this.updateCountdown(dt);
    } else if (this.phase === 'playing') {
      this.updateSimulation(dt);
    } else {
      this.curveTarget = Math.sin(this.elapsed * 0.45) * 0.45;
      this.audio.update(dt, false, false, this.gear, this.rpm, false, this.sectorIndex, false);
    }

    this.scene.update({
      dt,
      elapsed: this.elapsed,
      speedKmh: this.speedKmh,
      gear: this.gear,
      rpm: this.rpm,
      heat: this.heat,
      curveTarget: this.curveTarget,
      boostPulse: this.boostPulse,
      driftPulse: this.driftPulse,
      damageFlash: this.damageFlash,
      phaseActive: this.phaseActive,
      rivalGapMeters: this.rivalGapMeters,
      sectorIndex: this.sectorIndex,
      gates: this.gates,
      playing: this.phase === 'playing',
      countdown: this.phase === 'countdown',
    });

    this.emitHud();
    requestAnimationFrame(this.loop);
  };

  private updateCountdown(dt: number): void {
    this.countdownTimer -= dt;
    // Oscillate RPM smoothly across the redline sweet spot so players can nail HYPER LAUNCH!
    this.rpm = 0.56 + 0.36 * Math.sin(this.elapsed * 5.2);
    this.curveTarget = 0;

    const step = this.countdownTimer > 1.75 ? 3 : this.countdownTimer > 1.1 ? 2 : this.countdownTimer > 0.52 ? 1 : 0;
    if (step !== this.lastCountdownStep) {
      this.lastCountdownStep = step;
      this.audio.playCountdownBeep(step === 0);
    }

    this.audio.update(dt, true, false, 1, this.rpm, false, 0, false);

    if (this.countdownTimer <= 0) {
      this.beginRaceFromCountdown(false);
    }
  }

  private updateSimulation(dt: number): void {
    this.runTime += dt;

    // Hyper-Phase countdown
    if (this.phaseActive) {
      this.phaseRemaining -= dt;
      this.heat = 0;
      if (this.phaseRemaining <= 0) {
        this.phaseActive = false;
        this.phaseRemaining = 0;
        this.glitchFlash = 0.5;
      }
    }

    // Zone progression every ZONE_DURATION_SEC (~40s per zone -> ~4-minute full 6-zone road trip!)
    const nextSector = Math.floor(this.runTime / ZONE_DURATION_SEC);
    if (nextSector > this.sectorIndex) {
      this.sectorIndex = nextSector;
      const sectorName = SECTORS[this.sectorIndex % SECTORS.length].name;
      let sub = sectorName;
      if (this.shields < MAX_SHIELDS) {
        this.shields += 1;
        sub = `${sectorName}  •  +1 SHIELD REPAIRED`;
      }
      this.pushCallout('ZONE SHIFT!', sub, 'sector');
      this.audio.playSectorShift();
      this.scene.spawnBurst(0xc84bff, 22, 11);
    }

    const spec = GEARS[this.gear - 1];
    const paceMult = 1 + Math.min(0.45, this.sectorIndex * 0.065);
    this.rpm = Math.min(1.0, this.rpm + spec.rpmRate * paceMult * dt);

    // Compute smooth live speed
    const phaseBonus = this.phaseActive ? 45 : 0;
    const targetSpeed = spec.minKmh + (spec.maxKmh - spec.minKmh) * this.rpm + this.boostPulse * 34 + phaseBonus;
    this.speedKmh += (targetSpeed - this.speedKmh) * Math.min(1, dt * 6.5);
    this.topSpeedKmh = Math.max(this.topSpeedKmh, this.speedKmh);

    // Distance & passive speed score
    const distDeltaKm = (this.speedKmh / 3600) * dt;
    this.distanceKm += distDeltaKm;
    this.score += this.speedKmh * 0.08 * this.combo * (this.phaseActive ? 2 : 1) * dt;

    // Rival Ghost Car ("THE PHANTOM") pursuit!
    this.rivalSpeedKmh = 215 + this.sectorIndex * 26 + this.overtakes * 16;
    const relSpeedMps = (this.rivalSpeedKmh - this.speedKmh) / 3.6;
    this.rivalGapMeters = Math.min(180, this.rivalGapMeters + relSpeedMps * dt * 0.65);

    if (this.rivalGapMeters <= 0) {
      this.overtakes += 1;
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      const pts = 1000 * this.combo * (this.phaseActive ? 2 : 1);
      this.score += pts;
      this.addPhaseCharge(0.28);
      this.hitStopTimer = 0.045;
      this.glitchFlash = 0.6;
      this.scene.triggerShake(0.45);
      this.scene.spawnBurst(0xffe600, 26, 11);
      this.audio.playOvertake();
      this.pushCallout('PHANTOM OVERTAKEN!', `+${pts}  •  NEXT RIVAL INCOMING`, 'perfect');
      this.rivalGapMeters = 95;
    }

    // Engine overheat logic (disabled during Hyper-Phase, gentler ramp for longer runs)
    if (!this.phaseActive && this.rpm >= 0.965) {
      this.heat = Math.min(1.0, this.heat + dt * 0.28);
      if (this.heat >= 1.0) {
        this.heat = 0.15;
        this.gear = Math.max(1, this.gear - 2);
        this.rpm = 0.28;
        this.applyDamage('OVERHEAT BLOWOUT!', 'SHIFT BEFORE REDLINE MAXES OUT');
        return;
      }
    } else {
      this.heat = Math.max(0, this.heat - dt * 0.2);
    }

    // Spawn gates at readable rhythmic intervals
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnNextGate();
      this.spawnTimer = Math.max(4.1, 6.0 - this.sectorIndex * 0.28);
    }

    // Advance & resolve gates
    const worldSpeed = this.speedKmh * 0.24;
    let activeCurve = 0;

    for (let i = this.gates.length - 1; i >= 0; i--) {
      const g = this.gates[i];
      g.z -= worldSpeed * dt;

      if (!g.resolved && g.z < 140 && g.z > -5 && g.kind === 'downshift') {
        activeCurve = g.curveDir * 0.95;
      }

      if (!g.resolved && g.z <= 2.2) {
        g.resolved = true;
        this.resolveGate(g);
      }

      if (g.z < -24) {
        this.gates.splice(i, 1);
      }
    }

    // Gentle highway sweeping curves when not in a hairpin
    if (activeCurve !== 0) {
      this.curveTarget = activeCurve;
    } else {
      this.curveTimer -= dt;
      if (this.curveTimer <= 0) {
        this.curveTarget = (Math.random() - 0.5) * 0.9;
        this.curveTimer = 3.0 + Math.random() * 2.5;
      }
    }

    this.audio.update(
      dt,
      true,
      true,
      this.gear,
      this.rpm,
      !this.phaseActive && (this.heat > 0.65 || this.rpm > 0.96),
      this.sectorIndex,
      this.phaseActive
    );
  }

  private resolveGate(gate: ActiveGate): void {
    // During Hyper-Phase, smash cleanly through ANY gate for massive bonus!
    if (this.phaseActive) {
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      const pts = 700 * this.combo;
      this.score += pts;
      this.boostPulse = 1.0;
      this.hitStopTimer = 0.04;
      this.glitchFlash = 0.55;
      this.scene.triggerShake(0.4);
      this.scene.spawnBurst(0xffe600, 26, 12);
      this.audio.playGateSuccess(true);
      this.pushCallout('PHASE SMASH!', `+${pts}  •  UNSTOPPABLE`, 'phase');
      return;
    }

    if (gate.kind === 'downshift') {
      if (this.gear <= gate.targetGear) {
        this.combo += 1;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        const pts = 400 * this.combo;
        this.score += pts;
        this.addPhaseCharge(0.18);
        this.driftPulse = 1.0;
        this.boostPulse = 0.6;
        this.scene.spawnBurst(0x00ff88, 20, 9);
        this.audio.playGateSuccess(false);
        this.pushCallout('HEEL-TOE DRIFT!', `+${pts}  •  NOW UPSHIFT!`, 'perfect');
      } else {
        this.gear = gate.targetGear;
        this.rpm = 0.35;
        this.applyDamage('OVERSPEED IMPACT!', `DOWNSHIFT TO GEAR ≤ ${gate.targetGear}`);
      }
    } else if (gate.kind === 'overdrive') {
      if (this.gear >= gate.targetGear) {
        this.combo += 1;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        const pts = 600 * this.combo;
        this.score += pts;
        this.addPhaseCharge(0.25);
        this.boostPulse = 1.0;
        this.hitStopTimer = 0.042;
        this.glitchFlash = 0.45;
        this.scene.triggerShake(0.38);
        this.scene.spawnBurst(0xffe600, 26, 12);
        this.audio.playGateSuccess(true);

        let sub = `+${pts}  •  x${this.combo} COMBO`;
        if (this.combo % 6 === 0 && this.shields < MAX_SHIELDS) {
          this.shields += 1;
          sub = `+${pts}  •  +1 SHIELD RESTORED!`;
        }
        this.pushCallout('OVERDRIVE SMASH!', sub, 'perfect');
      } else {
        this.combo = 1;
        this.pushCallout('MISSED OVERDRIVE', `NEEDED GEAR ${gate.targetGear}+`, 'warn');
      }
    } else {
      this.heat = 0;
      const pts = 250 * this.combo;
      this.score += pts;
      this.scene.spawnBurst(0x00f0ff, 18, 9);
      this.audio.playGateSuccess(false);
      this.pushCallout('COOLANT VENTED!', `+${pts}  •  HEAT 0%`, 'good');
    }
  }

  private getCountdownText(): string | null {
    if (this.phase !== 'countdown') return null;
    if (this.countdownTimer > 1.75) return '3';
    if (this.countdownTimer > 1.1) return '2';
    if (this.countdownTimer > 0.52) return '1';
    return 'SHIFT!';
  }

  private emitHud(): void {
    const next = this.getNextUnresolvedGate();
    const nextGate =
      next && next.z < 195
        ? {
            kind: next.kind,
            targetGear: next.targetGear,
            distance: Math.round(next.z),
            satisfied:
              this.phaseActive ||
              (next.kind === 'downshift'
                ? this.gear <= next.targetGear
                : next.kind === 'overdrive'
                ? this.gear >= next.targetGear
                : true),
          }
        : null;

    this.onHudUpdate({
      phase: this.phase,
      countdownText: this.getCountdownText(),
      gear: this.gear,
      rpm: this.rpm,
      speedKmh: Math.round(this.speedKmh),
      heat: this.heat,
      shields: this.shields,
      maxShields: MAX_SHIELDS,
      score: Math.floor(this.score),
      bestScore: Math.max(this.bestScore, Math.floor(this.score)),
      combo: this.combo,
      maxCombo: this.maxCombo,
      distanceKm: this.distanceKm,
      topSpeedKmh: Math.round(this.topSpeedKmh),
      perfectShifts: this.perfectShifts,
      overtakes: this.overtakes,
      grade: this.computeGrade(),
      sectorIndex: this.sectorIndex,
      sectorName: SECTORS[this.sectorIndex % SECTORS.length].name,
      inRedline: this.rpm >= REDLINE_MIN && this.rpm <= REDLINE_MAX,
      isOverheating: !this.phaseActive && (this.heat > 0.65 || this.rpm > 0.96),
      muted: this.audio.isMuted(),
      phaseCharge: this.phaseCharge,
      phaseActive: this.phaseActive,
      phaseRemaining: this.phaseRemaining,
      rivalGapMeters: Math.round(this.rivalGapMeters),
      glitchFlash: this.glitchFlash,
      nextGate,
      lastCallout: this.lastCallout,
      leftShiftFlash: this.leftShiftFlash,
      rightShiftFlash: this.rightShiftFlash,
    });
  }
}
