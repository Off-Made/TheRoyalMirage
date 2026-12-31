/**
 * THE ROYAL MIRAGE — Il tavolo privé del baccarat (Punto Banco)
 *
 *   world
 *   ├─ table     velluto lapis, segnapunti, tre aree di puntata (una texture)
 *   ├─ roads     Big Road e Bead Plate, ridisegnati a ogni colpo
 *   ├─ shoe      il sabot da 8 mazzi, al centro fra le due mani
 *   ├─ areas     zone cliccabili Punto / Pareggio / Banco con le loro fiche
 *   └─ cards     le carte del colpo in corso
 *
 * ── Il colpo e' deciso prima di essere mostrato ──
 * Al click su "Distribuisci" `playCoup` estrae dal sabot TUTTE le carte e
 * stabilisce il vincitore; la scena poi le recita una alla volta,
 * nell'ordine reale (Punto, Banco, Punto, Banco, terza del Punto, terza
 * del Banco). E' il rituale che vende il tavolo: il giocatore non decide
 * nulla, ma guarda il destino arrivare carta per carta. Siccome l'esito e'
 * gia' noto, `resolvePending()` puo' pagarlo subito se si esce a meta'.
 *
 * ── Contabilita' ──
 * Le fiche posate sul tappeto NON escono dal portafoglio: escono tutte
 * insieme con un solo `placeBet(totale)` alla distribuzione, e tornano con
 * un solo `settle`. La tavola (`BetBoard`) impedisce di posare piu' fiche
 * del saldo, cosi' quel `placeBet` non puo' fallire per una puntata che il
 * giocatore ha costruito un gettone alla volta.
 *
 * ── Dove stanno le cose ──
 * Lo decide `stage.ts`, per computer e telefono; `arrange()` ci porta tutto.
 */

import { Container, Graphics, Rectangle, Sprite, type Text, type Texture } from 'pixi.js';
import { gsap } from 'gsap';
import { GameScene, type SceneHudOptions } from '@/games/common/GameScene';
import { FONT_STACK } from '@/core/fonts';
import { makeText } from '@/games/common/text';
import { Pill, glide } from '@/games/common/pill';
import { fitTable } from '@/games/common/fitTable';
import { type Viewport } from '@/core/App';
import { getLanguage } from '@/i18n';
import { button } from '@/ui/dom/el';
import { settings, wallet } from '@/state/store';
import { formatMoney } from '@/state/wallet';
import { bake } from '@/art/textureCache';
import { PALETTE, css, rgba } from '@/art/palette';
import { type Ctx, roundRectPath, setGlow, clearGlow } from '@/art/materials';
import { gameById } from '@/games/registry';
import { defaultRng } from '@/games/slots/engine/rng';
import { Shoe } from '@/games/cards/card';
import { CardView } from '@/games/cards/CardView';
import { CARD_W, warmCardTextures } from '@/games/cards/art';
import { CHIP_SIZE, ChipStack } from '@/games/cards/chips';
import { FELT_COBALT, brassEdge, cardSlot, embossedText, goldArc, leatherRail, makeShoe, velvet, SHOE_MOUTH } from '@/games/cards/table';
import { sfxBetConfirm, sfxCardDeal, sfxChip, sfxLose } from '@/audio/synth';
import {
  AREAS,
  type BetArea,
  type Bets,
  type Coup,
  type Outcome,
  type Side,
  beadPlate,
  bigRoad,
  handTotal,
  payout,
  playCoup,
} from './rules';
import { bus } from '@/state/events';
import { baccaratEvents } from '@/games/common/gameEvents';
import { BetBoard, recital, roadWindow } from './board';
import { baccaratStage, CHIP_D, CIRCLE_R, type BaccaratStage, type Road } from './stage';
import { bs } from './strings';
import type { TutorialStep } from '@/ui/dom/Tutorial';
import { rulesFootnote, rulesHero, rulesPage, rulesSection, rulesTerms, rulesText } from '@/games/common/rulesLayout';


/** Scala a cui `ChipStack` disegna le sue fiche. */
const STACK_K = 0.8;
/** Sabot: scala, e punto da cui arrivano le carte quando non ci sta. */
const SHOE_K = 0.8;

