import { SoundEngine } from './audio';
import { HighwayScene } from './scene';
import {
  ActiveGate,
  CalloutEvent,
  GamePhase,
  GEARS,
  HudSnapshot,
  MAX_SHIELDS,
  REDLINE_MAX,
  REDLINE_MIN,
  SECTORS,
} from './types';

const BEST_SCORE_KEY = 'redline_shift_best_v1';

export class RedlineGame {
  private readonly scene: HighwayScene;
  private readonly audio: SoundEngine;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;

  private phase: GamePhase = 'title';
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
  private sectorIndex = 0;

  private elapsed = 0;
  private runTime = 0;
  private gameOverCooldown = 0;
  private boostPulse = 0;
  private driftPulse = 0;
  private damageFlash = 0;
  private leftShiftFlash = 0;
  private rightShiftFlash = 0;
  private curveTarget = 0;
  private curveTimer = 0;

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
    this.phase = 'playing';
    this.gear = 1;
    this.rpm = 0.25;
    this.speedKmh = 95;
    this.heat = 0;
    this.shields = MAX_SHIELDS;
    this.score = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.distanceKm = 0;
    this.topSpeedKmh = 95;
    this.perfectShifts = 0;
    this.sectorIndex = 0;
    this.runTime = 0;
    this.boostPulse = 0.5;
    this.driftPulse = 0;
    this.damageFlash = 0;
    this.curveTarget = 0;
    this.curveTimer = 2.5;
    this.gates = [];
    this.spawnTimer = 4.6;
    this.gateCycle = 0;

