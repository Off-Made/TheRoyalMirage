/**
 * Una scheda alla volta (src/cloud/tabs.ts, fase 2.6b, D46) e pausa del
 * salvataggio del gioco (save.ts). Canale tra le schede finto: i messaggi
 * arrivano alle altre schede, mai a chi li manda (come BroadcastChannel).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createTabLock, type TabChannel, type TabMessage } from '../src/cloud/tabs';

const mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};
const { SAVE_KEY, save, pauseSaving, isSavingPaused } = await import('../src/state/save');

/** Il browser: un canale condiviso da tutte le schede. */
function bus() {
  const listeners = new Set<{ owner: object; cb: (ev: { data: unknown }) => void }>();
  const queue: (() => void)[] = [];
  const channel = (): TabChannel => {
    const owner = {};
    return {
      postMessage: (msg: TabMessage) => {
        for (const l of listeners) if (l.owner !== owner) queue.push(() => l.cb({ data: structuredClone(msg) }));
      },
      addEventListener: (_t, cb) => void listeners.add({ owner, cb }),
      removeEventListener: (_t, cb) => {
        for (const l of listeners) if (l.cb === cb) listeners.delete(l);
      },
    };
  };
  /** Consegna i messaggi in attesa (anche quelli generati consegnando). */
  const deliver = () => {
    while (queue.length) queue.shift()!();
  };
  return { channel, deliver };
}

/** Timer finti: scadono quando lo dice il test (come i 300 ms dell'attesa). */
function clock() {
  let timers: (() => void)[] = [];
  return {
    setTimer: (cb: () => void) => (timers.push(cb), timers.length),
    clearTimer: () => {},
    /** Passa l'attesa: scadono i timer di chi aspetta ancora. */
    elapse: () => {
      const t = timers;
      timers = [];
      for (const cb of t) cb();
    },
  };
}

function tab(b: ReturnType<typeof bus>, c: ReturnType<typeof clock>, id: string, at: number, takeOver = false) {
  const events: string[] = [];
  const lock = createTabLock({
    channel: b.channel(),
    id,
    now: () => at,
    setTimer: c.setTimer,
    clearTimer: c.clearTimer,
    takeOver,
    onActive: () => void events.push('active'),
    onPaused: () => void events.push('paused'),
    reload: () => void events.push('reload'),
  });
  return { lock, events };
}

/** Apre una scheda e lascia passare l'attesa della risposta. */
function open(b: ReturnType<typeof bus>, c: ReturnType<typeof clock>, id: string, at: number, takeOver = false) {
  const t = tab(b, c, id, at, takeOver);
  t.lock.start();
  b.deliver();
  c.elapse();
  b.deliver();
  return t;
}

beforeEach(() => {
  mem.clear();
  pauseSaving(false);
});