const AREA_TONE: Record<BetArea, number> = {
  player: PALETTE.accent.sapphire.core,
  tie: PALETTE.win.core,
  banker: PALETTE.red.core,
};
const SIDE_TONE: Record<Outcome, number> = {
  P: PALETTE.accent.sapphire.light,
  B: PALETTE.red.light,
  T: PALETTE.win.light,
};

type Phase = 'idle' | 'dealing';

interface Pending {
  token: number;
  coup: Coup;
  bets: Bets;
  stake: number;
}

export class BaccaratScene extends GameScene {
  readonly name = 'baccarat';
  readonly gameId = 'baccarat' as const;
  protected backdropDim = 0.42;
  /** Il tavolo sta nel salone: lo stesso fondale di tutti i tavoli. */

  private readonly rng = defaultRng();
  private readonly shoe = new Shoe(this.rng, { decks: 8, penetration: 0.94 });
  private readonly board = new BetBoard();
  private phase: Phase = 'idle';
  private token = 0;
  private pending: Pending | null = null;
  /** Esiti del sabot in corso, per i segnapunti. Si azzerano al rimescolo. */
  private results: Outcome[] = [];

  private stage: BaccaratStage = baccaratStage(fitTable(1840, 826, false));
  private table!: Sprite;
  private hits = {} as Record<BetArea, Container>;
  private wins = {} as Record<BetArea, Text>;

  private shoeSprite!: Sprite;
  private roads = new Container();
  private cardsLayer = new Container();
  private hands: Record<Side, CardView[]> = { P: [], B: [] };
  /** Carte in volo: `arrange` non le tocca, arrivano da sole. */
  private flying = new Set<CardView>();
  private stacks = {} as Record<BetArea, ChipStack>;
  private glows = {} as Record<BetArea, Graphics>;
  /** Importo totale posato su ogni area: la pila da sola si ricompone nei tagli e non dice "quanto". */
  private amounts = {} as Record<BetArea, Pill>;
  private badges = {} as Record<Side, Pill>;

  private clearBtn: HTMLButtonElement | null = null;
  private undoBtn: HTMLButtonElement | null = null;
  private rebetBtn: HTMLButtonElement | null = null;

  protected hudOptions(): SceneHudOptions {
    return { primaryLabel: bs('deal'), onPrimary: () => void this.deal(), betMode: 'chips', betLabel: bs('chipLabel') };
  }

  protected build(): void {
    this.table = new Sprite(tableTexture(this.stage));
    this.shoeSprite = makeShoe();
    this.shoeSprite.scale.set(SHOE_K);

    const areas = new Container();
    for (const a of AREAS) {
      this.glows[a] = new Graphics();
      this.glows[a].alpha = 0;

      // La zona cliccabile e' l'intera area disegnata: un bersaglio piccolo
      // sul tappeto e' il motivo numero uno delle puntate "sbagliate".
      const hit = new Container();
      hit.eventMode = 'static';
      hit.cursor = 'pointer';
      hit.on('pointertap', () => this.placeChip(a));
      hit.label = `area-${a}`;
      this.hits[a] = hit;

      this.stacks[a] = new ChipStack(STACK_K, 14);
      this.stacks[a].scale.set(CHIP_D / (CHIP_SIZE * STACK_K));
      this.amounts[a] = new Pill(PALETTE.gold.light);
      this.amounts[a].visible = false;
      const tone = SIDE_TONE[a === 'player' ? 'P' : a === 'banker' ? 'B' : 'T'];
      this.wins[a] = makeText('0', 'value', 58, { fill: tone });
      // Le fiche non prendono il tocco: va al blocco sotto, che ne aggiunge
      // un'altra. Prima lo fermavano loro (P86).
      for (const quiet of [this.glows[a], this.stacks[a], this.amounts[a], this.wins[a]]) quiet.eventMode = 'none';
      areas.addChild(this.glows[a], hit, this.wins[a], this.stacks[a], this.amounts[a]);
    }
    for (const side of ['P', 'B'] as const) {
      this.badges[side] = new Pill(SIDE_TONE[side]);
      this.badges[side].visible = false;
    }
    this.cardsLayer.eventMode = 'none';

    this.world.addChild(this.table, this.roads, areas, this.shoeSprite, this.cardsLayer, this.badges.P, this.badges.B);
    this.arrange();
  }

