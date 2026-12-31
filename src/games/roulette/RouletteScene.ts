/**
 * THE ROYAL MIRAGE — Roulette europea
 *
 * ── Contabilita': una sola puntata, molte caselle ──
 * Il tappeto si riempie di fiche mentre il portafoglio e' ancora intatto:
 * `placeBet` avviene UNA volta sola, su `totalStake(bets)`, quando si preme
 * «Gira». Prima di allora le fiche sul panno sono una promessa, e
 * «Annulla»/«Cancella» non devono rimborsare nulla — se scalassimo fiche a
 * ogni click, ogni annullamento sarebbe un rimborso, e il registro
 * racconterebbe venti giocate dove ce n'e' una.
 *
 * Il limite del tavolo (`spotLimit`) si applica invece PER CASELLA, non sul
 * totale: coprire mezzo tappeto e' gioco legittimo, e un tetto sul totale
 * vieterebbe cose che al tavolo vero si fanno (gli annunci da nove fiche).
 * Il tetto per casella garantisce comunque che nessuna singola vincita possa
 * superare 36 volte il tetto del pieno.
 *
 * ── La pallina dice il vero ──
 * Il numero si estrae PRIMA dell'animazione, e la traiettoria viene
 * calcolata per finire in quella casella (`spin.ts`). Non c'e' un secondo
 * sorteggio e non c'e' un "aggiustamento" finale: chi guarda il cilindro
 * vede la pallina ferma nel numero che l'HUD annuncia. E' l'unica cosa che
 * rende credibile una roulette senza legno e senza ottone.
 *
 * ── Animazione e uscita ──
 * Tutto il moto vive in `tick()`: nessun `setTimeout`, nessuna promise che
 * paga. Se la scena muore durante i 0,55 s della transizione d'uscita, il
 * moto muore con lei; e cio' che era gia' deciso lo paga `resolvePending()`.
 */

import { Container, Graphics, Sprite } from 'pixi.js';
import { game, type Viewport } from '@/core/App';
import { GameScene, type SceneHudOptions } from '@/games/common/GameScene';
import { ChipStack } from '@/games/cards/chips';
import { PALETTE } from '@/art/palette';
import { setSceneDensity } from '@/art/textureCache';
import { betCeiling, settings, wallet } from '@/state/store';
import { formatMoney } from '@/state/wallet';
import { defaultRng } from '@/games/slots/engine/rng';
import { button, div, el } from '@/ui/dom/el';
import { showModal } from '@/ui/dom/Modal';
import { getLanguage } from '@/i18n';
import { sharpKeeper } from '@/games/slots/view/fit';
import { sfxBallDrop, sfxBallTick, sfxChip, sfxConfirm, sfxDenied, sfxLose, sfxBetConfirm } from '@/audio/synth';
import {
  CALL_BETS,
  POCKETS,
  WHEEL_INDEX,
  colorOf,
  coveredNumbers,
  expandCall,
  grossPayout,
  neighboursBet,
  spotLimit,
  stats,
  totalStake,
  winningIds,
  type CallBetId,
  type CallChip,
} from './rules';
import { bus } from '@/state/events';
import { rouletteEvents } from '@/games/common/gameEvents';
import { RT_BAND, RT_CELL, RT_H, RT_W, TABLE_H, TABLE_W, anchorOf, cellRect, hitRacetrack, hitTable, rtPoint } from './layout';
import { makeTable, racetrackTexture } from './tableArt';
import { WheelView } from './wheelArt';
import { ZOOM_TIME, ease, holdTime, stageLayout, type Stage } from './stage';
import { RouletteStageView, type Neighbours } from './stageView';
import {
  DEFLECTORS,
  POCKET_R,
  TRACK_R,
  ballAt,
  pocketAngle,
  planSpin,
  rotorAt,
  totalTime,
  type SpinPlan,
} from './spin';
import { rs } from './strings';
import type { TutorialStep } from '@/ui/dom/Tutorial';
import { rulesBullets, rulesHero, rulesOdds, rulesPage, rulesSection, rulesText } from '@/games/common/rulesLayout';


const TAU = Math.PI * 2;

/** Unita' delle scritte sul computer, in px di design (al telefono e' un pixel dello schermo). */
const UNIT = 2.77;
/** Densita' dei disegni: il cilindro grande e' circa 1,8 volte la sua misura di progetto. */
const BIG = 1.81;

