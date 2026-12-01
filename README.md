# REDLINE // SHIFT

Built for **GitHub Game Off 2026** (Theme: **SHIFT**).

**Two keys. Six gears. One endless neon highway.**

## How to Play
- **`Right Shift`** (or `→` / `D` / Right Paddle) — **UPSHIFT**: Nail the `3-2-1-SHIFT!` Hyper Launch, hit `R-SHIFT` in the glowing **REDLINE** RPM zone for turbo boosts & combo multipliers, and smash through **Overdrive Gates** in high gears!
- **`Left Shift`** (or `←` / `A` / Left Paddle) — **DOWNSHIFT**: Heel-toe downshift before **Speed-Trap / Hairpin Gates** to drop into the safe gear range, drift with neon tire trails, and vent engine heat.
- **`Left Shift + Right Shift` together** (or click the **PHASE** bar when full) — **HYPER-PHASE**: Shift reality into an unstoppable wireframe-neon dimension for 5 seconds (`2x` score, `0%` heat, smash through any gate!).
- **Overtake THE PHANTOM**: Reel in and pass the holographic rival coupe for massive overtake bonuses and higher arcade grades (`C` → `S+`).
- **`M`** — Toggle Web Audio synthwave soundtrack & engine audio.

## Tech Stack
- TypeScript + Vite
- Three.js (procedural 3D cyber-coupe, curving neon highway, bloom/glow effects, dynamic sector palettes)
- Web Audio API (procedural RPM-synced engine synth + adaptive 124 BPM synthwave soundtrack)

## AI Disclosure
Per Game Off 2026 guidelines: AI assistance (Antigravity / Gemini & Google Flow Music) was used for code scaffolding, gameplay programming, the static synthwave horizon/cover illustrations, and the background synthwave soundtrack.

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

## License
Released under the [MIT License](./LICENSE).
