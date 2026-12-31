import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { LEAD_IN, LEAD_OUT, TRACKS } from '@/audio/music/tracks';

const FILES = { menu: 'home', lobby: 'lobby', slots: 'slots', tables: 'tables', tension: 'tension' } as const;

/** Durata di un MP3 a 128 kbit/s costanti: basta contare i fotogrammi. */
function mp3Seconds(name: string): number {
  const b = readFileSync(`src/audio/music/tracks/${name}.mp3`);
  let i = b.toString('latin1', 0, 3) === 'ID3' ? 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!) : 0;
  let frames = 0;
  while (i + 4 < b.length && b[i] === 0xff && (b[i + 1]! & 0xe0) === 0xe0) {
    const rate = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][b[i + 2]! >> 4]!;
    i += Math.floor((144 * rate * 1000) / 44100) + ((b[i + 2]! >> 1) & 1);
    frames++;
  }
  return (frames * 1152) / 44100;
}

describe('musica: i brani', () => {
  for (const [mood, name] of Object.entries(FILES)) {
    const track = TRACKS[mood as keyof typeof FILES];
    it(`${mood}: il file contiene il giro intero`, () => {
      const extra = mp3Seconds(name) - (track.loop + LEAD_IN + LEAD_OUT);
      // L'MP3 aggiunge al massimo qualche fotogramma (26 ms l'uno), mai toglie.
      expect(extra).toBeGreaterThanOrEqual(0);
      expect(extra).toBeLessThan(0.12);
    });
    it(`${mood}: pesa poco piu' di un megabyte al massimo`, () => {
      expect(readFileSync(`src/audio/music/tracks/${name}.mp3`).length).toBeLessThan(1_100_000);
    });
  }
  it('la musica resta un sottofondo, piu\' bassa ancora dove contano le vincite', () => {
    for (const t of Object.values(TRACKS)) expect(t.level).toBeLessThan(0.4);
    expect(Math.max(TRACKS.slots.level, TRACKS.tension.level)).toBeLessThan(TRACKS.lobby.level);
  });
  it('ogni momento ha il suo brano', () => {
    expect(new Set(Object.values(TRACKS).map((t) => t.url)).size).toBe(5);
  });
});

describe('musica: passaggi', () => {
  const started: { url: string; loopEnd: number; stopped: boolean }[] = [];
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
  const ctx = {
    currentTime: 0,
    createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
    createBufferSource: () => {
      const s = { url: '', loopEnd: 0, stopped: false };
      return {
        set buffer(b: { url: string }) { s.url = b.url; },
        set loopEnd(v: number) { s.loopEnd = v; },
        connect() {},
        start() { started.push(s); },
        stop() { s.stopped = true; },
      };
    },
    decodeAudioData: async (b: { url: string }) => ({ url: b.url }),
  };
  const fetched: string[] = [];
  let offline = false;
  let gates: Record<string, Promise<void>> = {};

  async function engine() {
    vi.resetModules();
    vi.doMock('@/audio/synth', () => ({ audioCtx: () => ctx, musicBusNode: () => ({}) }));
    return new (await import('@/audio/music/engine')).MusicEngine();
  }
  beforeEach(() => {
    started.length = 0;
    fetched.length = 0;
    offline = false;
    gates = {};
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      await gates[url];
      if (offline) throw new TypeError('rete assente');
      return { ok: true, arrayBuffer: async () => ({ url }) };
    });
  });
  const { menu, lobby, slots } = TRACKS;

  it('il brano nuovo ferma quello di prima', async () => {
    const m = await engine();
    await m.play(menu);
    await m.play(lobby);
    expect(started.map((s) => [s.url, s.stopped])).toEqual([[menu.url, true], [lobby.url, false]]);
  });
  it('finche\' il nuovo si scarica continua quello di prima', async () => {
    const m = await engine();
    await m.play(menu);
    let open!: () => void;
    gates[lobby.url] = new Promise((r) => (open = r));
    const p = m.play(lobby);
    expect(started[0]!.stopped).toBe(false);
    open();
    await p;
    expect(started[0]!.stopped).toBe(true);
  });
  it('un brano arrivato tardi, ormai superato, non parte', async () => {
    const m = await engine();
    let open!: () => void;
    gates[lobby.url] = new Promise((r) => (open = r));
    const late = m.play(lobby);
    await m.play(slots);
    open();
    await late;
    expect(started.map((s) => s.url)).toEqual([slots.url]);
  });
  it('senza rete si resta in silenzio, e la volta dopo si riprova', async () => {
    const m = await engine();
    await m.play(menu);
    offline = true;
    await m.play(lobby);
    expect(started).toHaveLength(1);
    expect(started[0]!.stopped).toBe(true);
    offline = false;
    await m.play(lobby);
    expect(started.at(-1)!.url).toBe(lobby.url);
  });
  it('tornando indietro non riscarica, e tiene in memoria due brani', async () => {
    const m = await engine();
    for (const t of [menu, lobby, slots, lobby]) await m.play(t);
    expect(fetched).toEqual([menu.url, lobby.url, slots.url]);
    await m.play(menu);
    expect(fetched).toHaveLength(4);
  });
  it('silenzio: ferma tutto', async () => {
    const m = await engine();
    await m.play(menu);
    await m.play(null);
    expect(started[0]!.stopped).toBe(true);
  });
});
