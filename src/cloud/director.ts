/**
 * Il "regista" (fase 2.9, decisione D48): collega i pezzi della fase 2 e
 * decide QUANDO far partire ciascuno.
 *
 *   apertura del sito     -> accende la sessione (2.1); il gioco non salva
 *                            finche' non c'e' un account (D37)
 *   accesso riuscito      -> riaccende il salvataggio, primo accesso (2.3),
 *                            poi invio automatico (2.4)
 *   primo accesso offline -> niente invio; si riprova quando torna la rete
 *   scelta da fare        -> stato "choosing" (schermata della fase 3)
 *   Esci / Esci da tutti  -> uscita (2.7), invio spento, "signed-out"
 *   uscita scoperta       -> regola D40 (2.7), "signed-out"
 *   sito senza Supabase   -> "disabled": il gioco va come prima
 *
 * Alle schermate (fase 3) basta leggere lo stato con get()/subscribe().
 * Non parte da solo: lo accende la fase 3. Come gli altri file di src/cloud
 * non conosce il gioco ne' Supabase: tutto arriva da `deps` (bridge.ts).
 */
import type { AutoSync, AutoSyncState } from './autoSync';
import type { FirstSyncResult, SaveSummary } from './firstSync';
import { forgetDeletedAccount, leave, signedOutElsewhere, type LeaveDeps } from './leave';
import type { SessionState } from './session';

export type DirectorState =
  /** Apertura del sito. */
  | { kind: 'loading' }
  /** Sito non collegato a Supabase: il gioco va come prima. */
  | { kind: 'disabled' }
  /** Nessun accesso: schermata iniziale (fase 3). */
  /** `elsewhere`: non e' stato il giocatore a uscire da qui (l'interfaccia lo dice). */
  | { kind: 'signed-out'; elsewhere?: true }
  /** Accesso con Google da completare, o nuova password dal link. */
  | { kind: 'needs-profile' }
  | { kind: 'recovery' }
  /** Primo accesso in corso. */
  | { kind: 'syncing' }
  /** Primo accesso non riuscito per la rete: si riprova quando torna. */
  | { kind: 'waiting-network' }
  /** In attesa della scelta "Quale salvataggio tengo?". */
  | { kind: 'choosing'; local: SaveSummary; other: SaveSummary }
  /** Si gioca; `sync` e' lo stato dell'invio (online, offline, pausa...). */
  | { kind: 'playing'; sync: AutoSyncState }
  /** Il primo accesso e' stato rifiutato dal database (es. salvataggio strano). */
  | { kind: 'problem'; status: string };

export interface SessionLike {
  start(): Promise<void>;
  get(): SessionState;
  subscribe(listener: (s: SessionState) => void): () => void;
}

export interface DirectorDeps {
  session: SessionLike;
  /** Ferma o riaccende la scrittura del salvataggio del gioco. */
  pauseSaving(on: boolean): void;
  /** Primo accesso per questo account, con la funzione di scelta da usare. */
  firstSync(userId: string, choose: (local: SaveSummary, other: SaveSummary) => Promise<'local' | 'cloud'>): Promise<FirstSyncResult>;
  /** Primo accesso finito bene (es. per avvisare se sono arrivati progressi da un altro dispositivo). */
  onFirstSync?(r: FirstSyncResult): void;
  /** Crea il motore dell'invio per questo account (gli passa onState). */
  makeAutoSync(userId: string, onState: (s: AutoSyncState) => void): AutoSync;
  /** Quello che serve per uscire e cancellare. */
  leaveDeps(userId: string, auto: AutoSync | null): LeaveDeps;
  /** La scelta del giocatore (schermata della fase 3). */
  choose(local: SaveSummary, other: SaveSummary): Promise<'local' | 'cloud'>;
  /** Ascolta rete persa/tornata; restituisce la funzione per smettere. */
  watchNetwork?(cb: (online: boolean) => void): () => void;
}

export interface Director {
  start(): Promise<void>;
  stop(): void;
  get(): DirectorState;
  subscribe(listener: (s: DirectorState) => void): () => void;
  /** Account che sta giocando (null se nessuno). */
  userId(): string | null;
  /** Il motore dell'invio acceso (per ripristini e cancellazioni). */
  autoSync(): AutoSync | null;
  /** "Esci" / "Esci da tutti i dispositivi" (2.7). Vedi leave() per i risultati. */
  leave(opts?: { everywhere?: boolean; force?: boolean }): Promise<string>;
  /** Riprova il primo accesso (es. dopo "waiting-network" o "problem"). */
  retry(): Promise<void>;
  /** Dopo "Elimina account" (3.6c, D47): via dal browser tutto quello dell'account, poi senza accesso. */
  afterDeleted(): void;
}