type Phase = 'bet' | 'spin' | 'result';

export class RouletteScene extends GameScene {
  readonly name = 'roulette';
  readonly gameId = 'roulette' as const;

  private readonly rng = defaultRng();
  private phase: Phase = 'bet';
  private disposed = false;

  /** Puntate sul tappeto, non ancora scalate dal portafoglio. */
  private readonly bets = new Map<string, number>();
  /** Pila di click, per «Annulla»: ogni voce e' (casella, fiche aggiunte). */
  private readonly undoStack: { id: string; amount: number }[][] = [];
  private lastBets: Map<string, number> | null = null;

  private readonly history: number[] = [];

  private wheel!: WheelView;
  private table!: Sprite;
  private track = new Container();
  private racetrack!: Sprite;
  private trackMarks = new Graphics();
  private tableLayer = new Container();
  private chips!: Container;
  private readonly stacks = new Map<string, ChipStack>();
  private marks!: Graphics;

  /** Scritte e pulsanti attorno al tavolo, e la disposizione corrente. */
  private view: RouletteStageView | null = null;
  private stage: Stage | null = null;
  /** 0 = si punta (tappeto grande), 1 = gira (cilindro grande). */
  private zoom = 0;
  private zoomTo = 0;
  /** Secondi che il numero uscito resta ancora in mostra. */
  private hold = 0;
  /** Pista al posto del tappeto, 0..1. */
  private trackOpen = false;
  private trackFade = 0;
  private near: Neighbours = 2;
  /** Fiche perse da portare via quando torna il tappeto. */
  private losers: ChipStack[] = [];
  /** Definizione da cambiare appena la pallina e' ferma (vedi `sharpKeeper`). */
  private sharpNext: boolean | null = null;
  private lastFrame = 0;

  private anim: { plan: SpinPlan; t: number } | null = null;
  /** Posizione della pallina nella casella, per tenerla dentro a giro finito. */
  private restRel: number | null = null;
  private lastTickSlot = 0;
  private lastTickAt = 0;
  /** Il «toc» della pallina nella casella, una volta per giro. */
  private dropped = false;
  /** Da quando lampeggiano tutte le lampadine (vincita), secondi rimasti. */
  private party = 0;
  private clock = 0;
  /** Numero estratto della giocata aperta: lo paga anche `resolvePending()`. */
  private drawn: number | null = null;

  private undoBtn!: HTMLButtonElement;
  private clearBtn!: HTMLButtonElement;
  private repeatBtn!: HTMLButtonElement;

  protected backdropDim = 0.4;
  /** Il tavolo sta nella sala in marmo del palazzo, la stessa della lobby. */

  protected hudOptions(): SceneHudOptions {
    return { primaryLabel: rs('spin'), onPrimary: () => this.onPrimary(), betMode: 'chips' };
  }

  // ═══════════════════════════════════════════════ COSTRUZIONE

  protected build(): void {
    this.table = makeTable();
    this.table.eventMode = 'static';
    this.table.cursor = 'pointer';
    this.table.on('pointertap', (e) => {
      const p = e.getLocalPosition(this.table);
      this.onTableClick(p.x, p.y);
    });

    this.racetrack = new Sprite(racetrackTexture(getLanguage(), this.zoneLabels()));
    this.racetrack.eventMode = 'static';
    this.racetrack.cursor = 'pointer';
    this.racetrack.on('pointertap', (e) => {
      const p = e.getLocalPosition(this.racetrack);
      this.onRacetrackClick(p.x, p.y);
    });
    this.trackMarks.eventMode = 'none';
    this.track.addChild(this.racetrack, this.trackMarks);

    // Le fiche vivono nello stesso spazio del tappeto, quindi `anchorOf`
    // (misure di `layout.ts`) vale senza conversioni: una fiche non puo'
    // finire su una casella diversa da quella che il hit-test ha scelto.
    this.marks = new Graphics();
    this.chips = new Container();
    // Le fiche non prendono il tocco: va alla casella sotto, che ne aggiunge
    // un'altra. Prima lo fermavano loro, e toccarle non faceva niente (P78).
    const layer = new Container();
    layer.eventMode = 'none';
    layer.addChild(this.marks, this.chips);
    this.tableLayer.addChild(this.table, layer);

    this.wheel = new WheelView();
    this.wheel.setRotor(0);
    this.world.addChild(this.tableLayer, this.track, this.wheel);
  }

