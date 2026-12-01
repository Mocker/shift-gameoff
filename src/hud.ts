import { HudSnapshot, REDLINE_MAX, REDLINE_MIN } from './types';

export interface HudCallbacks {
  onStart: () => void;
  onUpshift: () => void;
  onDownshift: () => void;
  onToggleMute: () => void;
}

export class HudView {
  private readonly root: HTMLElement;
  private readonly cb: HudCallbacks;

  private titleOverlay!: HTMLElement;
  private titleBestEl!: HTMLElement;
  private gameOverOverlay!: HTMLElement;
  private playHud!: HTMLElement;

  private scoreEl!: HTMLElement;
  private comboEl!: HTMLElement;
  private sectorEl!: HTMLElement;
  private shieldsEl!: HTMLElement;
  private muteBtn!: HTMLButtonElement;
  private gateBanner!: HTMLElement;
  private calloutEl!: HTMLElement;
  private calloutMain!: HTMLElement;
  private calloutSub!: HTMLElement;

  private gearValEl!: HTMLElement;
  private speedValEl!: HTMLElement;
  private rpmBarPath!: SVGPathElement;
  private heatFillEl!: HTMLElement;
  private heatWrapEl!: HTMLElement;
  private leftPaddle!: HTMLButtonElement;
  private rightPaddle!: HTMLButtonElement;

  private goScoreEl!: HTMLElement;
  private goBestEl!: HTMLElement;
  private goDistEl!: HTMLElement;
  private goSpeedEl!: HTMLElement;
  private goPerfectEl!: HTMLElement;
  private goComboEl!: HTMLElement;