  // ═══════════════════════════════════════════════ DISPOSIZIONE

  protected override fitWorld(vp: Viewport): void {
    const a = this.tableArea(vp);
    if (!a) return;
    const f = fitTable(a.w, a.h, vp.compact);
    this.placeWorld(f.k, a.x + f.dx, a.y + f.dy, f.stretch);
    if (f.kind === this.stage.kind && f.w === this.stage.w) return;
    this.stage = baccaratStage(f);
    this.table.texture = tableTexture(this.stage);
    this.arrange();
  }

  private arrange(): void {
    const st = this.stage;
    this.shoeSprite.visible = !!st.shoe;
    if (st.shoe) this.shoeSprite.position.set(st.shoe.x, st.shoe.y);
    for (const a of AREAS) {
      const r = st.areas[a];
      this.glows[a]
        .clear()
        .roundRect(r.x, r.y, r.w, r.h, 26)
        .fill({ color: PALETTE.gold.light, alpha: 0.1 })
        .roundRect(r.x, r.y, r.w, r.h, 26)
        .stroke({ color: PALETTE.gold.hot, width: 5 });
      this.hits[a].hitArea = new Rectangle(r.x, r.y, r.w, r.h);
      this.stacks[a].position.set(r.chips.x, r.chips.y);
      this.amounts[a].place(r.chips.x, r.amountY, 25, false, 0);
      this.wins[a].visible = !!r.wins;
      if (r.wins) this.wins[a].position.set(r.wins.x, r.wins.y - 18);
    }
    for (const side of ['P', 'B'] as const) {
      const p = st.totals[side];
      this.badges[side].place(p.x, p.y, p.size, false, 0);
      this.arrangeHand(side, 0);
      if (this.hands[side].length) this.updateBadge(side);
    }
    this.drawRoads();
  }

  private arrangeHand(side: Side, dur: number): void {
    const spots = this.stage.cards(side, this.hands[side].length);
    this.hands[side].forEach((v, i) => {
      if (this.flying.has(v)) return;
      glide(v, spots[i]! as unknown as Record<string, number>, dur * this.speed);
      v.scale.set(this.stage.cardW / CARD_W);
    });
  }

  /** Cuoce il mazzo a tavolo fermo. Vedi `BlackjackScene.tick`. */
  protected tick(): void {
    if (!this.roundActive) warmCardTextures(2);
    this.watchSharpness(this.phase === 'dealing');
  }

  async enter(): Promise<void> {
    this.sharpArt(1.1);
    await super.enter();
    const mk = (label: string, icon: string, fn: () => void) => {
      const b = button(label, { variant: 'secondary', size: 'sm', icon, onClick: fn });
      // In alto a destra: la barra in basso e' gia' occupata dai nove gettoni.
      this.hud.topExtra.append(b);
      return b;
    };
    this.undoBtn = mk(bs('undo'), '↺', () => this.undoChip());
    this.clearBtn = mk(bs('clear'), '✕', () => this.clearBets());
    this.rebetBtn = mk(bs('rebet'), '⟳', () => this.rebet());
    this.refreshControls();
    this.hud.message(bs('placeBets'));
  }

  // ═══════════════════════════════════════════════ STATO

  private get disposed(): boolean {
    return this.root.destroyed;
  }

  private alive(t: number): boolean {
    return !this.disposed && this.token === t;
  }

  private get speed(): number {
    if (settings().reducedMotion) return 0.05;
    return settings().fastPlay ? 0.55 : 1;
  }

  /** Attesa interrompibile dall'uscita: risolve comunque, chi aspetta controlla `alive`. */
  private pause(sec: number): Promise<void> {
    return new Promise((res) => {
      if (this.disposed) return res();
      gsap.delayedCall(sec * this.speed, res);
    });
  }