  /** Nome e costo delle quattro zone, scritti sulla pista. */
  private zoneLabels(): Record<CallBetId, readonly string[]> {
    const chips = (id: CallBetId) => rs('zChips', { k: CALL_BETS[id].reduce((a, c) => a + c.units, 0) });
    return {
      voisins: [rs('zVoisins'), chips('voisins')],
      tiers: [rs('zTiers'), chips('tiers')],
      orphelins: [rs('zOrphelins'), chips('orphelins')],
      // Zona stretta: qui solo «Zero», il nome intero sta nel messaggio (Mirko).
      zero: [rs('stZero'), chips('zero')],
    };
  }

  // ═══════════════════════════════════════════════ DISPOSIZIONE

  /** Il mondo resta a misura intera: qui dispone tutto `stageLayout`. */
  protected override fitWorld(vp: Viewport): void {
    this.placeWorld(1, 0, 0);
    if (!this.hud || !this.view) return;
    const u = vp.compact ? 1 / vp.scale : UNIT;
    // Telefoni piccoli: Guida e Vincite restano solo icona, o il messaggio non ci sta.
    const tight = this.hud.root.classList;
    tight.remove('is-tight');
    let c = this.hud.corners();
    if (vp.compact && c.right - c.left < 170 * u) {
      tight.add('is-tight');
      c = this.hud.corners();
    }
    this.stage = stageLayout(
      { left: c.barLeft, right: c.barRight, top: c.bottom + 6 * u, bottom: this.hud.band().bottom - 6 * u, u },
      { tableW: TABLE_W, tableH: TABLE_H, trackW: RT_W, trackH: RT_H, wheelW: WheelView.halfWidth * 2, wheelH: WheelView.halfHeight * 2 }
    );
    this.view.place(this.stage, u);
    // Il messaggio sta fra i pulsanti in alto, dove c'e' il titolo.
    const style = this.hud.root.style;
    const top = this.hud.root.querySelector<HTMLElement>('.go-hud__exit')!;
    style.setProperty('--rl-u', `${u}px`);
    style.setProperty('--rl-msg-x', `${c.left + 6 * u}px`);
    style.setProperty('--rl-msg-w', `${Math.max(0, c.right - c.left - 12 * u)}px`);
    style.setProperty('--rl-msg-h', `${top.offsetHeight}px`);
    style.setProperty('--rl-msg-y', `${c.bottom - top.offsetHeight}px`);
    this.compose();
  }

  /** Posiziona tappeto, pista e cilindro secondo `zoom` e `trackFade`. */
  private compose(): void {
    const s = this.stage;
    if (!s || !this.view) return;
    const p = ease(this.zoom);
    const mix = (a: number, b: number) => a + (b - a) * p;
    this.wheel.position.set(mix(s.small.x, s.big.x), mix(s.small.y, s.big.y));
    this.wheel.scale.set(mix(s.small.scale, s.big.scale));

    // Il tappeto si scosta a destra e si spegne; al ritorno rientra da li'.
    const away = Math.min(1, p * 1.7);
    const shrink = 1 - 0.1 * away;
    const shift = 0.13 * s.table.w * away;
    const put = (o: Container, x: number, y: number, scale: number, w: number, h: number, alpha: number) => {
      o.alpha = alpha;
      o.visible = alpha > 0.001;
      o.eventMode = alpha > 0.9 ? 'passive' : 'none';
      o.scale.set(scale * shrink);
      o.position.set(x + shift + (w * (1 - shrink)) / 2, y + (h * (1 - shrink)) / 2);
    };
    const t = this.trackFade;
    put(this.tableLayer, s.table.x, s.table.y, s.table.scale, s.table.w, s.table.h, (1 - away) * (1 - t));
    put(this.track, s.track.x, s.track.y, s.track.scale, RT_W * s.track.scale, RT_H * s.track.scale, (1 - away) * t);
    // Schermo basso: la pista aperta prende anche il posto del cilindro piccolo.
    this.wheel.alpha = s.low ? 1 - t * (1 - p) : 1;
    this.wheel.visible = this.wheel.alpha > 0.001;
    this.view.fade(p, t);
  }

