/**
 * Primo accesso su un dispositivo (fase 2.3, decisioni D37, D39, D40, D41).
 *
 * Il gioco confronta la copia nel browser e quella online e fa UNA cosa:
 *   create        niente da nessuna parte: salvataggio nuovo, mandato online
 *   upload-first  salvataggio di prima degli account, online niente: lo carica
 *   download      online c'e' qualcosa di piu' recente: lo scarica (backup prima)
 *   nothing       le due copie sono uguali
 *   upload        nel browser ci sono giocate non ancora caricate: le carica
 *   choose        due salvataggi diversi: chiede al giocatore quale tenere (se quello
 *                 nel browser non e' mai stato giocato, scarica quello online)
 *
 * Copia di un altro account nel browser: se era tutta online si toglie,
 * altrimenti va nel "parcheggio" (royal-mirage:parked) e si carichera' al
 * prossimo accesso di quell'account. Mai nell'account sbagliato.
 *
 * Il file non conosce il gioco ne' Supabase: riceve tutto da `deps`, cosi' i
 * test lo provano con un browser e un database finti (vedi bridge.ts per il
 * collegamento vero).
 */
import { classifyLocalSave, markSynced, readSyncMeta, writeSyncMeta, type LocalSaveKind, type SyncMeta } from './syncMeta';

export const PARKED_KEY = 'royal-mirage:parked';
/** Nel campo extra del salvataggio online: da quale dispositivo arriva (D39). */
export const DEVICE_EXTRA_KEY = 'royal-mirage:device';

export interface Envelope {
  version: number;
  savedAt: number;
  data: Record<string, unknown>;
}

export interface LocalCopy {
  envelope: Envelope;
  extra: Record<string, string>;
}

export interface CloudRow {
  revision: number;
  version: number;
  data: Record<string, unknown>;
  extra: Record<string, string>;
  updated_at: string;
}

/** Quello che la schermata di scelta mostra per ogni salvataggio. */
export interface SaveSummary {
  /** Saldo della carriera, in centesimi. */
  balance: number;
  /** Livello VIP. */
  level: number;
  /** Ultimo salvataggio (millisecondi), se noto. */
  when: number | null;
  /** Dispositivo, es. "Chrome su Windows"; null = altro dispositivo. */
  device: string | null;
}

export type Action = 'create' | 'upload-first' | 'download' | 'nothing' | 'upload' | 'choose';

export type SaveRpc = 'save_game' | 'replace_save';

export interface RpcResult {
  status: string;
  revision?: number;
}

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface FirstSyncDeps {
  userId: string;
  storage: KV | null;
  /** Il salvataggio online (null = non c'e'). Lancia se la rete non va. */
  fetchCloud(): Promise<CloudRow | null>;
  rpc(fn: SaveRpc, args: { p_data: unknown; p_extra: unknown; p_version: number; p_expected_revision: number }): Promise<RpcResult>;
  /** Il salvataggio del gioco nel browser, o null. */
  readLocal(): LocalCopy | null;
  /** Mette un salvataggio nel gioco e nel browser. */
  applyLocal(copy: LocalCopy): void;
  /** Riparte da un salvataggio nuovo (gioco e browser). */
  resetLocal(): void;
  /** Copia di sicurezza del salvataggio attuale nel browser. */
  snapshot(): void;
  /** Chiede al giocatore quale salvataggio tenere. */
  choose(local: SaveSummary, other: SaveSummary): Promise<'local' | 'cloud'>;
  /** Nome di questo dispositivo, es. "Chrome su Windows". */
  device: string;
  /** Attesa prima di riprovare un salvataggio troppo veloce. */
  wait?(ms: number): Promise<void>;
}

export interface FirstSyncResult {
  action: Action | 'offline';
  /** ok | rejected_* | conflict | version_older | error ... */
  status: string;
  /** Dopo uno scaricamento: il dispositivo da cui arrivano i progressi (3.13). */
  device?: string | null;
  /** Dopo uno scaricamento: sono cambiati saldo, rango o altri progressi, non solo il tempo di gioco (P96). */
  changed?: boolean;
}

/**
 * Vero se tra due salvataggi cambia qualcosa che il giocatore riconosce: saldi,
 * giocate, rango, riconoscimenti, bonus. Tempo di gioco, impostazioni e
 * puntata scelta non contano: cambiano anche solo aprendo il sito (P96).
 */
export function progressChanged(a: unknown, b: unknown): boolean {
  const core = (v: unknown) => {
    const d = (v ?? {}) as { wallets?: Record<string, Record<string, unknown>>; progression?: Record<string, unknown> };
    const wallets = Object.fromEntries(
      Object.entries(d.wallets ?? {}).map(([k, w]) => [k, { balance: w?.balance, won: w?.totalWon, wagered: w?.totalWagered, spins: w?.spins }]),
    );
    const p = d.progression ?? {};
    return { wallets, xp: p.xp, level: p.level, achievements: p.achievements, bonus: p.lastBonusDay };
  };
  return stable(core(a)) !== stable(core(b));
}