    this.pushCallout('LAUNCH!', 'TAP R-SHIFT IN THE GOLD REDLINE ZONE', 'good');
    this.audio.playPerfectUpshift(1);
    this.scene.spawnBurst(0x00f0ff, 14, 7);
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.init();
    this.audio.toggleMute();
    this.emitHud();
  }

  public upshift(): void {
    if (this.phase !== 'playing') {
      if (this.phase === 'title' || (this.phase === 'gameover' && this.gameOverCooldown <= 0)) {
        this.startGame();
      }
      return;
    }

    this.audio.init();
    this.rightShiftFlash = 1.0;

    const inSweetSpot = this.rpm >= REDLINE_MIN && this.rpm <= REDLINE_MAX;
    const isLate = this.rpm > REDLINE_MAX;

    if (this.gear < 6) {
      if (inSweetSpot) {
        this.gear += 1;
        this.rpm = 0.27;
        this.combo += 1;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.perfectShifts += 1;
        const pts = 250 * this.combo;
        this.score += pts;
        this.heat = Math.max(0, this.heat - 0.14);
        this.boostPulse = 1.0;
        this.scene.triggerShake(0.26);
        this.scene.spawnBurst(0x00f0ff, 14, 7);
        this.audio.playPerfectUpshift(this.gear);
        this.pushCallout('PERFECT SHIFT!', `+${pts}  •  x${this.combo} COMBO`, 'perfect');
      } else if (isLate) {
        this.gear += 1;
        this.rpm = 0.34;
        this.score += 100 * this.combo;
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
        const pts = 350 * this.combo;
        this.score += pts;
        this.heat = Math.min(0.95, this.heat + 0.18);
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
    if (this.phase !== 'playing') {
      if (this.phase === 'title' || (this.phase === 'gameover' && this.gameOverCooldown <= 0)) {
        this.startGame();
      }
      return;
    }

    this.audio.init();
    this.leftShiftFlash = 1.0;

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
      z: 235,
      targetGear,
      curveDir,
      resolved: false,
    });
  }

  private applyDamage(reason: string, sub: string): void {
    this.shields -= 1;
    this.combo = 1;
    this.damageFlash = 1.0;
    this.scene.triggerShake(1.1);
    this.scene.spawnBurst(0xff1e40, 24, 12);
    this.audio.playDamage();
    this.pushCallout(reason, sub, 'danger');

    if (this.shields <= 0) {
      this.endRun();
    }
  }

  private endRun(): void {
    this.phase = 'gameover';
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
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsed += dt;

    this.boostPulse = Math.max(0, this.boostPulse - dt * 1.9);
    this.driftPulse = Math.max(0, this.driftPulse - dt * 1.6);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
    this.leftShiftFlash = Math.max(0, this.leftShiftFlash - dt * 4.5);
    this.rightShiftFlash = Math.max(0, this.rightShiftFlash - dt * 4.5);

    if (this.phase === 'gameover') {
      this.gameOverCooldown = Math.max(0, this.gameOverCooldown - dt);
    }

    if (this.phase === 'playing') {
      this.updateSimulation(dt);
    } else {
      // Gentle attract-mode cruise curve on title/gameover
      this.curveTarget = Math.sin(this.elapsed * 0.45) * 0.45;
      this.audio.update(dt, false, this.gear, this.rpm, false);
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
      sectorIndex: this.sectorIndex,
      gates: this.gates,
      playing: this.phase === 'playing',
    });

    this.emitHud();
    requestAnimationFrame(this.loop);
  };

  private updateSimulation(dt: number): void {
    this.runTime += dt;

    // Sector progression every 25 seconds
    const nextSector = Math.floor(this.runTime / 25);
    if (nextSector > this.sectorIndex) {
      this.sectorIndex = nextSector;
      const sectorName = SECTORS[this.sectorIndex % SECTORS.length].name;
      this.pushCallout('SECTOR SHIFT!', sectorName, 'sector');
      this.audio.playSectorShift();
      this.scene.spawnBurst(0xc84bff, 22, 11);
    }

    const spec = GEARS[this.gear - 1];
    const paceMult = 1 + Math.min(0.45, this.sectorIndex * 0.08);
    this.rpm = Math.min(1.0, this.rpm + spec.rpmRate * paceMult * dt);

    // Compute smooth live speed
    const targetSpeed = spec.minKmh + (spec.maxKmh - spec.minKmh) * this.rpm + this.boostPulse * 34;
    this.speedKmh += (targetSpeed - this.speedKmh) * Math.min(1, dt * 6.5);
    this.topSpeedKmh = Math.max(this.topSpeedKmh, this.speedKmh);

    // Distance & passive speed score
    const distDeltaKm = (this.speedKmh / 3600) * dt;
    this.distanceKm += distDeltaKm;
    this.score += this.speedKmh * 0.08 * this.combo * dt;

    // Engine overheat logic
    if (this.rpm >= 0.965) {
      this.heat = Math.min(1.0, this.heat + dt * 0.42);
      if (this.heat >= 1.0) {
        this.heat = 0.15;
        this.gear = Math.max(1, this.gear - 2);
        this.rpm = 0.28;
        this.applyDamage('OVERHEAT BLOWOUT!', 'SHIFT BEFORE REDLINE MAXES OUT');
        return;
      }
    } else {
      this.heat = Math.max(0, this.heat - dt * 0.16);
    }

    // Spawn gates at readable rhythmic intervals
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnNextGate();
      this.spawnTimer = Math.max(3.6, 5.4 - this.sectorIndex * 0.35);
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

    this.audio.update(dt, true, this.gear, this.rpm, this.heat > 0.65 || this.rpm > 0.96);
  }

  private resolveGate(gate: ActiveGate): void {
    if (gate.kind === 'downshift') {
      if (this.gear <= gate.targetGear) {
        this.combo += 1;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        const pts = 400 * this.combo;
        this.score += pts;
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
        this.boostPulse = 1.0;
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
      // Coolant gate
      this.heat = 0;
      const pts = 250 * this.combo;
      this.score += pts;
      this.scene.spawnBurst(0x00f0ff, 18, 9);
      this.audio.playGateSuccess(false);
      this.pushCallout('COOLANT VENTED!', `+${pts}  •  HEAT 0%`, 'good');
    }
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
              next.kind === 'downshift'
                ? this.gear <= next.targetGear
                : next.kind === 'overdrive'
                ? this.gear >= next.targetGear
                : true,
          }
        : null;

    this.onHudUpdate({
      phase: this.phase,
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
      sectorIndex: this.sectorIndex,
      sectorName: SECTORS[this.sectorIndex % SECTORS.length].name,
      inRedline: this.rpm >= REDLINE_MIN && this.rpm <= REDLINE_MAX,
      isOverheating: this.heat > 0.65 || this.rpm > 0.96,
      muted: this.audio.isMuted(),
      nextGate,
      lastCallout: this.lastCallout,
      leftShiftFlash: this.leftShiftFlash,
      rightShiftFlash: this.rightShiftFlash,
    });
  }
}