  /** Fa avanzare animazioni e attese della disposizione. */
  private moveStage(dt: number): void {
    const still = settings().reducedMotion;
    if (this.phase === 'result' && this.hold > 0) {
      this.hold -= dt;
      if (this.hold <= 0) this.zoomTo = 0;
    }
    let moved = false;
    if (this.zoom !== this.zoomTo) {
      const step = still ? 1 : dt / (ZOOM_TIME * (settings().fastPlay ? 0.6 : 1));
      this.zoom = this.zoomTo > this.zoom ? Math.min(this.zoomTo, this.zoom + step) : Math.max(this.zoomTo, this.zoom - step);
      if (this.zoom === 1) this.setTrack(false, true);
      if (this.zoom === 0) this.tableBack();
      moved = true;
    }
    const fade = this.trackOpen ? 1 : 0;
    if (this.trackFade !== fade) {
      const step = still ? 1 : dt / 0.22;
      this.trackFade = fade > this.trackFade ? Math.min(fade, this.trackFade + step) : Math.max(fade, this.trackFade - step);
      moved = true;
    }
    if (moved) this.compose();
    for (const c of this.losers) c.alpha = Math.max(0, c.alpha - (still ? 1 : dt / 0.5));
    if (this.losers.length && this.losers[0]!.alpha <= 0) this.losers = [];
  }

  /** Il tappeto e' tornato: entra il numero nuovo e il croupier ritira le fiche perse. */
  private tableBack(): void {
    if (this.phase !== 'result') return;
    this.view?.setHistory(this.history, true);
    const wins = new Set(winningIds(this.bets, this.history[0]!));
    this.losers = [...this.stacks].filter(([id]) => !wins.has(id)).map(([, stack]) => stack);
  }

  private setTrack(open: boolean, now = false): void {
    if (this.trackOpen === open) return;
    this.trackOpen = open;
    this.trackMarks.clear();
    if (now) this.trackFade = open ? 1 : 0;
    this.view?.setTrackOpen(open);
    if (this.phase === 'bet') this.hud.message(rs(open ? 'placeTrack' : 'place'));
  }

  private setNear(k: Neighbours): void {
    this.near = k;
    this.view?.setNeighbours(k);
    this.trackMarks.clear();
  }

  /** Accende sulla pista i numeri coperti dall'ultima puntata. */
  private lightTrack(numbers: readonly number[]): void {
    const g = this.trackMarks.clear();
    for (const n of numbers) {
      const i = WHEEL_INDEX[n]!;
      const edge: number[] = [];
      for (const [side, dir] of [[1, 1], [-1, -1]] as const) {
        for (let k = 0; k <= 6; k++) {
          const q = rtPoint((i + dir * (k / 6 - 0.5)) * RT_CELL, side * (RT_BAND / 2 - 3));
          edge.push(q.x, q.y);
        }
      }
      g.poly(edge).fill({ color: PALETTE.gold.hot, alpha: 0.3 }).stroke({ color: PALETTE.gold.hot, width: 4, join: 'round' });
    }
  }

  /** Statistiche dei numeri usciti: si aprono toccando le ultime uscite. */
  private openStats(): void {
    const h = this.history;
    const note = (key: 'statsNone' | 'statsNote') => rulesText(rs(key));
    if (!h.length) {
      showModal({ titleKey: 'game.rouletteStats', body: note('statsNone'), width: 560 });
      return;
    }
    const s = stats(h);
    const cell = (label: string, value: string | number, wide = false) => div(`go-rl-stats__cell${wide ? ' is-wide' : ''}`, el('span', { text: label }), el('b', { text: String(value) }));
    const body = div(
      'go-rl-stats',
      div('go-rl-stats__row', ...h.slice(0, 24).map((n) => el('b', { class: `go-rl__n is-${colorOf(n)}`, text: String(n) }))),
      div(
        'go-rl-stats__grid',
        cell(rs('stSpins'), s.count),
        cell(rs('stRed'), s.red),
        cell(rs('stBlack'), s.black),
        cell(rs('stZero'), s.zero),
        cell(rs('stEven'), s.even),
        cell(rs('stOdd'), s.odd),
        cell('1–18', s.low),
        cell('19–36', s.high),
        cell(rs('hot'), s.hot.join(' · ') || '—', true),
        cell(rs('cold'), s.cold.join(' · ') || '—', true)
      ),
      note('statsNote')
    );
    showModal({ titleKey: 'game.rouletteStats', body, width: 640 });
  }