  private refreshControls(): void {
    const idle = this.phase === 'idle';
    this.hud.setPrimaryEnabled(idle);
    this.hud.lockBet(!idle);
    if (this.clearBtn) this.clearBtn.disabled = !idle || this.board.empty;
    if (this.undoBtn) this.undoBtn.disabled = !idle || !this.board.canUndo;
    if (this.rebetBtn) this.rebetBtn.disabled = !idle || !this.board.last || !this.board.empty;
  }

  private syncStacks(bets: Bets = this.board.bets): void {
    for (const a of AREAS) {
      this.stacks[a].set(bets[a], !settings().reducedMotion);
      this.amounts[a].visible = bets[a] > 0;
      this.amounts[a].set(formatMoney(bets[a]), PALETTE.text.strong);
    }
  }

  private showTableTotal(): void {
    const t = this.board.total;
    this.hud.message(t > 0 ? `${bs('onTable')}: ${formatMoney(t)}` : bs('placeBets'));
  }

  // ═══════════════════════════════════════════════ PUNTATE

  private placeChip(area: BetArea): void {
    if (this.phase !== 'idle') return;
    this.resetResultView();
    const res = this.board.add(area, wallet().bet, wallet().balance);
    if (res !== 'ok') {
      this.hud.message(bs('insufficient'), 'warn');
      return;
    }
    sfxChip();
    this.syncStacks();
    this.showTableTotal();
    this.refreshControls();
  }

  /** Toglie l'ultima fiche posata (non l'intera area). */
  private undoChip(): void {
    if (this.phase !== 'idle' || !this.board.undo()) return;
    sfxChip();
    this.syncStacks();
    this.showTableTotal();
    this.refreshControls();
  }

  private clearBets(): void {
    if (this.phase !== 'idle' || this.board.empty) return;
    this.board.clear();
    this.syncStacks();
    this.hud.message(bs('cleared'));
    this.refreshControls();
  }

  private rebet(): void {
    if (this.phase !== 'idle') return;
    this.resetResultView();
    const r = this.board.rebet(wallet().balance);
    if (r === 'none') return this.hud.message(bs('noPrevious'), 'warn');
    if (r === 'insufficient') return this.hud.message(bs('insufficient'), 'warn');
    sfxChip();
    this.syncStacks();
    this.showTableTotal();
    this.refreshControls();
  }

  /** Il primo gesto dopo un colpo spegne l'evidenziazione del vincitore. */
  private resetResultView(): void {
    for (const a of AREAS) {
      gsap.killTweensOf(this.glows[a]);
      this.glows[a].alpha = 0;
    }
  }

  // ═══════════════════════════════════════════════ IL COLPO