export function createDirector(deps: DirectorDeps): Director {
  let state: DirectorState = { kind: 'loading' };
  const listeners = new Set<(s: DirectorState) => void>();
  let user: string | null = null;
  let auto: AutoSync | null = null;
  let leaving = false;
  let run = 0; // per ignorare un primo accesso di un account che nel frattempo e' uscito
  const unsubs: (() => void)[] = [];

  const set = (next: DirectorState) => {
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    for (const l of listeners) l(state);
  };

  const stopAuto = () => {
    if (auto && auto.get() !== 'stopped') auto.stop();
    auto = null;
  };

  const choose = async (local: SaveSummary, other: SaveSummary) => {
    set({ kind: 'choosing', local, other });
    const pick = await deps.choose(local, other);
    set({ kind: 'syncing' });
    return pick;
  };

  /** Primo accesso e accensione dell'invio, per l'account `id`. */
  const begin = async (id: string): Promise<void> => {
    const mine = ++run;
    stopAuto();
    deps.pauseSaving(false);
    set({ kind: 'syncing' });
    let r: FirstSyncResult;
    try {
      r = await deps.firstSync(id, choose);
    } catch {
      r = { action: 'offline', status: 'offline' };
    }
    if (mine !== run || user !== id) return; // nel frattempo e' uscito o e' cambiato account
    if (r.status === 'offline') {
      set({ kind: 'waiting-network' });
      return;
    }
    if (r.status !== 'ok') {
      set({ kind: 'problem', status: r.status });
      return;
    }
    auto = deps.makeAutoSync(id, (sync) => {
      if (state.kind === 'playing' || state.kind === 'syncing') set({ kind: 'playing', sync });
    });
    auto.start();
    set({ kind: 'playing', sync: auto.get() });
    deps.onFirstSync?.(r);
  };

  const toSignedOut = (elsewhere = false) => {
    run++;
    stopAuto();
    deps.pauseSaving(true);
    user = null;
    set(elsewhere ? { kind: 'signed-out', elsewhere: true } : { kind: 'signed-out' });
  };

  const onSession = (s: SessionState) => {
    switch (s.status) {
      case 'loading':
        return;
      case 'disabled':
        user = null;
        deps.pauseSaving(false);
        set({ kind: 'disabled' });
        return;
      case 'needs-profile':
      case 'recovery':
        run++;
        stopAuto();
        deps.pauseSaving(true);
        set({ kind: s.status });
        return;
      case 'signed-out': {
        const was = user;
        if (was && !leaving) {
          // Uscita scoperta (es. "Esci da tutti" da un altro dispositivo): regola D40.
          signedOutElsewhere(deps.leaveDeps(was, auto));
        }
        toSignedOut(!!was && !leaving);
        return;
      }
      case 'ready': {
        if (!s.userId) return;
        // Stesso account: niente da rifare. Ma dopo "Password dimenticata" da dentro l'account il
        // gioco si e' fermato: si riparte, senno' si resta sulla schermata iniziale (P70).
        if (user === s.userId && state.kind !== 'recovery' && state.kind !== 'needs-profile') return;
        user = s.userId;
        void begin(s.userId);
        return;
      }
    }
  };

  return {
    async start() {
      deps.pauseSaving(true); // finche' non si sa chi gioca, non si scrive niente
      unsubs.push(deps.session.subscribe(onSession));
      const off = deps.watchNetwork?.((online) => {
        if (online && state.kind === 'waiting-network' && user) void begin(user);
      });
      if (off) unsubs.push(off);
      await deps.session.start();
      onSession(deps.session.get());
    },
    stop() {
      while (unsubs.length) unsubs.pop()!();
      stopAuto();
    },
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    userId: () => user,
    autoSync: () => auto,
    async leave(opts = {}) {
      if (!user) return 'ok';
      leaving = true;
      try {
        const r = await leave(deps.leaveDeps(user, auto), opts);
        if (r === 'ok') toSignedOut();
        return r;
      } finally {
        leaving = false;
      }
    },
    async retry() {
      if (user && (state.kind === 'waiting-network' || state.kind === 'problem')) await begin(user);
    },
    afterDeleted() {
      if (!user) return;
      leaving = true;
      try {
        forgetDeletedAccount(deps.leaveDeps(user, auto));
        toSignedOut();
      } finally {
        leaving = false;
      }
    },
  };
}