  async enter(): Promise<void> {
    // Al telefono il cilindro grande e i numeri del tappeto vanno alla
    // definizione vera dello schermo, come le slot (P74).
    game.setSharp(sharpKeeper.state !== 'lowered');
    const long = Math.max(window.screen.width, window.screen.height);
    const short = Math.min(window.screen.width, window.screen.height);
    const full = Math.min(long / 1920, short / 1080) * game.app.renderer.resolution;
    setSceneDensity(Math.min(3, Math.max(1, Math.ceil(full * BIG * 8) / 8)));
    await super.enter();
    this.hud.root.classList.add('go-hud--roulette');
    this.view = new RouletteStageView({
      onTrack: () => this.phase !== 'spin' && this.setTrack(!this.trackOpen),
      onStats: () => this.openStats(),
      onNeighbours: (k) => this.setNear(k),
    });
    this.hud.root.append(this.view.root);
    this.view.setHistory(this.history, false);
    this.view.setNeighbours(this.near);
    this.undoBtn = button(rs('undo'), { variant: 'secondary', size: 'sm', icon: '↺', onClick: () => this.undo() });
    this.clearBtn = button(rs('clear'), { variant: 'secondary', size: 'sm', icon: '✕', onClick: () => this.clearBets() });
    this.repeatBtn = button(rs('repeat'), { variant: 'secondary', size: 'sm', icon: '⟳', onClick: () => this.repeatBets() });
    // In alto a destra e non nella barra: la fila dei nove tagli di fiche
    // occupa gia' la barra, e tre pulsanti in piu' vi diventerebbero illeggibili.
    this.hud.topExtra.append(this.repeatBtn, this.undoBtn, this.clearBtn);
    this.hud.message(rs('place'));
    this.syncControls();
  }

  // ═══════════════════════════════════════════════ PUNTATE

  private syncControls(): void {
    if (this.disposed) return;
    const betting = this.phase === 'bet';
    const any = this.bets.size > 0;
    const ended = this.phase === 'result';
    this.undoBtn.disabled = !betting || this.undoStack.length === 0;
    this.clearBtn.disabled = !betting || !any;
    this.repeatBtn.disabled = !(betting || ended) || !this.lastBets;
    this.hud.setPrimaryEnabled(this.phase !== 'spin');
    this.view?.setStake(betting ? totalStake(this.bets) : 0);
  }

  private deny(msg: string): void {
    sfxDenied();
    this.hud.message(msg, 'warn');
  }

  /**
   * Prova a posare `chips` fiche. O passano tutte o nessuna: un annuncio da
   * nove fiche a meta' sarebbe una puntata che il giocatore non ha chiesto.
   */
  private addChips(chips: readonly { id: string; amount: number }[]): boolean {
    // A giocata finita basta toccare il tappeto: la nuova comincia da sola.
    if (this.phase === 'result' && this.zoom === 0) this.newRound();
    if (this.phase !== 'bet') return false;
    const ceiling = betCeiling();
    const balance = wallet().balance;
    let extra = 0;
    for (const c of chips) {
      const cur = this.bets.get(c.id) ?? 0;
      const max = spotLimit(c.id, ceiling);
      if (cur + c.amount > max) {
        this.deny(rs('overLimit', { max: formatMoney(max) }));
        return false;
      }
      extra += c.amount;
    }
    if (totalStake(this.bets) + extra > balance) {
      this.deny(rs('noMoney'));
      return false;
    }
    for (const c of chips) this.bets.set(c.id, (this.bets.get(c.id) ?? 0) + c.amount);
    this.undoStack.push(chips.map((c) => ({ ...c })));
    sfxChip();
    this.hud.message('');
    this.refreshChips();
    this.syncControls();
    return true;
  }

  private onTableClick(x: number, y: number): void {
    const id = hitTable(x, y);
    if (!id) return;
    this.addChips([{ id, amount: wallet().bet }]);
  }