describe('una scheda alla volta (resta a giocare quella già aperta, D46)', () => {
  it('una scheda sola: nessuno risponde, gioca', () => {
    const b = bus();
    const c = clock();
    const a = tab(b, c, 'a', 1);
    a.lock.start();
    expect(a.lock.get()).toBe('asking');
    expect(a.lock.isActive()).toBe(false); // mentre chiede non salva
    b.deliver();
    c.elapse();
    expect(a.lock.get()).toBe('active');
    expect(a.events).toEqual(['active']);
  });

  it('apri una seconda scheda: la prima continua, la nuova mostra la card', () => {
    const b = bus();
    const c = clock();
    const a = open(b, c, 'a', 1);
    const n = open(b, c, 'b', 2);
    expect(a.lock.get()).toBe('active');
    expect(a.events).toEqual(['active']);
    expect(n.lock.get()).toBe('paused');
    expect(n.events).toEqual(['paused']);
  });

  it('"Gioca qui" nella nuova: si ricarica, prende il gioco, la vecchia va in pausa', () => {
    const b = bus();
    const c = clock();
    const a = open(b, c, 'a', 1);
    const n = open(b, c, 'b', 2);
    n.lock.playHere();
    expect(n.events).toEqual(['paused', 'reload']);
    n.lock.stop(); // la pagina si ricarica
    const ricaricata = tab(b, c, 'b2', 3, true);
    ricaricata.lock.start();
    expect(ricaricata.lock.get()).toBe('active'); // non chiede: prende subito
    b.deliver();
    expect(a.lock.get()).toBe('paused');
    expect(a.events).toEqual(['active', 'paused']);
  });

  it('e poi "Gioca qui" nella vecchia: torna lei', () => {
    const b = bus();
    const c = clock();
    const a = open(b, c, 'a', 1);
    open(b, c, 'b', 2).lock.stop();
    const b2 = tab(b, c, 'b2', 3, true);
    b2.lock.start();
    b.deliver();
    a.lock.stop();
    const a2 = tab(b, c, 'a2', 4, true);
    a2.lock.start();
    b.deliver();
    expect(a2.lock.get()).toBe('active');
    expect(b2.lock.get()).toBe('paused');
  });

  it('tre schede: gioca la prima, le altre due mostrano la card', () => {
    const b = bus();
    const c = clock();
    const tabs = [open(b, c, 'a', 1), open(b, c, 'b', 2), open(b, c, 'c', 3)];
    expect(tabs.map((t) => t.lock.get())).toEqual(['active', 'paused', 'paused']);
  });

  it('la scheda che giocava è stata chiusa: la nuova gioca subito, senza card', () => {
    const b = bus();
    const c = clock();
    const a = open(b, c, 'a', 1);
    const n = open(b, c, 'b', 2); // in pausa
    a.lock.stop(); // chiusa
    const nuova = open(b, c, 'c', 3);
    expect(nuova.lock.get()).toBe('active'); // la scheda in pausa non risponde
    expect(n.lock.get()).toBe('paused');
  });

  it('due schede aperte nello stesso istante: ne gioca una sola', () => {
    const b = bus();
    const c = clock();
    const x = tab(b, c, 'x', 5);
    const y = tab(b, c, 'y', 5);
    x.lock.start();
    y.lock.start();
    b.deliver(); // nessuna gioca ancora: nessuna risponde
    c.elapse(); // entrambe prendono il gioco
    b.deliver();
    expect([x.lock.get(), y.lock.get()].sort()).toEqual(['active', 'paused']);
    expect(y.lock.get()).toBe('active'); // a parita' di orario vince il codice piu' alto
  });

  it('una risposta per un\'altra scheda non mette in pausa chi chiede', () => {
    const b = bus();
    const c = clock();
    const a = tab(b, c, 'a', 1);
    a.lock.start();
    b.channel().postMessage({ type: 'busy', id: 'z', to: 'qualcun-altro' });
    b.deliver();
    c.elapse();
    expect(a.lock.get()).toBe('active');
  });

  it('browser senza canale tra le schede: si gioca come oggi', () => {
    const events: string[] = [];
    const lock = createTabLock({ channel: null, id: 'a', reload: () => {}, onActive: () => void events.push('active') });
    lock.start();
    expect(lock.isActive()).toBe(true);
    expect(events).toEqual(['active']);
  });

  it('messaggi strani sul canale: ignorati', () => {
    const b = bus();
    const c = clock();
    const a = open(b, c, 'a', 1);
    const ch = b.channel();
    ch.postMessage({ type: 'boh' } as unknown as TabMessage);
    ch.postMessage({ type: 'claim', id: 7, at: 99 } as unknown as TabMessage);
    ch.postMessage({ type: 'busy', id: 'z' } as unknown as TabMessage);
    b.deliver();
    expect(a.lock.get()).toBe('active');
  });
});

describe('salvataggio in una scheda in pausa', () => {
  it('in pausa il gioco non scrive niente, nemmeno alla chiusura', () => {
    expect(save({ wallets: { career: { balance: 700 } } })).toBe(true);
    pauseSaving(true);
    expect(isSavingPaused()).toBe(true);
    expect(save({ wallets: { career: { balance: 495 } } })).toBe(false);
    expect(JSON.parse(mem.get(SAVE_KEY)!).data.wallets.career.balance).toBe(700);
  });

  it('il caso dei 200 euro: i progressi della scheda nuova restano', () => {
    // scheda A: 500; scheda B (nuova): 700; la A va in pausa e poi "gioca un giro"
    save({ wallets: { career: { balance: 500 } } });
    save({ wallets: { career: { balance: 700 } } }); // la scheda B
    pauseSaving(true); // la scheda A in pausa
    save({ wallets: { career: { balance: 495 } } }); // la scheda A prova a salvare la sua partita vecchia
    expect(JSON.parse(mem.get(SAVE_KEY)!).data.wallets.career.balance).toBe(700);
  });
});