// --- La regola -------------------------------------------------------------------

export function decide(kind: LocalSaveKind, meta: SyncMeta, cloud: CloudRow | null): Action {
  if (kind === 'none' || kind === 'other') return cloud ? 'download' : 'create';
  if (kind === 'legacy') return cloud ? 'choose' : 'upload-first';
  // kind === 'mine'
  if (!cloud) return 'upload-first';
  if (cloud.revision === meta.revision) return meta.dirty ? 'upload' : 'nothing';
  if (cloud.revision > meta.revision) return meta.dirty ? 'choose' : 'download';
  return 'choose';
}

// --- Parcheggio ----------------------------------------------------------------------

interface Parked {
  revision: number;
  copy: LocalCopy;
}

function readParked(s: KV | null): Record<string, Parked> {
  try {
    const raw = s?.getItem(PARKED_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Parked>) : {};
  } catch {
    return {};
  }
}

function writeParked(s: KV | null, all: Record<string, Parked>): void {
  try {
    if (Object.keys(all).length === 0) s?.removeItem(PARKED_KEY);
    else s?.setItem(PARKED_KEY, JSON.stringify(all));
  } catch {
    /* spazio esaurito: il salvataggio resta dov'e' */
  }
}

/** Toglie dal parcheggio la copia di un account (fase 2.7: account eliminato). */
export function dropParked(owner: string, s: KV | null): void {
  const all = readParked(s);
  if (!(owner in all)) return;
  delete all[owner];
  writeParked(s, all);
}

/** Vero se nel parcheggio c'e' una copia di questo account. */
export function hasParked(owner: string, s: KV | null): boolean {
  return owner in readParked(s);
}

// --- Riassunti per la scelta --------------------------------------------------------------

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function summarize(data: Record<string, unknown>, when: number | null, device: string | null): SaveSummary {
  const wallets = data.wallets as Record<string, Record<string, unknown>> | undefined;
  const progression = data.progression as Record<string, unknown> | undefined;
  return { balance: num(wallets?.career?.balance), level: num(progression?.level), when, device };
}

/** Mai una puntata, un bonus, un riconoscimento o una sfida. Nel dubbio risponde di no. */
export function neverPlayed(data: Record<string, unknown> | undefined): boolean {
  const wallets = Object.values((data?.wallets ?? {}) as Record<string, Record<string, unknown> | undefined>);
  const p = data?.progression as Record<string, unknown> | undefined;
  const attempts = (data?.challenge as Record<string, unknown> | undefined)?.attempts ?? [];
  const empty = (v: unknown) => Array.isArray(v) && v.length === 0;
  return (
    wallets.length > 0 &&
    wallets.every((w) => w?.spins === 0 && w.totalWagered === 0) &&
    p?.xp === 0 && p.lastBonusDay === '' && empty(p.achievements) && empty(attempts)
  );
}

function withoutDevice(extra: Record<string, string> | null | undefined): Record<string, string> {
  const out = { ...(extra ?? {}) };
  delete out[DEVICE_EXTRA_KEY];
  return out;
}

// --- Il primo accesso ------------------------------------------------------------------------