  private onRacetrackClick(x: number, y: number): void {
    const hit = hitRacetrack(x, y);
    if (!hit) return;
    const chip = wallet().bet;
    const spread: readonly CallChip[] = hit.type === 'number' ? neighboursBet(hit.n, this.near) : CALL_BETS[hit.id];
    const m = expandCall(spread, chip);
    if (!this.addChips([...m].map(([id, amount]) => ({ id, amount })))) return;
    // Si dice subito che cosa si e' puntato e quanto costa: le fiche vanno su
    // piu' numeri, e sul tappeto sembrerebbero messe a caso.
    const amount = formatMoney([...m.values()].reduce((a, v) => a + v, 0));
    this.lightTrack(coveredNumbers(spread));
    if (hit.type === 'number') this.hud.message(rs(`bet${this.near}`, { n: hit.n, amount }));
    else {
      const zone = rs(({ voisins: 'zVoisins', tiers: 'zTiers', orphelins: 'zOrphelins', zero: 'zZero' } as const)[hit.id]);
      this.hud.message(rs('betZone', { zone, k: spread.reduce((a, c) => a + c.units, 0), amount }));
    }
  }

  private undo(): void {
    if (this.phase !== 'bet') return;
    const last = this.undoStack.pop();
    if (!last) return;
    this.trackMarks.clear();
    for (const c of last) {
      const left = (this.bets.get(c.id) ?? 0) - c.amount;
      if (left > 0) this.bets.set(c.id, left);
      else this.bets.delete(c.id);
    }
    sfxChip();
    this.refreshChips();
    this.syncControls();
  }

  private clearBets(): void {
    if (this.phase !== 'bet') return;
    this.bets.clear();
    this.undoStack.length = 0;
    this.trackMarks.clear();
    sfxChip();
    this.refreshChips();
    this.syncControls();
  }

  private repeatBets(): void {
    if (!this.lastBets) return;
    if (this.phase === 'result') this.newRound();
    if (this.phase !== 'bet') return;
    this.bets.clear();
    this.undoStack.length = 0;
    this.addChips([...this.lastBets].map(([id, amount]) => ({ id, amount })));
  }

  /** Allinea le pile di fiche alla mappa delle puntate. */
  private refreshChips(): void {
    for (const [id, stack] of this.stacks) {
      if (!this.bets.has(id)) {
        stack.destroy();
        this.stacks.delete(id);
      }
    }
    for (const [id, amount] of this.bets) {
      let stack = this.stacks.get(id);
      if (!stack) {
        stack = new ChipStack(0.62);
        const p = anchorOf(id);
        stack.position.set(p.x, p.y);
        this.chips.addChild(stack);
        this.stacks.set(id, stack);
      }
      if (stack.value !== amount) stack.set(amount);
    }
  }

  // ═══════════════════════════════════════════════ GIOCATA

  private onPrimary(): void {
    if (this.phase === 'spin') return;
    if (this.phase === 'result') {
      this.newRound();
      return;
    }
    this.spin();
  }

  private newRound(): void {
    // Chi ha fretta non aspetta: il cilindro torna subito al suo posto.
    if (this.zoom > 0 || this.zoomTo > 0) this.view?.setHistory(this.history, false);
    this.phase = 'bet';
    this.hold = 0;
    this.zoomTo = 0;
    this.losers = [];
    this.bets.clear();
    this.undoStack.length = 0;
    this.refreshChips();
    this.marks.clear();
    this.hud.setWin(0);
    this.hud.setPrimary(rs('spin'));
    this.hud.lockBet(false);
    this.hud.message(rs('place'));
    this.syncControls();
  }