  private lastCalloutId = -1;
  private calloutTimeout: number | null = null;
  private readonly arcLen = 282.74; // Half-circle r=90 circumference

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.cb = callbacks;
    this.buildDom();
  }

  private buildDom(): void {
    // Calculate Redline sweet spot arc offsets
    const redlineStartOffset = this.arcLen * (1 - REDLINE_MAX);
    const redlineSpan = this.arcLen * (REDLINE_MAX - REDLINE_MIN);

    this.root.innerHTML = `
      <!-- TITLE OVERLAY -->
      <div id="title-overlay" class="overlay title-overlay">
        <div class="title-bg" style="background-image: url('./assets/cover-art.jpg')"></div>
        <div class="title-vignette"></div>
        <div class="title-card">
          <div class="jam-pill">GITHUB GAME OFF 2026 • THEME: SHIFT</div>
          <h1 class="logo-title">REDLINE</h1>
          <div class="logo-sub">// SHIFT-KEY ONLY</div>
          <p class="tagline">Two keys. Six gears. One endless neon highway.</p>

          <div class="controls-grid">
            <div class="control-box left-box">
              <div class="keycap">L-SHIFT</div>
              <div class="control-name">DOWNSHIFT</div>
              <div class="control-desc">Heel-toe drift through amber Speed-Trap gates &amp; vent heat</div>
            </div>
            <div class="control-box right-box">
              <div class="keycap">R-SHIFT</div>
              <div class="control-name">UPSHIFT</div>
              <div class="control-desc">Hit in the gold REDLINE zone for turbo boost &amp; smash Overdrive gates</div>
            </div>
          </div>

          <button id="btn-launch" class="cta-btn">PRESS SHIFT TO LAUNCH</button>
          <div class="hint-row">
            <span id="title-best" class="best-chip"></span>
            <span class="alt-hint">Alt keys: A / D or ← / → • M: Mute</span>
          </div>
        </div>
      </div>

      <!-- PLAYING HUD -->
      <div id="play-hud" class="play-hud hidden">
        <div class="hud-top">
          <div class="score-panel">
            <div class="sector-tag" id="hud-sector">SECTOR 01 // SUNSET HIGHWAY</div>
            <div class="score-row">
              <span id="hud-score" class="score-val">0</span>
              <span id="hud-combo" class="combo-badge">x1</span>
            </div>
          </div>

          <div id="hud-gate-banner" class="gate-banner hidden"></div>

          <div class="top-right">
            <div id="hud-shields" class="shields-row" title="Shield Integrity"></div>
            <button id="btn-mute" class="mute-btn" title="Toggle Audio (M)">🔊</button>
          </div>
        </div>

        <div id="hud-callout" class="callout hidden">
          <div id="hud-callout-main" class="callout-main"></div>
          <div id="hud-callout-sub" class="callout-sub"></div>
        </div>

        <div class="hud-bottom">
          <button id="paddle-left" class="shift-paddle paddle-left" type="button">
            <span class="paddle-key">L-SHIFT</span>
            <span class="paddle-label">▼ DOWN</span>
          </button>

          <div class="tach-cluster">
            <svg class="tach-svg" viewBox="0 0 220 125" aria-hidden="true">
              <defs>
                <linearGradient id="rpmGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stop-color="#00f0ff" />
                  <stop offset="68%" stop-color="#00ff88" />
                  <stop offset="86%" stop-color="#ffe600" />
                  <stop offset="100%" stop-color="#ff1e56" />
                </linearGradient>
              </defs>
              <!-- Background track -->
              <path d="M 20 110 A 90 90 0 0 1 200 110" class="tach-track" />
              <!-- Redline sweet-spot highlight zone -->
              <path
                d="M 20 110 A 90 90 0 0 1 200 110"
                class="tach-sweetspot"
                stroke-dasharray="${redlineSpan} ${this.arcLen}"
                stroke-dashoffset="-${this.arcLen - redlineStartOffset - redlineSpan}"
              />
              <!-- Live RPM fill -->
              <path
                id="rpm-bar-path"
                d="M 20 110 A 90 90 0 0 1 200 110"
                class="tach-fill"
                stroke="url(#rpmGrad)"
                stroke-dasharray="${this.arcLen}"
                stroke-dashoffset="${this.arcLen}"
              />
            </svg>
            <div class="tach-center">
              <div class="gear-caption">GEAR</div>
              <div id="hud-gear" class="gear-num">1</div>
              <div class="speed-readout"><span id="hud-speed">95</span> <small>KM/H</small></div>
            </div>
            <div id="heat-wrap" class="heat-wrap">
              <span class="heat-label">HEAT</span>
              <div class="heat-track"><div id="heat-fill" class="heat-fill"></div></div>
            </div>
          </div>

          <button id="paddle-right" class="shift-paddle paddle-right" type="button">
            <span class="paddle-key">R-SHIFT</span>
            <span class="paddle-label">▲ UP</span>
          </button>
        </div>
      </div>

      <!-- GAME OVER OVERLAY -->
      <div id="gameover-overlay" class="overlay gameover-overlay hidden">
        <div class="gameover-card">
          <div class="jam-pill danger-pill">ENGINE CRITICAL // RUN TERMINATED</div>
          <h2 class="gameover-title">REDLINE BLOWN</h2>
          <div class="stats-grid">
            <div class="stat-item"><span class="stat-lbl">SCORE</span><strong id="go-score">0</strong></div>
            <div class="stat-item"><span class="stat-lbl">BEST</span><strong id="go-best">0</strong></div>
            <div class="stat-item"><span class="stat-lbl">TOP SPEED</span><strong id="go-speed">0 KM/H</strong></div>
            <div class="stat-item"><span class="stat-lbl">DISTANCE</span><strong id="go-dist">0.0 KM</strong></div>
            <div class="stat-item"><span class="stat-lbl">PERFECT SHIFTS</span><strong id="go-perfect">0</strong></div>
            <div class="stat-item"><span class="stat-lbl">MAX COMBO</span><strong id="go-combo">x1</strong></div>
          </div>
          <button id="btn-retry" class="cta-btn">PRESS SHIFT TO RETRY</button>
        </div>
      </div>
    `;

    this.titleOverlay = this.root.querySelector('#title-overlay')!;
    this.titleBestEl = this.root.querySelector('#title-best')!;
    this.gameOverOverlay = this.root.querySelector('#gameover-overlay')!;
    this.playHud = this.root.querySelector('#play-hud')!;

    this.scoreEl = this.root.querySelector('#hud-score')!;
    this.comboEl = this.root.querySelector('#hud-combo')!;
    this.sectorEl = this.root.querySelector('#hud-sector')!;
    this.shieldsEl = this.root.querySelector('#hud-shields')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.gateBanner = this.root.querySelector('#hud-gate-banner')!;
    this.calloutEl = this.root.querySelector('#hud-callout')!;
    this.calloutMain = this.root.querySelector('#hud-callout-main')!;
    this.calloutSub = this.root.querySelector('#hud-callout-sub')!;

    this.gearValEl = this.root.querySelector('#hud-gear')!;
    this.speedValEl = this.root.querySelector('#hud-speed')!;
    this.rpmBarPath = this.root.querySelector('#rpm-bar-path')!;
    this.heatFillEl = this.root.querySelector('#heat-fill')!;
    this.heatWrapEl = this.root.querySelector('#heat-wrap')!;
    this.leftPaddle = this.root.querySelector('#paddle-left')!;
    this.rightPaddle = this.root.querySelector('#paddle-right')!;

    this.goScoreEl = this.root.querySelector('#go-score')!;
    this.goBestEl = this.root.querySelector('#go-best')!;
    this.goDistEl = this.root.querySelector('#go-dist')!;
    this.goSpeedEl = this.root.querySelector('#go-speed')!;
    this.goPerfectEl = this.root.querySelector('#go-perfect')!;
    this.goComboEl = this.root.querySelector('#go-combo')!;

    this.root.querySelector('#btn-launch')!.addEventListener('click', () => this.cb.onStart());
    this.root.querySelector('#btn-retry')!.addEventListener('click', () => this.cb.onStart());
    this.muteBtn.addEventListener('click', () => this.cb.onToggleMute());
    this.leftPaddle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onDownshift();
    });
    this.rightPaddle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onUpshift();
    });
  }

  public render(s: HudSnapshot): void {
    this.titleOverlay.classList.toggle('hidden', s.phase !== 'title');
    this.playHud.classList.toggle('hidden', s.phase !== 'playing');
    this.gameOverOverlay.classList.toggle('hidden', s.phase !== 'gameover');

    if (s.phase === 'title') {
      this.titleBestEl.textContent = s.bestScore > 0 ? `PERSONAL BEST: ${s.bestScore.toLocaleString()}` : '';
      return;
    }

    if (s.phase === 'gameover') {
      this.goScoreEl.textContent = s.score.toLocaleString();
      this.goBestEl.textContent = s.bestScore.toLocaleString();
      this.goDistEl.textContent = `${s.distanceKm.toFixed(2)} KM`;
      this.goSpeedEl.textContent = `${s.topSpeedKmh} KM/H`;
      this.goPerfectEl.textContent = String(s.perfectShifts);
      this.goComboEl.textContent = `x${s.maxCombo}`;
      return;
    }

    // Playing HUD updates
    this.scoreEl.textContent = s.score.toLocaleString();
    this.comboEl.textContent = `x${s.combo}`;
    this.comboEl.classList.toggle('hot', s.combo >= 4);
    this.sectorEl.textContent = s.sectorName;
    this.muteBtn.textContent = s.muted ? '🔇' : '🔊';

    // Shields
    let shieldHtml = '';
    for (let i = 0; i < s.maxShields; i++) {
      shieldHtml += `<span class="shield-pip ${i < s.shields ? 'active' : 'broken'}"></span>`;
    }
    this.shieldsEl.innerHTML = shieldHtml;

    // Incoming Gate Alert Pill
    if (s.nextGate) {
      this.gateBanner.classList.remove('hidden', 'gate-warn', 'gate-ok', 'gate-overdrive', 'gate-coolant');
      if (s.nextGate.kind === 'downshift') {
        this.gateBanner.classList.add(s.nextGate.satisfied ? 'gate-ok' : 'gate-warn');
        this.gateBanner.textContent = s.nextGate.satisfied
          ? `✓ GEAR ≤ ${s.nextGate.targetGear} LOCKED — DRIFT READY`
          : `▼ DOWNSHIFT TO GEAR ≤ ${s.nextGate.targetGear} (${s.nextGate.distance}m)`;
      } else if (s.nextGate.kind === 'overdrive') {
        this.gateBanner.classList.add(s.nextGate.satisfied ? 'gate-ok' : 'gate-overdrive');
        this.gateBanner.textContent = s.nextGate.satisfied
          ? `⚡ OVERDRIVE GATE READY — SMASH IT!`
          : `▲ OVERDRIVE GATE: REACH GEAR ${s.nextGate.targetGear}+ (${s.nextGate.distance}m)`;
      } else {
        this.gateBanner.classList.add('gate-coolant');
        this.gateBanner.textContent = `❄ COOLANT GATE AHEAD (${s.nextGate.distance}m)`;
      }
    } else {
      this.gateBanner.classList.add('hidden');
    }

    // Tachometer & Gear
    this.gearValEl.textContent = String(s.gear);
    this.speedValEl.textContent = String(s.speedKmh);
    const dashOffset = this.arcLen * (1 - Math.max(0, Math.min(1, s.rpm)));
    this.rpmBarPath.style.strokeDashoffset = `${dashOffset}`;

    // Redline / Overheat glow cues on right paddle
    this.rightPaddle.classList.toggle('redline-prompt', s.inRedline);
    this.rightPaddle.classList.toggle('pressed', s.rightShiftFlash > 0.15);
    this.leftPaddle.classList.toggle('pressed', s.leftShiftFlash > 0.15);
    this.leftPaddle.classList.toggle(
      'downshift-prompt',
      Boolean(s.nextGate && s.nextGate.kind === 'downshift' && !s.nextGate.satisfied)
    );

    // Heat bar
    this.heatWrapEl.classList.toggle('visible', s.heat > 0.05);
    this.heatWrapEl.classList.toggle('critical', s.isOverheating);
    this.heatFillEl.style.width = `${Math.round(s.heat * 100)}%`;

    // Floating Callout
    if (s.lastCallout && s.lastCallout.id !== this.lastCalloutId) {
      this.lastCalloutId = s.lastCallout.id;
      this.calloutMain.textContent = s.lastCallout.text;
      this.calloutSub.textContent = s.lastCallout.subtext ?? '';
      this.calloutEl.className = `callout tone-${s.lastCallout.tone} show`;

      if (this.calloutTimeout !== null) {
        window.clearTimeout(this.calloutTimeout);
      }
      this.calloutTimeout = window.setTimeout(() => {
        this.calloutEl.classList.remove('show');
        this.calloutEl.classList.add('hidden');
      }, 1150);
    }
  }
}