  private async deal(): Promise<void> {
    if (this.phase !== 'idle') return;
    if (this.board.empty) {
      this.hud.message(bs('noBets'), 'warn');
      return;
    }
    const stake = this.board.total;
    if (!this.placeBet(stake)) {
      this.hud.message(bs('insufficient'), 'warn');
      return;
    }
    // Rimescolo solo FRA un colpo e l'altro; con lui ricominciano i segnapunti.
    const shuffled = this.shoe.shuffleIfNeeded();
    if (shuffled) {
      this.results = [];
      this.drawRoads();
    }
    const t = ++this.token;
    const bets = this.board.commit();
    const coup = playCoup(() => this.shoe.draw());
    this.pending = { token: t, coup, bets, stake };
    this.roundActive = true;
    this.phase = 'dealing';
    sfxBetConfirm();
    this.resetResultView();
    this.syncStacks(bets);
    this.hud.setWin(0);
    this.hud.message(shuffled ? bs('shuffling') : bs('dealing'));
    this.refreshControls();

    await this.sweepCards();
    if (!this.alive(t)) return;
    for (const s of ['P', 'B'] as const) this.badges[s].visible = false;

    const steps = recital(coup);
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i]!;
      if (st.slot === 2) {
        this.hud.message(bs(st.side === 'P' ? 'thirdPlayer' : 'thirdBanker'));
        await this.pause(0.45);
        if (!this.alive(t)) return;
      }
      await this.dealCard(st.side, st.card);
      if (!this.alive(t)) return;
      this.updateBadge(st.side);
      if (i === 3) {
        if (coup.natural) this.hud.message(bs('natural'), 'win');
        await this.pause(coup.natural ? 0.7 : 0.35);
        if (!this.alive(t)) return;
      }
    }
    await this.pause(0.3);
    if (!this.alive(t)) return;
    this.finishCoup(t);
  }

  /** Salda il colpo UNA volta: dalla fine del rituale o da `resolvePending`. */
  private settleOnce(): Pending | null {
    const p = this.pending;
    if (!p) return null;
    this.pending = null;
    this.settle(p.stake, payout(p.bets, p.coup.winner));
    this.roundActive = false;
    // Momento per i riconoscimenti: puntata sul pareggio vinta.
    for (const kind of baccaratEvents(p.bets, p.coup.winner)) bus.emit('game:event', { game: this.gameId, kind });
    return p;
  }

  private finishCoup(t: number): void {
    const p = this.pending;
    if (!p || p.token !== t) return;
    this.settleOnce();
    const { coup, bets, stake } = p;
    const won = payout(bets, coup.winner);
    this.results.push(coup.winner);
    this.drawRoads();

    const v = { p: coup.playerTotal, b: coup.bankerTotal };
    const line = coup.winner === 'P' ? bs('winPlayer', v) : coup.winner === 'B' ? bs('winBanker', v) : bs('winTie', v);
    this.hud.message(won === 0 ? `${line} · ${bs('lost')}` : line, won > stake ? 'win' : won === 0 ? 'warn' : 'info');
    this.hud.setWin(won);

    // L'area vincente pulsa; le fiche perse spariscono, le vincenti restano.
    const winArea: BetArea = coup.winner === 'P' ? 'player' : coup.winner === 'B' ? 'banker' : 'tie';
    const g = this.glows[winArea];
    g.alpha = 1;
    if (!settings().reducedMotion) gsap.to(g, { alpha: 0.35, duration: 0.6, yoyo: true, repeat: 5, ease: 'sine.inOut' });
    for (const a of AREAS) {
      const back = payout({ player: 0, banker: 0, tie: 0, [a]: bets[a] } as Bets, coup.winner);
      this.stacks[a].set(back, false);
      this.amounts[a].visible = back > 0;
      this.amounts[a].set(formatMoney(back), PALETTE.text.strong);
    }
    const winSide = coup.winner === 'T' ? null : coup.winner;
    if (winSide) for (const c of this.hands[winSide]) c.setGlow(true, !settings().reducedMotion);

    this.phase = 'idle';
    this.refreshControls();
    if (won > stake) {
      const at = this.fx.toLocal({ x: this.stage.w / 2, y: this.stage.winY }, this.world);
      void this.presenter.present(won, stake, { x: at.x, y: at.y });
    }
    else if (won === 0) sfxLose();
    else sfxChip();
    // Le fiche restituite tornano al giocatore: il tappeto si svuota.
    gsap.delayedCall(1.6 * this.speed, () => {
      if (this.disposed || this.phase !== 'idle' || this.token !== t || !this.board.empty) return;
      this.syncStacks(this.board.bets);
    });
  }

  protected resolvePending(): void {
    // L'esito e' gia' scritto nel colpo: uscire non deve cambiarlo.
    if (!this.pending) return;
    const p = this.settleOnce();
    if (p) this.results.push(p.coup.winner);
    this.token++;
    this.phase = 'idle';
  }

  // ═══════════════════════════════════════════════ CARTE

  /** Bocca del sabot; con lo schermo basso le carte arrivano dall'alto, al centro. */
  private mouth(): { x: number; y: number } {
    const s = this.stage.shoe;
    return s ? { x: s.x + SHOE_MOUTH.x * SHOE_K, y: s.y + SHOE_MOUTH.y * SHOE_K } : { x: this.stage.w / 2, y: -60 };
  }

  private async dealCard(side: Side, card: Coup['player'][number]): Promise<void> {
    const hand = this.hands[side];
    const v = new CardView(card, { width: this.stage.cardW });
    v.rotation = side === 'P' ? -0.4 : 0.4;
    this.cardsLayer.addChild(v);
    hand.push(v);
    this.flying.add(v);
    // La terza carta: le prime due si stringono per farle posto.
    this.arrangeHand(side, 0.3);
    const stage = this.stage;
    const to = stage.cards(side, hand.length)[hand.length - 1]!;
    sfxCardDeal();
    await v.deal({ from: this.mouth(), to, flip: true, arc: stage.kind === 'low' ? -10 : -70, duration: 0.5 * this.speed });
    this.flying.delete(v);
    if (stage !== this.stage && !this.disposed) this.arrange();
  }

  private updateBadge(side: Side): void {
    const cs = this.hands[side].flatMap((v) => (v.card ? [v.card] : []));
    const total = handTotal(cs);
    this.badges[side].visible = true;
    this.badges[side].set(this.stage.kind === 'low' ? String(total) : `${bs('totalLabel')} ${total}`, PALETTE.text.strong);
  }

  private async sweepCards(): Promise<void> {
    const all = [...this.hands.P, ...this.hands.B];
    this.hands = { P: [], B: [] };
    if (all.length && !settings().reducedMotion) {
      const pit = { x: this.stage.w / 2, y: this.stage.kind === 'low' ? -80 : 150 };
      await Promise.all(all.map((c, i) => c.sweep(pit, i * 0.03, 0.35)));
    }
    for (const c of all) if (!c.destroyed) c.destroy();
  }

  // ═══════════════════════════════════════════════ SEGNAPUNTI

  /**
   * Ridisegna i due tabelloni dai dati delle regole (`beadPlate`, `bigRoad`):
   * nessuna logica di impaginazione qui, solo pallini nelle celle date.
   */
  private drawRoads(): void {
    for (const c of this.roads.removeChildren()) c.destroy({ children: true });
    const { bead, big, areas, kind } = this.stage;
    for (const a of AREAS) {
      const who = a === 'player' ? 'P' : a === 'banker' ? 'B' : 'T';
      if (areas[a].wins) this.wins[a].text = String(this.results.filter((o) => o === who).length);
    }
    const g = new Graphics();
    this.roads.addChild(g);
    const at = (r: Road, col: number, row: number) => ({ x: r.x + (col + 0.5) * r.cell, y: r.y + (row + 0.5) * r.cell });

    const beads = beadPlate(this.results, bead.rows);
    const beadCols = beads.length ? beads[beads.length - 1]!.col + 1 : 0;
    const b0 = roadWindow(beadCols, bead.cols);
    for (const b of beads) {
      if (b.col < b0) continue;
      const { x, y } = at(bead, b.col - b0, b.row);
      g.circle(x, y, bead.cell * (big ? 0.41 : 0.36)).fill({ color: SIDE_TONE[b.outcome] });
      if (kind !== 'desk') continue;
      // Dal computer c'e' posto per l'iniziale, come sui tabelloni veri.
      const who = b.outcome === 'T' ? '=' : bs(b.outcome === 'P' ? 'player' : 'banker').charAt(0);
      const n = makeText(who, 'value', 21, { fill: PALETTE.plum.abyss });
      n.position.set(x, y);
      this.roads.addChild(n);
    }
    if (!big) return;

    const r = big.cell * 0.34;
    const cells = bigRoad(this.results, big.rows);
    const roadCols = cells.reduce((m, c) => Math.max(m, c.col + 1), 0);
    const c0 = roadWindow(roadCols, big.cols);
    for (const c of cells) {
      if (c.col < c0) continue;
      const { x, y } = at(big, c.col - c0, c.row);
      g.circle(x, y, r).stroke({ color: SIDE_TONE[c.winner], width: r * 0.42 });
      if (c.ties > 0) {
        g.moveTo(x - r, y + r).lineTo(x + r, y - r).stroke({ color: PALETTE.win.light, width: 3 });
        if (c.ties > 1) {
          const n = makeText(String(c.ties), 'value', big.cell * 0.5, { fill: PALETTE.win.light });
          n.position.set(x, y);
          this.roads.addChild(n);
        }
      }
    }
  }

  // ═══════════════════════════════════════════════ REGOLE

  protected tutorialGame(): TutorialStep[] {
    return [
      { title: bs('tutBetT'), text: bs('tutBetX'), target: this.zone((st) => [st.areas.player.x, st.areas.player.y, st.areas.banker.x + st.areas.banker.w, st.areas.player.y + st.areas.player.h]) },
      { title: bs('tutCardsT'), text: bs('tutCardsX'), target: this.zone((st) => (st.names ? [st.names.P.x - 100, st.winY - 125, st.names.B.x + 100, st.winY + 125] : [st.areas.player.x, st.areas.player.y, st.areas.banker.x + st.areas.banker.w, st.areas.player.y + st.areas.player.h])) },
      {
        title: bs('tutRoadsT'),
        text: bs('tutRoadsX'),
        target: this.zone(({ bead, big, titleY }) => [bead.x - 6, bead.y - 6, (big ?? bead).x + (big ?? bead).cols * bead.cell + 6, big ? titleY + 18 : bead.y + bead.cell + 6]),
      },
    ];
  }

  /** Bersaglio del tutorial, dai bordi (sinistra, alto, destra, basso) nella disposizione del momento. */
  private zone(edges: (st: BaccaratStage) => [number, number, number, number]): ReturnType<BaccaratScene['designTarget']> {
    return () => {
      const [l, t, r, b] = edges(this.stage);
      return this.designTarget(l, t, r - l, b - t)();
    };
  }

  protected rules(): Node {
    const tableau: [string, 'rulesTableau0' | 'rulesTableau3' | 'rulesTableau4' | 'rulesTableau5' | 'rulesTableau6' | 'rulesTableau7'][] = [
      ['0–2', 'rulesTableau0'],
      ['3', 'rulesTableau3'],
      ['4', 'rulesTableau4'],
      ['5', 'rulesTableau5'],
      ['6', 'rulesTableau6'],
      ['7', 'rulesTableau7'],
    ];
    return rulesPage(
      rulesHero(this.gameId),
      rulesSection('ruby', 'diamond-suit', bs('rulesHow'), rulesText(bs('rulesHow1')), rulesText(bs('rulesHow2'))),
      rulesSection('gold', 'coin', bs('rulesPays'), rulesTerms([bs('rulesPlayer'), bs('rulesBanker'), bs('rulesTie')])),
      rulesSection(
        'sapphire',
        'club-suit',
        bs('rulesThird'),
        rulesText(bs('rulesThird1')),
        rulesText(bs('rulesThird2')),
        rulesTerms(tableau.map(([b, k]) => bs('rulesThirdRow', { b, rule: bs(k) })))
      ),
      rulesSection('emerald', 'chart-increasing', bs('rulesRoad'), rulesText(bs('rulesRoadBody'))),
      rulesFootnote(bs('rulesShoe', { rtp: gameById('baccarat').rtp }))
    );
  }

  dispose(): void {
    this.token++;
    for (const a of AREAS) gsap.killTweensOf(this.glows[a]);
    this.clearBtn = null;
    this.rebetBtn = null;
    super.dispose();
  }
}

