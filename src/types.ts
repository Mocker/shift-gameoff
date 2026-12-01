export type GamePhase = 'title' | 'countdown' | 'playing' | 'gameover';

export type GateKind = 'downshift' | 'overdrive' | 'coolant';

export type RunGrade = 'S+' | 'S' | 'A' | 'B' | 'C';

export type BiomeKind = 'downtown' | 'outskirts' | 'country' | 'canyon' | 'megacity' | 'horizon';

export interface GearSpec {
  gear: number;
  minKmh: number;
  maxKmh: number;
  rpmRate: number; // RPM fraction per second at base speed
  label: string;
}

export const GEARS: GearSpec[] = [
  { gear: 1, minKmh: 70, maxKmh: 145, rpmRate: 0.42, label: '1' },
  { gear: 2, minKmh: 130, maxKmh: 205, rpmRate: 0.37, label: '2' },
  { gear: 3, minKmh: 185, maxKmh: 265, rpmRate: 0.33, label: '3' },
  { gear: 4, minKmh: 240, maxKmh: 325, rpmRate: 0.29, label: '4' },
  { gear: 5, minKmh: 295, maxKmh: 385, rpmRate: 0.26, label: '5' },
  { gear: 6, minKmh: 350, maxKmh: 455, rpmRate: 0.22, label: '6' },
];

export const REDLINE_MIN = 0.76;
export const REDLINE_MAX = 0.94;
export const MAX_SHIELDS = 5;
export const ZONE_DURATION_SEC = 40;
export const PHASE_DURATION_SEC = 5.5;

export interface SectorPalette {
  name: string;
  biome: BiomeKind;
  buildingDensity: number; // 0..1 probability of skyscraper spawning
  buildingHeightScale: number; // height multiplier for city towers
  treeDensity: number; // 0..1 probability of synth-pines / hills in countryside
  roadGrid: string;
  roadEdge: string;
  fog: number;
  accentA: number;
  accentB: number;
  sunTint: number;
}

export const SECTORS: SectorPalette[] = [
  {
    name: 'ZONE 01 // NEON DOWNTOWN',
    biome: 'downtown',
    buildingDensity: 0.95,
    buildingHeightScale: 1.05,
    treeDensity: 0.0,
    roadGrid: '#ff2a85',
    roadEdge: '#00f0ff',
    fog: 0x160726,
    accentA: 0xff2a85,
    accentB: 0x00f0ff,
    sunTint: 0xff6b9d,
  },
  {
    name: 'ZONE 02 // COASTAL OUTSKIRTS',
    biome: 'outskirts',
    buildingDensity: 0.42,
    buildingHeightScale: 0.55,
    treeDensity: 0.45,
    roadGrid: '#00f0ff',
    roadEdge: '#7cff00',
    fog: 0x061a2b,
    accentA: 0x00f0ff,
    accentB: 0x7cff00,
    sunTint: 0x38f9d7,
  },
  {
    name: 'ZONE 03 // MIDNIGHT VALLEY',
    biome: 'country',
    buildingDensity: 0.06,
    buildingHeightScale: 0.35,
    treeDensity: 0.95,
    roadGrid: '#00d4ff',
    roadEdge: '#ff66cc',
    fog: 0x071224,
    accentA: 0x2de2e6,
    accentB: 0xff66cc,
    sunTint: 0x72efdd,
  },
  {
    name: 'ZONE 04 // SOLAR CANYON',
    biome: 'canyon',
    buildingDensity: 0.14,
    buildingHeightScale: 0.65,
    treeDensity: 0.85,
    roadGrid: '#ff9900',
    roadEdge: '#ff1e56',
    fog: 0x260a0d,
    accentA: 0xffae00,
    accentB: 0xff1e56,
    sunTint: 0xffb347,
  },
  {
    name: 'ZONE 05 // HYPER-METRO',
    biome: 'megacity',
    buildingDensity: 1.0,
    buildingHeightScale: 1.45,
    treeDensity: 0.0,
    roadGrid: '#ff2a85',
    roadEdge: '#ffe600',
    fog: 0x1a0428,
    accentA: 0xff2a85,
    accentB: 0xffe600,
    sunTint: 0xff5e99,
  },
  {
    name: 'ZONE 06 // REDLINE HORIZON',
    biome: 'horizon',
    buildingDensity: 0.65,
    buildingHeightScale: 1.2,
    treeDensity: 0.35,
    roadGrid: '#c84bff',
    roadEdge: '#ffffff',
    fog: 0x120324,
    accentA: 0xc84bff,
    accentB: 0x00ffe5,
    sunTint: 0xf770ff,
  },
];

export interface ActiveGate {
  id: number;
  kind: GateKind;
  z: number; // Distance in front of player (starts ~260, hits at 0)
  targetGear: number; // maxGear for downshift, minGear for overdrive, 0 for coolant
  curveDir: number; // -1, 0, or 1 for banked hairpin feel
  resolved: boolean;
}

export interface CalloutEvent {
  id: number;
  text: string;
  subtext?: string;
  tone: 'perfect' | 'good' | 'warn' | 'danger' | 'sector' | 'phase';
}

export interface HudSnapshot {
  phase: GamePhase;
  countdownText: string | null;
  gear: number;
  rpm: number; // 0..1
  speedKmh: number;
  heat: number; // 0..1
  shields: number;
  maxShields: number;
  score: number;
  bestScore: number;
  combo: number;
  maxCombo: number;
  distanceKm: number;
  topSpeedKmh: number;
  perfectShifts: number;
  overtakes: number;
  grade: RunGrade;
  sectorIndex: number;
  sectorName: string;
  inRedline: boolean;
  isOverheating: boolean;
  muted: boolean;
  phaseCharge: number; // 0..1
  phaseActive: boolean;
  phaseRemaining: number;
  rivalGapMeters: number;
  glitchFlash: number; // 0..1
  nextGate: {
    kind: GateKind;
    targetGear: number;
    distance: number;
    satisfied: boolean;
  } | null;
  lastCallout: CalloutEvent | null;
  leftShiftFlash: number;
  rightShiftFlash: number;
}