export async function runFirstSync(deps: FirstSyncDeps): Promise<FirstSyncResult> {
  const s = deps.storage;
  const me = deps.userId;
  const wait = deps.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  // 1. Copia di un altro account nel browser: parcheggio o via.
  let kind = classifyLocalSave(me, s);
  if (kind === 'other') {
    const meta = readSyncMeta(s);
    const copy = deps.readLocal();
    if (meta.dirty && meta.owner && copy) {
      const all = readParked(s);
      all[meta.owner] = { revision: meta.revision, copy };
      writeParked(s, all);
    }
    deps.resetLocal();
    writeSyncMeta({ owner: null, revision: 0, dirty: false }, s);
    kind = 'none';
  }

  // 2. Nel parcheggio c'e' una copia di questo account: torna al suo posto.
  const parkedAll = readParked(s);
  const mine = parkedAll[me];
  if (mine) {
    if (kind === 'legacy') deps.snapshot();
    deps.applyLocal(mine.copy);
    writeSyncMeta({ owner: me, revision: mine.revision, dirty: true }, s);
    delete parkedAll[me];
    writeParked(s, parkedAll);
    kind = 'mine';
  }

  // 3. Il salvataggio online.
  let cloud: CloudRow | null;
  try {
    cloud = await deps.fetchCloud();
  } catch {
    return { action: 'offline', status: 'offline' };
  }

  const meta = readSyncMeta(s);
  let action = decide(kind, meta, cloud);
  // Nel browser solo un salvataggio mai giocato, di prima degli account: non c'e' niente
  // da scegliere, vale quello online (P57). La copia di sicurezza si fa lo stesso.
  if (action === 'choose' && kind === 'legacy' && neverPlayed(deps.readLocal()?.envelope.data)) action = 'download';

  const upload = async (fn: SaveRpc, expected: number): Promise<string> => {
    const copy = deps.readLocal();
    if (!copy) return 'error';
    const args = {
      p_data: copy.envelope.data,
      p_extra: { ...copy.extra, [DEVICE_EXTRA_KEY]: deps.device },
      p_version: copy.envelope.version,
      p_expected_revision: expected,
    };
    let r = await deps.rpc(fn, args);
    if (r.status === 'too_fast') {
      await wait(2_500);
      r = await deps.rpc(fn, args);
    }
    if (r.status === 'ok' && typeof r.revision === 'number') markSynced(me, r.revision, s);
    return r.status;
  };

  const download = (row: CloudRow): string => applyCloud(deps, row);

  switch (action) {
    case 'nothing':
      return { action, status: 'ok' };

    case 'download': {
      // Su un dispositivo nuovo non c'e' un "prima": niente da segnalare.
      const changed = kind === 'mine' && progressChanged(deps.readLocal()?.envelope.data, cloud!.data);
      return { action, status: download(cloud!), device: cloud!.extra?.[DEVICE_EXTRA_KEY] ?? null, changed };
    }

    case 'create': {
      if (!deps.readLocal()) deps.resetLocal();
      return { action, status: await upload('save_game', 0) };
    }

    case 'upload-first':
      return { action, status: await upload('save_game', 0) };

    case 'upload':
      // Dopo un ripristino (D44) i contatori possono essere piu' bassi: sostituzione per scelta.
      return { action, status: await upload(meta.replace ? 'replace_save' : 'save_game', meta.revision) };

    case 'choose': {
      const local = deps.readLocal();
      // Due salvataggi identici (es. un invio arrivato ma con la risposta persa
      // per il tempo massimo, fase 2.6): niente domanda, ci si allinea.
      if (local && sameData(local.envelope.data, cloud!.data)) {
        markSynced(me, cloud!.revision, s);
        return { action: 'nothing', status: 'ok' };
      }
      const localSummary = summarize(local?.envelope.data ?? {}, local?.envelope.savedAt ?? null, deps.device);
      const otherSummary = summarize(cloud!.data, Date.parse(cloud!.updated_at) || null, cloud!.extra?.[DEVICE_EXTRA_KEY] ?? null);
      const pick = await deps.choose(localSummary, otherSummary);
      if (pick === 'local') return { action, status: await upload('replace_save', cloud!.revision) };
      return { action, status: download(cloud!) };
    }
  }
}

/** JSON con le chiavi in ordine: il database (jsonb) non conserva l'ordine. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Vero se i due salvataggi hanno gli stessi dati di gioco. */
export function sameData(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

/** Mette nel browser il salvataggio online (backup prima) e lo segna come allineato. */
export function applyCloud(deps: Pick<FirstSyncDeps, 'userId' | 'storage' | 'readLocal' | 'applyLocal' | 'snapshot'>, row: CloudRow): string {
  if (deps.readLocal()) deps.snapshot();
  deps.applyLocal({
    envelope: { version: row.version, savedAt: Date.parse(row.updated_at) || Date.now(), data: row.data },
    extra: withoutDevice(row.extra),
  });
  markSynced(deps.userId, row.revision, deps.storage);
  return 'ok';
}

// --- Nome del dispositivo (D39) ------------------------------------------------------------------

/**
 * "Chrome su computer Windows", "Safari su iPhone", "Chrome su telefono
 * Android"... dal riconoscimento del browser (D39, 3.11). Il modello esatto
 * (es. "iPhone 13") i browser non lo danno: si dice il tipo di dispositivo.
 * Il nome si salva in italiano; deviceLabelIn() lo traduce per l'inglese.
 */
export function deviceLabel(ua: string): string {
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? /Mobile/.test(ua)
          ? 'telefono Android'
          : 'tablet Android'
        : /Windows/.test(ua)
          ? 'computer Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'computer Linux'
              : '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser/.test(ua)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome\/|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : '';
  if (browser && os) return `${browser} su ${os}`;
  return browser || os || 'Altro dispositivo';
}

/** Il nome del dispositivo nella lingua del sito (si salva sempre in italiano). */
export function deviceLabelIn(label: string | null, lang: string): string | null {
  if (!label || lang !== 'en') return label;
  if (label === 'Altro dispositivo') return 'Other device';
  return label.replace(' su ', ' on ').replace('telefono Android', 'Android phone').replace('tablet Android', 'Android tablet').replace(/computer (Windows|Linux)/, '$1 computer');
}
