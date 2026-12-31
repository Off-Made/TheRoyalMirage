/**
 * THE ROYAL MIRAGE — Aspettare che la scena nuova sia davvero disegnata (P93)
 *
 * Il primo disegno di un gioco carica le immagini sulla scheda grafica e puo'
 * fermare tutto per qualche decimo di secondo. Se succede mentre il velo si
 * apre, l'animazione viene saltata e il gioco compare di colpo. Qui si aspetta,
 * sotto il velo, che i fotogrammi tornino regolari.
 */

/** Un fotogramma sotto questo tempo e' regolare (anche a 30 al secondo, col risparmio energetico). */
const CALM_MS = 40;
const FRAMES = 3;

export interface SettleClock {
  now: () => number;
  frame: (cb: () => void) => void;
  later: (cb: () => void, ms: number) => void;
}

const BROWSER: SettleClock = {
  now: () => performance.now(),
  frame: (cb) => void requestAnimationFrame(cb),
  later: (cb, ms) => void setTimeout(cb, ms),
};

/** Finisce dopo tre fotogrammi regolari di fila, o comunque dopo `max` (sito in secondo piano, telefono lento). */
export function settled(max = 1200, clock: SettleClock = BROWSER): Promise<void> {
  return new Promise((done) => {
    let over = false;
    const end = () => {
      over = true;
      done();
    };
    clock.later(end, max);
    let calm = 0;
    let last = clock.now();
    const step = () => {
      if (over) return;
      const t = clock.now();
      calm = t - last < CALM_MS ? calm + 1 : 0;
      last = t;
      if (calm >= FRAMES) end();
      else clock.frame(step);
    };
    clock.frame(step);
  });
}