  private spin(): void {
    const stake = totalStake(this.bets);
    if (stake <= 0) {
      this.deny(rs('noBets'));
      return;
    }
    if (!this.placeBet(stake)) {
      this.deny(rs('noMoney'));
      return;
    }
    this.lastBets = new Map(this.bets);
    this.roundActive = true;
    this.phase = 'spin';
    this.marks.clear();
    this.zoomTo = 1;
    this.view?.showBet(stake, this.history);
    this.hud.lockBet(true);
    this.hud.setWin(0);
    this.hud.message(rs('noMoreBets'));
    this.syncControls();
    sfxBetConfirm();

    // Il numero PRIMA del moto: l'animazione lo recita, non lo decide.
    const n = this.rng.int(POCKETS);
    this.drawn = n;

    const s = settings();
    // Lancio lungo e pochi giri: la frenata e' una cubica, quindi la velocita'
    // di partenza vale ~3 × giri/durata. A 7 s e 4 giri l'occhio segue la
    // pallina invece di vedere una scia (con 4,6 s e 5 giri era quasi il doppio).
    const duration = s.reducedMotion ? 0.45 : s.fastPlay ? 3.5 : 7;
    const settle = s.reducedMotion ? 0.1 : s.fastPlay ? 0.9 : 1.8;
    const ball0 = this.restRel === null ? this.wheel.rotorAngle - Math.PI / 2 : this.wheel.rotorAngle + this.restRel;
    const plan = planSpin(n, this.wheel.rotorAngle, ball0, {
      duration,
      settle,
      rotorTurns: s.reducedMotion ? 0.35 : 1.4,
      ballTurns: s.reducedMotion ? 1 : s.fastPlay ? 3 : 4,
    });
    this.anim = { plan, t: 0 };
    this.dropped = false;
    this.restRel = null;
    this.lastTickSlot = Math.floor((this.wheel.rotorAngle + ball0) / (TAU / DEFLECTORS));
  }

  /** La pallina e' nella casella: da qui l'esito e' pubblico e pagabile. */
  private land(): void {
    if (this.disposed || this.drawn === null) return;
    const n = this.drawn;
    const stake = this.openStake;
    const payout = grossPayout(this.bets, n);
    const wins = winningIds(this.bets, n);

    this.phase = 'result';
    this.settle(stake, payout);
    this.roundActive = false;
    this.drawn = null;
    // Momenti per i riconoscimenti: pieno vinto, vincita con lo zero.
    for (const kind of rouletteEvents(n, wins)) bus.emit('game:event', { game: this.gameId, kind });

    this.history.unshift(n);
    this.view?.showResult(n, payout, stake);
    this.hold = holdTime(payout > 0, settings().fastPlay);
    this.markWinners(n, wins);

    const color = rs(colorOf(n) === 'red' ? 'red' : colorOf(n) === 'black' ? 'black' : 'green');
    this.hud.setWin(payout);
    this.hud.setPrimary(rs('newRound'));
    this.hud.message(
      payout > 0 ? rs('win', { n, color, amount: formatMoney(payout) }) : rs('lose', { n, color }),
      payout > 0 ? 'win' : 'info'
    );
    this.syncControls();

    const p = this.wheel.pocketPoint(pocketAngle(WHEEL_INDEX[n]!));
    if (payout > 0) {
      this.party = 2.4;
      // Attorno al numero in grande, non sulla pallina: deve vedersi dove e' caduta.
      this.presenter.celebrate(payout, Math.max(1, stake), this.view?.numberBox() ?? { x: p.x, y: p.y, w: 0, h: 0 });
      sfxConfirm();
    } else sfxLose();
  }

