import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markReopen, siteAnswers, takeReopen } from '@/ui/reopen';

const box = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('gioco che non si scarica: si ricarica la pagina (P88)', () => {
  it('riapre il gioco scelto, una volta sola', () => {
    const b = box();
    expect(markReopen('baccarat', b, 1000)).toBe(true);
    expect(takeReopen(b, 3000)).toBe('baccarat');
    expect(takeReopen(b, 3500)).toBeNull();
  });
  it('se non si apre nemmeno dopo, non ricarica all infinito', () => {
    const b = box();
    markReopen('baccarat', b, 1000);
    takeReopen(b, 3000);
    expect(markReopen('baccarat', b, 6000)).toBe(false);
    expect(markReopen('roulette', b, 9000)).toBe(false);
    expect(markReopen('roulette', b, 62_000)).toBe(true);
  });
  it('pagina riaperta molto dopo: si parte dalla home', () => {
    const b = box();
    markReopen('baccarat', b, 1000);
    expect(takeReopen(b, 100_000)).toBeNull();
  });
  it('memoria piena, bloccata o rovinata: niente ricarica', () => {
    const full = { getItem: () => null, setItem: () => { throw new Error('piena'); } };
    expect(markReopen('baccarat', full, 1000)).toBe(false);
    expect(takeReopen({ ...box(), getItem: () => '{rotto' }, 1000)).toBeNull();
  });
  it('senza rete il sito non risponde', async () => {
    vi.stubGlobal('location', { pathname: '/' });
    vi.stubGlobal('fetch', async () => { throw new TypeError('rete assente'); });
    expect(await siteAnswers()).toBe(false);
    vi.stubGlobal('fetch', async () => ({ ok: true }));
    expect(await siteAnswers()).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe('il velo della fiche si toglie sempre (P88)', () => {
  const node = () => {
    const children: unknown[] = [];
    return { children, label: '', destroyed: false, addChild(...c: unknown[]) { children.push(...c); }, removeChild(c: unknown) { children.splice(children.indexOf(c), 1); } };
  };
  const views: { destroyed: boolean }[] = [];
  beforeEach(() => {
    vi.resetModules();
    views.length = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 1));
    vi.doMock('pixi.js', () => ({ Container: class { constructor() { Object.assign(this, node()); } }, Texture: {} }));
    vi.doMock('gsap', () => ({ gsap: { killTweensOf() {} } }));
    vi.doMock('@/core/App', () => ({ game: { stage: node(), ticker: { add() {} }, onResize() {}, viewport: {} } }));
    vi.doMock('@/fx/transitions', () => ({
      TRANSITIONS: {
        chip: () => {
          const view = { destroyed: false, destroy() { this.destroyed = true; } };
          views.push(view);
          return { view, cover: async () => {}, reveal: async () => {} };
        },
      },
    }));
  });
  afterEach(() => void vi.doUnmock('pixi.js'));
  const scene = (enter = async () => {}) => ({ root: node(), enter, resize() {}, exit: async () => {}, dispose: vi.fn() }) as never;

  it('gioco non scaricato, o rotto a meta: niente velo, e il prossimo si apre', async () => {
    const { scenes } = await import('@/core/SceneManager');
    await expect(scenes.goTo(async () => { throw new Error('404'); }, 'chip')).rejects.toThrow('404');
    const broken = scene(async () => { throw new Error('foto'); });
    await expect(scenes.goTo(() => broken, 'chip')).rejects.toThrow('foto');
    expect((broken as { dispose: ReturnType<typeof vi.fn> }).dispose).toHaveBeenCalledOnce();
    expect(scenes.currentScene).toBeNull();
    expect(scenes.isTransitioning).toBe(false);
    const good = scene();
    await scenes.goTo(() => good, 'chip');
    expect(scenes.currentScene).toBe(good);
    expect(views.map((v) => v.destroyed)).toEqual([true, true, true]);
  });
});
