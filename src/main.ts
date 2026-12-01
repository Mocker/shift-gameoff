import { RedlineGame } from './game';
import { HudView } from './hud';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

let game: RedlineGame | null = null;

const hud = new HudView(hudRoot, {
  onStart: () => game?.startGame(),
  onUpshift: () => game?.upshift(),
  onDownshift: () => game?.downshift(),
  onPhaseShift: () => game?.triggerPhaseShift(),
  onToggleMute: () => game?.toggleMute(),
});

game = new RedlineGame(canvas, (snapshot) => {
  hud.render(snapshot);
});