// ─────────────────────────────────────────────── AIUTI

/** Il tavolo: velluto, tabelloni di vetro, blocchi delle puntate e segnaposto delle carte. */
function tableTexture(st: BaccaratStage): Texture {
  return bake(
    `bac/table/${st.kind}/${st.w}/${getLanguage()}`,
    st.w,
    st.h,
    (ctx, w, h) => {
      const path = () => roundRectPath(ctx, 18, 18, w - 36, h - 36, st.kind === 'low' ? 70 : 105);
      path();
      velvet(ctx, w, h, FELT_COBALT, w / 2, h * 0.55, w * 0.55);

      const title = (text: string, x: number) => {
        ctx.font = `700 ${st.kind === 'desk' ? 27 : st.big ? 25 : 29}px ${FONT_STACK.display}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = rgba(PALETTE.gold.light, 0.95);
        ctx.fillText(text.toUpperCase(), x, st.titleY);
      };
      glass(ctx, st.bead);
      if (st.big) {
        glass(ctx, st.big);
        title(bs('beadPlate'), st.bead.x);
        title(bs('bigRoad'), st.big.x);
        if (st.kind === 'desk') legend(ctx, st.big.x + st.big.cols * st.big.cell, st.titleY);
      } else {
        title(bs('lastHands'), 84);
      }

      for (const side of ['P', 'B'] as const) {
        for (const p of st.cards(side, 2)) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.scale(1.7, 1.7);
          cardSlot(ctx, 0, 0, st.cardW / CARD_W / 1.7, 0.45);
          ctx.restore();
        }
        if (st.names) embossedText(ctx, bs(side === 'P' ? 'player' : 'banker').toUpperCase(), st.names[side].x, st.names[side].y, 48);
      }

      const pays: Record<BetArea, string> = { player: bs('playerPay'), tie: bs('tiePay'), banker: bs('bankerPay') };
      for (const a of AREAS) {
        const r = st.areas[a];
        const box = () => roundRectPath(ctx, r.x, r.y, r.w, r.h, 26);
        box();
        const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
        g.addColorStop(0, rgba(AREA_TONE[a], 0.42));
        g.addColorStop(1, rgba(AREA_TONE[a], 0.14));
        ctx.fillStyle = g;
        ctx.fill();
        brassEdge(ctx, box, 2.5);
        embossedText(ctx, bs(a).toUpperCase(), r.name.x, r.name.y, r.name.size);
        embossedText(ctx, pays[a], r.pay.x, r.pay.y, 28, { font: 'ui', weight: 600, alpha: 0.95, spacing: 0.04 });
        ctx.beginPath();
        ctx.arc(r.chips.x, r.chips.y, CIRCLE_R, 0, Math.PI * 2);
        ctx.fillStyle = rgba(PALETTE.plum.abyss, 0.14);
        ctx.fill();
        goldArc(ctx, r.chips.x, r.chips.y, CIRCLE_R, 0, Math.PI * 2, 1.6, 0.65);
        if (!r.wins) continue;
        ctx.beginPath();
        ctx.moveTo(r.wins.line, r.y + 26);
        ctx.lineTo(r.wins.line, r.y + r.h - 26);
        ctx.lineWidth = 2;
        ctx.strokeStyle = rgba(PALETTE.gold.light, 0.35);
        ctx.stroke();
        ctx.font = `700 24px ${FONT_STACK.ui}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = css(PALETTE.text.soft);
        ctx.fillText(bs('wins').toUpperCase(), r.wins.x, r.wins.y + 34);
      }

      leatherRail(ctx, path, 26);
      brassEdge(ctx, path, 3);
    },
    // Al telefono decide la scena; sul computer basta una volta e mezza.
    st.kind === 'desk' ? { res: 1.5 } : {}
  );
}

