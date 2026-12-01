# REDLINE // SHIFT

Built for **GitHub Game Off 2026** (Theme: **SHIFT**).

**Two keys. Six gears. One endless neon highway.**

## How to Play
- **`Right Shift`** (or `→` / `D` / Right Paddle) — **UPSHIFT**: Hit it in the glowing **REDLINE** RPM zone for a Perfect Shift, turbo boost, and combo multiplier. Smash through **Overdrive Gates** in high gears!
- **`Left Shift`** (or `←` / `A` / Left Paddle) — **DOWNSHIFT**: Heel-toe downshift before **Speed-Trap / Hairpin Gates** to drop into the safe gear range, drift with sparks, and keep your multiplier alive!
- **`M`** — Toggle Web Audio synthwave soundtrack & engine audio.

## Tech Stack
- TypeScript + Vite
- Three.js (procedural 3D cyber-coupe, curving neon highway, bloom/glow effects, dynamic sector palettes)
- Web Audio API (procedural RPM-synced engine synth + adaptive 124 BPM synthwave soundtrack)

## AI Disclosure
Per Game Off 2026 guidelines: AI assistance (Antigravity / Gemini) was used for code scaffolding, gameplay programming, and generating the static synthwave horizon and cover art illustrations.

## Local Development
```bash
npm install
npm run dev
```

## Production Build (itch.io HTML5)
```bash
npm run build
```
Zip the contents of `dist/` and upload to itch.io with **This file will be played in the browser** checked.
