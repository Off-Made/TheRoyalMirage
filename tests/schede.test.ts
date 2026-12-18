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

function tab(b: ReturnType<typeof bus>, id: string, at: number) {
  const events: string[] = [];
  const lock = createTabLock({
    channel: b.channel(),
    id,
    now: () => at,
    onPaused: () => void events.push('paused'),
    reload: () => void events.push('reload'),
  });
  return { lock, events };
}

beforeEach(() => {
  mem.clear();
  pauseSaving(false);
});

describe('una scheda alla volta', () => {
  it('una scheda sola: gioca come sempre', () => {
    const b = bus();
    const a = tab(b, 'a', 1);
    a.lock.start();
    b.deliver();
    expect(a.lock.get()).toBe('active');
    expect(a.lock.isActive()).toBe(true);
  });

  it('apri una seconda scheda: la prima va in pausa, la nuova gioca', () => {
    const b = bus();
    const a = tab(b, 'a', 1);
    a.lock.start();
    b.deliver();
    const n = tab(b, 'b', 2);
    n.lock.start();
    b.deliver();
    expect(a.lock.get()).toBe('paused');
    expect(a.events).toEqual(['paused']);
    expect(n.lock.get()).toBe('active');
    expect(n.events).toEqual([]);
  });

  it('tre schede: gioca solo l ultima', () => {
    const b = bus();
    const tabs = [tab(b, 'a', 1), tab(b, 'b', 2), tab(b, 'c', 3)];
    for (const t of tabs) {
      t.lock.start();
      b.deliver();
    }
    expect(tabs.map((t) => t.lock.get())).toEqual(['paused', 'paused', 'active']);
  });

  it('due schede aperte nello stesso istante: ne gioca una sola', () => {
    const b = bus();
    const x = tab(b, 'x', 5);
    const y = tab(b, 'y', 5);
    x.lock.start();
    y.lock.start(); // nessuna delle due ha ancora ricevuto l'altra
    b.deliver();
    expect([x.lock.get(), y.lock.get()].sort()).toEqual(['active', 'paused']);
    expect(y.lock.get()).toBe('active'); // a parita' di orario vince il codice piu' alto
  });

  it('un reclamo vecchio arrivato in ritardo non ruba il gioco', () => {
    const b = bus();
    const vecchia = tab(b, 'a', 1);
    const nuova = tab(b, 'b', 9);
    nuova.lock.start();
    b.deliver();
    vecchia.lock.start(); // reclamo con orario piu' vecchio
    b.deliver();
    expect(nuova.lock.get()).toBe('active');
    expect(vecchia.lock.get()).toBe('paused');
  });

  it('"Gioca qui" ricarica la scheda in pausa', () => {
    const b = bus();
    const a = tab(b, 'a', 1);
    a.lock.start();
    const n = tab(b, 'b', 2);
    n.lock.start();
    b.deliver();
    a.lock.playHere();
    expect(a.events).toEqual(['paused', 'reload']);
  });

  it('dopo "Gioca qui" (scheda ricaricata) e la vecchia scheda nuova che va in pausa', () => {
    const b = bus();
    const a = tab(b, 'a', 1);
    a.lock.start();
    const n = tab(b, 'b', 2);
    n.lock.start();
    b.deliver();
    a.lock.stop(); // la pagina si ricarica: la vecchia istanza sparisce
    const ricaricata = tab(b, 'a2', 3);
    ricaricata.lock.start();
    b.deliver();
    expect(ricaricata.lock.get()).toBe('active');
    expect(n.lock.get()).toBe('paused');
  });

  it('una scheda in pausa non reclama piu niente', () => {
    const b = bus();
    const a = tab(b, 'a', 1);
    a.lock.start();
    const n = tab(b, 'b', 2);
    n.lock.start();
    b.deliver();
    const c = tab(b, 'c', 3);
    c.lock.start();
    b.deliver();
    expect([a.lock.get(), n.lock.get(), c.lock.get()]).toEqual(['paused', 'paused', 'active']);
    expect(a.events).toEqual(['paused']); // non e' stata "rimessa in pausa" due volte
  });

  it('browser senza canale tra le schede: si gioca come oggi', () => {
    const lock = createTabLock({ channel: null, id: 'a', reload: () => {} });
    lock.start();
    expect(lock.isActive()).toBe(true);
  });

  it('messaggi strani sul canale: ignorati', () => {
    const b = bus();
    const a = tab(b, 'a', 1);
    a.lock.start();
    const ch = b.channel();
    ch.postMessage({ type: 'boh' } as unknown as TabMessage);
    ch.postMessage({ type: 'claim', id: 7, at: 99 } as unknown as TabMessage);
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