  /** Evidenzia la casella uscita sul tappeto e le pile vincenti. */
  private markWinners(n: number, wins: readonly string[]): void {
    const g = this.marks.clear();
    const r = cellRect(n);
    g.roundRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, 8).stroke({ color: PALETTE.gold.hot, width: 4, alpha: 0.95 });
    for (const id of wins) {
      const p = anchorOf(id);
      g.circle(p.x, p.y, 34).stroke({ color: PALETTE.win.core, width: 4, alpha: 0.9 });
    }
  }

  protected resolvePending(): void {
    // Il numero e' gia' estratto da prima dell'animazione: uscire a meta'
    // non annulla nulla, paga quello che il cilindro ha gia' deciso.
    const n = this.drawn;
    this.drawn = null;
    this.anim = null;
    this.settle(this.openStake, n === null ? 0 : grossPayout(this.bets, n));
  }

  // ═══════════════════════════════════════════════ MOTO

  protected tick(dt: number): void {
    if (this.disposed) return;
    this.clock += dt;
    this.moveStage(dt);
    this.watchSharpness();
    this.party = Math.max(0, this.party - dt);
    this.wheel.setLamps(settings().reducedMotion ? 'still' : this.phase === 'spin' ? 'spin' : this.party > 0 ? 'win' : 'idle', this.clock);
    const anim = this.anim;
    if (anim) {
      anim.t += dt;
      const total = totalTime(anim.plan);
      const b = ballAt(anim.plan, anim.t);
      this.wheel.setRotor(rotorAt(anim.plan, anim.t));
      // All'inizio il croupier la rilancia: non salta dalla casella alla gola.
      this.wheel.setBall(b.angle, b, Math.min(1, anim.t / 0.2));
      if (b.inPocket && !this.dropped) {
        this.dropped = true;
        sfxBallDrop();
      }
      this.deflectorTicks(b.angle, b.radius);
      if (this.phase === 'spin' && anim.t >= anim.plan.duration) {
        this.restRel = b.rel;
        this.land();
      }
      if (anim.t >= total) {
        this.restRel = b.rel;
        this.anim = null;
      }
      return;
    }
    // Riposo: il cilindro continua a girare piano e la pallina resta nella
    // sua casella. E' la prova visibile che il risultato non e' un cartello.
    if (!settings().reducedMotion) {
      this.wheel.setRotor(this.wheel.rotorAngle + dt * 0.14);
      if (this.restRel !== null) this.wheel.setBall(this.wheel.rotorAngle + this.restRel);
    }
  }

  /** Come nelle slot: se a definizione piena il telefono scatta, si torna a quella normale. */
  private watchSharpness(): void {
    const now = performance.now();
    const dt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    if (!game.viewport.compact || window.devicePixelRatio <= 2) return;
    if (this.phase === 'spin') {
      const change = sharpKeeper.frame(dt);
      if (change) this.sharpNext = change === 'restore';
    } else if (this.sharpNext !== null && this.zoom === 0) {
      game.setSharp(this.sharpNext);
      this.sharpNext = null;
    }
  }

  /** Tic della pallina sui deflettori, con il tono legato alla velocita'. */
  private deflectorTicks(angle: number, radius: number): void {
    const step = TAU / DEFLECTORS;
    const slot = Math.floor(angle / step);
    if (slot === this.lastTickSlot) return;
    const crossed = Math.abs(slot - this.lastTickSlot);
    this.lastTickSlot = slot;
    if (this.clock - this.lastTickAt < 0.05) return;
    this.lastTickAt = this.clock;
    // Piu' la pallina e' bassa e lenta, piu' il tono scende: la frenata si
    // sente prima di vedersi.
    const fast = Math.min(1, crossed / 2);
    const low = Math.max(0, Math.min(1, (radius - POCKET_R) / (TRACK_R - POCKET_R)));
    sfxBallTick(0.65 + fast * 0.5 + low * 0.35);
  }

  // ═══════════════════════════════════════════════ REGOLE

  protected tutorialGame(): TutorialStep[] {
    return [
      { title: rs('tutTableT'), text: rs('tutTableX'), target: this.pixiTarget(() => this.tableLayer) },
      { title: rs('tutWheelT'), text: rs('tutWheelX'), target: this.pixiTarget(() => this.wheel) },
      { title: rs('tutTrackT'), text: rs('tutTrackX'), target: '.go-rl__track' },
      { title: rs('tutStatsT'), text: rs('tutStatsX'), target: '.go-rl__last' },
      { title: rs('tutToolsT'), text: rs('tutToolsX'), target: '.go-hud__top-extra' },
    ];
  }

  protected rules(): Node {
    const pay = [
      ['kStraight', '35:1'],
      ['kSplit', '17:1'],
      ['kStreet', '11:1'],
      ['kTrio', '11:1'],
      ['kCorner', '8:1'],
      ['kBasket', '8:1'],
      ['kLine', '5:1'],
      ['kColumn', '2:1'],
      ['kDozen', '2:1'],
      ['kEven', '1:1'],
    ] as const;
    return rulesPage(
      rulesHero(this.gameId),
      rulesSection('ruby', 'sparkles', rs('rulesTitle'), rulesText(rs('rulesIntro'))),
      rulesSection('gold', 'coin', rs('rulesPays'), rulesOdds(pay.map(([key, odds]) => [odds, rs(key)] as const))),
      rulesSection(
        'violet',
        'game-die',
        rs('rulesKnow'),
        rulesBullets([rs('rulesLimit'), rs('rulesZero'), rs('rulesFair')])
      )
    );
  }

  dispose(): void {
    // Prima di tutto: ogni callback residuo deve trovare la scena "morta".
    this.disposed = true;
    this.anim = null;
    for (const s of this.stacks.values()) s.destroy();
    this.stacks.clear();
    this.losers = [];
    this.view = null;
    setSceneDensity(null);
    game.setSharp(false);
    super.dispose();
  }
}