/** Tabellone: vetro scuro con la griglia incisa. */
function glass(ctx: Ctx, r: Road): void {
  const w = r.cols * r.cell;
  const h = r.rows * r.cell;
  const box = () => roundRectPath(ctx, r.x - 6, r.y - 6, w + 12, h + 12, 10);
  ctx.save();
  setGlow(ctx, PALETTE.plum.abyss, 12, 0.385);
  box();
  ctx.fillStyle = rgba(PALETTE.plum.abyss, 0.82);
  ctx.fill();
  clearGlow(ctx);
  ctx.restore();
  ctx.strokeStyle = rgba(PALETTE.gold.light, 0.12);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 0; c <= r.cols; c++) {
    ctx.moveTo(r.x + c * r.cell, r.y);
    ctx.lineTo(r.x + c * r.cell, r.y + h);
  }
  for (let i = 0; i <= r.rows; i++) {
    ctx.moveTo(r.x, r.y + i * r.cell);
    ctx.lineTo(r.x + w, r.y + i * r.cell);
  }
  ctx.stroke();
  box();
  ctx.lineWidth = 2;
  ctx.strokeStyle = css(PALETTE.gold.mid);
  ctx.stroke();
}

/** Di chi e' ogni colore, da destra verso sinistra. */
function legend(ctx: Ctx, right: number, y: number): void {
  let x = right;
  ctx.font = `700 22px ${FONT_STACK.ui}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const [key, o] of [['tie', 'T'], ['banker', 'B'], ['player', 'P']] as const) {
    ctx.fillStyle = css(PALETTE.text.soft);
    ctx.fillText(bs(key), x, y);
    x -= ctx.measureText(bs(key)).width + 18;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = css(SIDE_TONE[o]);
    ctx.fill();
    x -= 34;
  }
}
