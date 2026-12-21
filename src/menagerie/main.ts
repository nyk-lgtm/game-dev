import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/nunito/latin-500.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-500-italic.css';
import { installErrorOverlay } from '../shared/debug';
import { randomSeed } from '../shared/rng';
import { deserialize, newGame } from './core';
import { Game, store } from './game';

installErrorOverlay();

const game = new Game();
game.sfx.attach();
const q = new URLSearchParams(location.search);

function fresh(seed = randomSeed()) {
  store.save('save', null);
  location.replace(`${location.pathname}?seed=${seed}`);
}

document.getElementById('menuBtn')!.onclick = () => game.showMenu(() => fresh());

// ?seed=N starts that island fresh (screenshots, bug repros); otherwise the saved island resumes
const saved = store.load<{ state: string; at: number; x?: Game['x'] } | null>('save', null);
const seedParam = q.get('seed');
const state = saved ? deserialize(saved.state) : null;
if (state && (!seedParam || Number(seedParam) === state.seed)) {
  game.start(state, saved!.x, Math.max(0, (Date.now() - saved!.at) / 1000));
} else {
  game.start(newGame(seedParam && Number.isFinite(Number(seedParam)) ? Number(seedParam) >>> 0 : randomSeed()));
}
(window as unknown as { __game: Game }).__game = game;
