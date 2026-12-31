import { describe, expect, it } from 'vitest';
import { settled } from '@/core/settle';

/** Orologio finto: `frames` sono le durate dei fotogrammi, poi il sito e' in secondo piano (nessun fotogramma). */
function run(frames: number[], max = 1200) {
  let now = 0;
  let timer = Infinity;
  let give!: () => void;
  const next: (() => void)[] = [];
  const p = settled(max, { now: () => now, frame: (cb) => void next.push(cb), later: (cb, ms) => { timer = ms; give = cb; } });
  let at = -1;
  void p.then(() => (at = now));
  return (async () => {
    for (const f of frames) {
      if (now + f >= timer) break;
      now += f;
      next.shift()?.();
      await Promise.resolve();
      if (at >= 0) return at;
    }
    now = timer;
    give();
    await p;
    return at;
  })();
}

describe('il velo si apre solo a gioco disegnato (P93)', () => {
  it('gioco gia pronto: tre fotogrammi e via', async () => expect(await run(Array(20).fill(16))).toBe(48));
  it('il primo disegno blocca: si aspetta che passi', async () => expect(await run([16, 580, 16, 16, 16, 16])).toBe(16 + 580 + 48));
  it('risparmio energetico, 30 al secondo: non resta ad aspettare', async () => expect(await run(Array(20).fill(33))).toBe(99));
  it('telefono lentissimo o sito in secondo piano: si apre comunque', async () => {
    expect(await run(Array(100).fill(90))).toBe(1200);
    expect(await run([16])).toBe(1200);
  });
});
