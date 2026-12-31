/**
 * THE ROYAL MIRAGE — Il tavolo di blackjack
 *
 *   world
 *   ├─ table      feltro smeraldo, bracciolo in pelle, scritte d'oro (una texture)
 *   ├─ marks      al telefono: segnaposto delle carte e cerchi (cambiano con la mano)
 *   ├─ spots      dove si tocca per puntare
 *   ├─ shoe       il sabot, da cui parte ogni carta
 *   ├─ dealerRow  le carte del banco
 *   ├─ insurance  la pila dell'assicurazione, sulla fascia dedicata
 *   └─ hands      una Container per mano del giocatore (carte, fiche, totale)
 *
 * ── Chi decide cosa ──
 * `BlackjackRound` e' l'unica fonte di verita': la scena gli chiede le
 * mosse legali (`legal()`) a OGNI aggiornamento dei pulsanti e anima le
 * carte che lui ha gia' estratto. Nessuna copia dello stato qui: una copia
 * prima o poi diverge, e un pulsante "Dividi" acceso su una mano non
 * divisibile e' un bug che costa fiche.
 *
 * ── Dove stanno le cose ──
 * Lo decide `stage.ts`: una disposizione per il computer e due per il
 * telefono. Qui `arrange()` ci porta tutto; nessuna misura e' scritta nella scena.
 *
 * ── Contabilita' ──
 *   puntata iniziale   placeBet(puntata)                     → apre la giocata
 *   raddoppio/divisione/assicurazione  placeBet(costo, {countRound:false})
 *   fine mano          settle(totale giocato, vincita lorda)  → UNA volta
 * `settle` del registro e' gia' idempotente; qui c'e' in piu' il gettone
 * `token`, che impedisce a una coroutine di una mano vecchia (ancora in
 * volo durante i 0,55 s della transizione d'uscita) di toccare la nuova.
 *
 * ── Doppi click ──
 * Durante un'animazione `phase` vale 'acting' e ogni comando la ignora; i
 * pulsanti si riaccendono appena la carta e' atterrata, non dopo un timer.
 */

import { Circle, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { gsap } from 'gsap';
import { GameScene, type SceneHudOptions } from '@/games/common/GameScene';
import { makeText } from '@/games/common/text';
import { button, el } from '@/ui/dom/el';
import { settings, wallet } from '@/state/store';
import { formatMoney } from '@/state/wallet';
import { type Viewport } from '@/core/App';
import { getLanguage } from '@/i18n';
import { bake, getSceneDensity } from '@/art/textureCache';
import { type Ctx } from '@/art/materials';
import { PALETTE, rgba } from '@/art/palette';
import { defaultRng } from '@/games/slots/engine/rng';
import { Shoe, type Card } from '@/games/cards/card';
import { CardView } from '@/games/cards/CardView';
import { CARD_H, CARD_W, warmCardTextures } from '@/games/cards/art';
import { CHIP_SIZE, ChipStack } from '@/games/cards/chips';
import {
  FELT_EMERALD,
  arcText,
  brassEdge,
  cardSlot,
  feltStar,
  goldArc,
  leatherRail,
  makeShoe,
  velvet,
  SHOE_MOUTH,
} from '@/games/cards/table';
import { sfxBetConfirm, sfxCardDeal, sfxCardFlip, sfxChip, sfxDenied, sfxLose } from '@/audio/synth';
import { BlackjackRound, handTotal, isBlackjack, insuranceCost, type HandOutcome } from './rules';
import { bus } from '@/state/events';
import { blackjackEvents } from '@/games/common/gameEvents';
import { SEATS, badgeLabel, moveCost, settlement, type PaidMove } from './flow';
import { DESK, nextStake, phoneStage, type BlackjackStage, type HandSpots } from './stage';
import { bs } from './strings';
import type { TutorialStep } from '@/ui/dom/Tutorial';
import { rulesBullets, rulesFootnote, rulesHero, rulesNote, rulesPage, rulesSection, rulesTerms } from '@/games/common/rulesLayout';


// ─────────────────────────────────────────────── GEOMETRIA (px di design)

const TABLE_Y = 96;
const TABLE_H = 834;
/** Centro (in coordinate della texture) degli archi delle scritte: sopra il banco. */
const ARC_CY = -110;
/** Scala a cui `ChipStack` disegna le sue fiche. */
const STACK_K = 0.7;
/** Un pixel del telefono, in px di design, sul computer (come nella roulette). */
const UNIT = 2.77;

type Phase = 'idle' | 'dealing' | 'insurance' | 'player' | 'acting' | 'dealer';

interface HandView {
  node: Container;
  /** Le carte, sotto fiche e totale. */
  row: Container;
  cards: CardView[];
  chips: ChipStack;
  badge: Pill;
  /** L'ultima carta e' quella del raddoppio, di traverso. */
  side: boolean;
}

export class BlackjackScene extends GameScene {
  readonly name = 'blackjack';
  readonly gameId = 'blackjack' as const;
  protected backdropDim = 0.42;
  /** Il tavolo sta nel salone: lo stesso fondale di tutti i tavoli. */

  private readonly rng = defaultRng();
  private readonly shoe = new Shoe(this.rng, { decks: 6, penetration: 0.75 });
  private round: BlackjackRound | null = null;
  private phase: Phase = 'idle';
  /** Identita' della mano: ogni coroutine controlla di essere ancora la sua. */
  private token = 0;
  private settledToken = -1;

  private stage: BlackjackStage = DESK;
  private table!: Sprite;
  /** Scritte e segnaposto del telefono, rifatti da `drawMarks`. */
  private marks = new Container();
  /** Quelli che spariscono quando si divide, e i due posti ai lati. */
  private soloMarks = new Container();
  private seatMarks: Container[] = [];
  private spots: Graphics[] = [];
  private betStack = new ChipStack(STACK_K);
  private betPill!: Pill;
  private you: Text | null = null;
  /** Fiche posate sul cerchio per la prossima mano (non ancora scalate). */
  private laid = 0;
  private last: { stake: number; chip: number } | null = null;
  private clearBtn: HTMLButtonElement | null = null;

  private shoeSprite!: Sprite;
  private shoeCount!: Text;
  private dealerRow = new Container();
  private dealerViews: CardView[] = [];
  private dealerBadge!: Pill;
  private dealerLabel!: Text;
  private handsLayer = new Container();
  private handViews: HandView[] = [];
  private insuranceChips = new ChipStack(STACK_K);
  /** Carte in volo: `arrange` non le tocca, arrivano da sole. */
  private flying = new Set<CardView>();

  private btn: Record<'hit' | 'stand' | 'double' | 'split' | 'insurance' | 'noInsurance', HTMLButtonElement> | null = null;

  protected hudOptions(): SceneHudOptions {
    return { primaryLabel: bs('deal'), onPrimary: () => void this.deal(), betMode: 'chips', betLabel: bs('chip') };
  }

  protected build(): void {
    this.table = new Sprite(tableTexture());
    this.table.position.set(0, TABLE_Y);
    this.marks.eventMode = 'none';

    this.shoeSprite = makeShoe();
    this.shoeCount = makeText('', 'small', 18, { fill: PALETTE.card.face });

    // "BANCO" accanto al totale del banco, non sopra le carte: sopra non c'e'
    // spazio fra la testata dell'HUD e la prima riga di carte.
    this.dealerLabel = makeText(bs('dealer').toUpperCase(), 'label', 20, { fill: PALETTE.gold.hot });
    this.dealerLabel.alpha = 0.8;
    this.dealerBadge = new Pill();
    this.dealerBadge.visible = false;
    this.betPill = new Pill();
    this.betPill.visible = false;

    // Toccando un cerchio si posa la fiche scelta (P83). A mano finita si
    // tocca anche la pila di una mano: parte la puntata nuova.
    this.spots = [0, 1, 2].map(() => {
      const g = new Graphics();
      g.cursor = 'pointer';
      g.on('pointertap', () => this.layChip());
      return g;
    });
    for (const quiet of [this.insuranceChips, this.dealerRow, this.handsLayer, this.betStack, this.betPill]) quiet.eventMode = 'none';

    this.world.addChild(
      this.table,
      this.marks,
      ...this.spots,
      this.shoeSprite,
      this.shoeCount,
      this.dealerLabel,
      this.betStack,
      this.betPill,
      this.dealerRow,
      this.dealerBadge,
      this.insuranceChips,
      this.handsLayer
    );
    this.arrange();
    this.updateShoeCount();
  }

  /**
   * Cuoce il mazzo DUE carte per frame mentre il tavolo e' fermo.
   *
   * `warmCardTextures` esisteva da sempre con questo scopo scritto nel suo
   * commento, ma nessuno la chiamava: ogni faccia veniva disegnata e cotta
   * nel frame in cui la carta partiva dal sabot — 2-4 ms di singhiozzo per
   * carta, esattamente durante il volo, e solo le prime volte che un rango
   * compare (quindi un difetto che si manifesta a chi gioca poco e
   * scompare per chi collauda a lungo: il peggiore da notare).
   *
   * La condizione su `roundActive` e' il punto: si cuoce nei momenti morti,
   * mai mentre una mano e' in corso, altrimenti si sposterebbe il costo
   * invece di eliminarlo.
   */
  protected tick(): void {
    if (!this.roundActive) warmCardTextures(2);
    this.watchSharpness(this.phase !== 'idle' && this.phase !== 'player' && this.phase !== 'insurance', this.phase === 'idle');
  }

  // ═══════════════════════════════════════════════ DISPOSIZIONE

  protected override fitWorld(vp: Viewport): void {
    if (!this.hud) return;
    const u = vp.compact ? 1 / vp.scale : UNIT;
    const c = this.hud.messageOnTop(u, vp.compact);
    if (!vp.compact) {
      this.setStage(DESK, 1);
      super.fitWorld(vp);
      return;
    }
    const top = c.bottom + 6 * u;
    const { stage, k, stretch } = phoneStage(c.barRight - c.barLeft, this.hud.band().bottom - 6 * u - top);
    this.setStage(stage, stretch);
    this.placeWorld(k, c.barLeft, top);
  }

  private setStage(stage: BlackjackStage, stretch: number): void {
    const changed = stage.kind !== this.stage.kind || stage.w !== this.stage.w;
    if (changed) {
      this.stage = stage;
      if (stage.kind === 'desk') this.table.texture = tableTexture();
      else this.table.texture = phoneTableTexture(stage);
      this.drawMarks();
    }
    this.table.position.set(0, stage.kind === 'desk' ? TABLE_Y : 0);
    this.table.scale.set(stretch, 1);
    if (changed) this.arrange();
  }

  /** Al telefono scritte e segnaposto stanno fuori dal feltro: dividendo, alcuni spariscono. */
  private drawMarks(): void {
    for (const c of this.marks.removeChildren()) c.destroy({ children: true });
    this.soloMarks = new Container();
    this.seatMarks = [];
    this.you = null;
    const st = this.stage;
    if (st.kind === 'desk') return;
    const slot = (x: number, y: number, w: number) => {
      const s = new Sprite(slotTexture());
      s.anchor.set(0.5);
      s.scale.set(w / CARD_W);
      s.position.set(x, y);
      return s;
    };
    const ring = (x: number, y: number, r: number) => {
      const s = new Sprite(ringTexture());
      s.anchor.set(0.5);
      s.scale.set(r / RING_R);
      s.position.set(x, y);
      return s;
    };
    const mine = st.hand(0, 1, 2, false);
    const dealer = st.dealer(2, false);
    for (const p of dealer.cards) (st.kind === 'low' ? this.soloMarks : this.marks).addChild(slot(p.x, p.y, dealer.w));
    for (const p of mine.cards) this.soloMarks.addChild(slot(p.x, mine.cards[0]!.y, mine.w));
    this.soloMarks.addChild(ring(st.circle.x, st.circle.y, st.circle.r));
    if (st.kind === 'low') {
      const words = new Sprite(lowWordsTexture());
      words.anchor.set(0.5, 0);
      words.position.set(st.w / 2 - 60, LOW_WORDS_Y);
      this.soloMarks.addChild(words);
    }
    const inner = [1, -1];
    st.sides.forEach((p, i) => {
      const seat = new Container();
      seat.addChild(slot(p.x + inner[i]! * 170, p.y + 40, 156), ring(p.x, p.y, p.r));
      seat.alpha = 0.7;
      this.seatMarks.push(seat);
      this.marks.addChild(seat);
    });
    this.you = makeText(bs('you').toUpperCase(), 'label', 34, { fill: PALETTE.gold.hot });
    this.you.alpha = 0.8;
    this.you.anchor.set(0, 0.5);
    this.you.position.set(mine.badge.x + 12, mine.badge.y);
    this.marks.addChild(this.soloMarks, this.you);
  }

  private get split(): boolean {
    return this.handViews.length > 1;
  }

  /** Porta tutto dove dice `stage`, in `dur` secondi (0 = subito). */
  private arrange(dur = 0): void {
    const st = this.stage;
    const d = dur * this.speed;
    const shoe = st.shoe(this.split);
    this.shoeSprite.rotation = st.kind === 'desk' ? -0.08 : 0;
    glide(this.shoeSprite, { x: shoe.x, y: shoe.y }, d);
    glide(this.shoeSprite.scale, { x: shoe.scale, y: shoe.scale }, d);
    this.shoeCount.visible = !!st.shoeCount;
    if (st.shoeCount) {
      this.shoeCount.style.fontSize = st.shoeCount.size;
      this.shoeCount.position.set(st.shoeCount.x, st.shoeCount.y);
    }
    const ins = st.insurance(this.split);
    glide(this.insuranceChips, { x: ins.x, y: ins.y }, d);
    this.insuranceChips.scale.set(ins.d / (CHIP_SIZE * STACK_K));

    const chips = st.hand(0, 1, 2, false).chips;
    this.betStack.position.set(chips.x, chips.y);
    this.betStack.scale.set(chips.d / (CHIP_SIZE * STACK_K));
    this.betPill.place(st.circle.x, st.circle.y + st.circle.r + (st.kind === 'desk' ? 20 : 16), st.kind === 'desk' ? 22 : 34, false, 0);

    this.arrangeDealer(dur);
    this.handViews.forEach((_, i) => this.arrangeHand(i, dur));
    this.refreshMarks(dur);
    this.placeSpots();
  }

  private arrangeDealer(dur: number): void {
    const s = this.stage.dealer(this.dealerViews.length, this.split);
    const d = dur * this.speed;
    this.dealerViews.forEach((v, i) => this.glideCard(v, s.cards[i]!, s.w, d));
    this.dealerLabel.style.fontSize = s.label.size;
    glide(this.dealerLabel, { x: s.label.x, y: s.label.y }, d);
    this.dealerBadge.place(s.badge.x, s.badge.y, s.badge.size, false, d);
  }

  private handSpots(i: number): HandSpots {
    const hv = this.handViews[i]!;
    return this.stage.hand(i, this.handViews.length, hv.cards.length, hv.side);
  }

  private arrangeHand(i: number, dur: number): void {
    const hv = this.handViews[i]!;
    const s = this.handSpots(i);
    const d = dur * this.speed;
    hv.cards.forEach((v, j) => this.glideCard(v, s.cards[j]!, s.w, d));
    const k = s.chips.d / (CHIP_SIZE * STACK_K);
    glide(hv.chips, { x: s.chips.x, y: s.chips.y }, d);
    glide(hv.chips.scale, { x: k, y: k }, d);
    hv.badge.place(s.badge.x, s.badge.y, s.badge.size, s.badge.left, d);
  }

  private glideCard(v: CardView, p: { x: number; y: number }, w: number, d: number): void {
    if (this.flying.has(v)) return;
    glide(v, { x: p.x, y: p.y }, d);
    glide(v.scale, { x: w / CARD_W, y: w / CARD_W }, d);
  }

  /** Segnaposto e scritte che lasciano il posto alle mani divise, e «TU» al totale. */
  private refreshMarks(dur = 0): void {
    const n = this.handViews.length;
    const d = dur * this.speed;
    glide(this.soloMarks, { alpha: n > 1 ? 0 : 1 }, d);
    // Il posto di destra serve dalla seconda mano, quello di sinistra dalla terza.
    this.seatMarks.forEach((m, i) => glide(m, { alpha: n > (i === 1 ? 1 : 2) ? 0 : 0.7 }, d));
    if (this.you) this.you.visible = n <= 1 && !this.handViews[0]?.badge.visible;
  }

  /** Dove si tocca per puntare: i cerchi, o le pile dell'ultima mano. */
  private placeSpots(): void {
    const st = this.stage;
    const open = this.phase === 'idle';
    const at = this.handViews.length
      ? this.handViews.map((_, i) => ({ ...this.handSpots(i).chips, r: st.circle.r }))
      : [st.circle, ...st.sides];
    this.spots.forEach((g, i) => {
      const p = at[i];
      g.eventMode = open && p ? 'static' : 'none';
      if (!p) return;
      g.position.set(p.x, p.y);
      g.hitArea = new Circle(0, 0, st.kind === 'desk' ? p.r + 12 : Math.max(p.r, 56) + 14);
    });
  }

  async enter(): Promise<void> {
    this.sharpArt(1.1);
    await super.enter();
    // Mosse GRANDI e al centro della barra (richiesta del committente: erano
    // piccole e schiacciate a destra). Ogni mossa ha la sua lettera da
    // tastiera, scritta sul pulsante.
    const mk = (label: string, key: string, variant: 'primary' | 'secondary', fn: () => void) => {
      const b = button(label, { variant, size: 'lg', onClick: fn });
      b.classList.add('go-hud__move');
      b.append(el('kbd', { class: 'go-hud__key', text: key.toUpperCase() }));
      b.dataset.key = key.toLowerCase();
      this.hud.actions.append(b);
      return b;
    };
    this.btn = {
      insurance: mk(bs('insurance'), bs('keyInsurance'), 'secondary', () => void this.insurance(true)),
      noInsurance: mk(bs('noInsurance'), bs('keyNoInsurance'), 'secondary', () => void this.insurance(false)),
      split: mk(bs('split'), bs('keySplit'), 'secondary', () => void this.paidMove('split')),
      double: mk(bs('double'), bs('keyDouble'), 'secondary', () => void this.paidMove('double')),
      hit: mk(bs('hit'), bs('keyHit'), 'primary', () => void this.hit()),
      stand: mk(bs('stand'), bs('keyStand'), 'primary', () => void this.stand()),
    };
    this.onMoveKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tgt = e.target as HTMLElement | null;
      if (tgt && /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName)) return;
      if (document.querySelector('.go-modal')) return;
      const k = e.key.toLowerCase();
      const b = Object.values(this.btn ?? {}).find((x) => x.dataset.key === k && x.style.display !== 'none' && !x.disabled);
      if (b) {
        e.preventDefault();
        b.click();
      }
    };
    window.addEventListener('keydown', this.onMoveKey);
    this.clearBtn = button(bs('takeBack'), { variant: 'secondary', size: 'sm', icon: '✕', onClick: () => this.takeBack() });
    this.hud.topExtra.append(this.clearBtn);
    this.refreshControls();
    this.hud.message(bs('placeBet'));
  }

  // ═══════════════════════════════════════════════ STATO

  private onMoveKey: ((e: KeyboardEvent) => void) | null = null;

  private get disposed(): boolean {
    return this.root.destroyed;
  }

  /** Vero se la coroutine della mano `t` puo' ancora toccare il tavolo. */
  private alive(t: number): boolean {
    return !this.disposed && this.token === t;
  }

  private get speed(): number {
    return settings().reducedMotion ? 0.05 : 1;
  }

  /**
   * Accende i pulsanti leggendo `legal()` del motore. Fuori dalla fase di
   * gioco (o durante un'animazione) tutto spento: e' lo stato del giro, e
   * non un timer, a neutralizzare i doppi click.
   */
  private refreshControls(): void {
    const b = this.btn;
    if (!b) return;
    const r = this.round;
    const legal = r && (this.phase === 'player' || this.phase === 'insurance') ? r.legal() : null;
    const inPlay = this.phase !== 'idle';
    const insuring = this.phase === 'insurance';
    b.insurance.style.display = insuring ? '' : 'none';
    b.noInsurance.style.display = insuring ? '' : 'none';
    for (const k of ['hit', 'stand', 'double', 'split'] as const) b[k].style.display = inPlay && !insuring ? '' : 'none';
    b.insurance.disabled = !legal?.insurance;
    b.noInsurance.disabled = !legal?.insurance;
    b.hit.disabled = !legal?.hit;
    b.stand.disabled = !legal?.stand;
    b.double.disabled = !legal?.double;
    b.split.disabled = !legal?.split;
    // La barra non ha posto per nove fiche E quattro mosse: durante la mano
    // la scelta del gettone sparisce (la puntata resta visibile nel contatore)
    // e al suo posto compaiono le mosse.
    const chipRow = this.hud.root.querySelector<HTMLElement>('.go-hud__chips');
    if (chipRow) chipRow.style.display = inPlay ? 'none' : '';
    this.hud.setActing(inPlay);
    this.hud.setPrimaryEnabled(this.phase === 'idle');
    this.hud.lockBet(this.phase !== 'idle');
    if (this.clearBtn) this.clearBtn.disabled = this.phase !== 'idle' || this.laid === 0;
    this.placeSpots();
  }

  // ═══════════════════════════════════════════════ PUNTATA SUL CERCHIO

  /** Posa sul cerchio una fiche del taglio scelto; ogni tocco ne aggiunge un'altra. */
  private layChip(): void {
    if (this.phase !== 'idle') return;
    const total = this.laid + wallet().bet;
    if (total > wallet().balance) {
      sfxDenied();
      this.hud.message(bs('noMoney'), 'warn');
      return;
    }
    if (this.round) this.leaveHand();
    sfxChip();
    this.setLaid(total);
    this.hud.message(bs('laid', { n: formatMoney(total) }));
  }

  private takeBack(): void {
    if (this.phase !== 'idle' || this.laid === 0) return;
    sfxChip();
    this.setLaid(0);
    this.hud.message(bs('placeBet'));
  }

  private setLaid(total: number): void {
    this.laid = total;
    this.betStack.set(total, !settings().reducedMotion);
    this.betPill.visible = total > 0;
    this.betPill.set(formatMoney(total), PALETTE.gold.light);
    this.refreshControls();
  }

  /** La mano finita lascia il tavolo: le carte se ne vanno mentre si punta gia'. */
  private leaveHand(): void {
    void this.clearTable();
    this.round = null;
    this.hud.setWin(0);
    this.hud.setPrimary(bs('deal'));
  }

  private updateShoeCount(): void {
    this.shoeCount.text = `${bs('shoeLabel')} · ${bs('shoeCards', { n: this.shoe.remaining })}`;
  }

  // ═══════════════════════════════════════════════ LA MANO

  private async deal(): Promise<void> {
    if (this.phase !== 'idle') return;
    const chip = wallet().bet;
    const bet = nextStake(this.laid, chip, this.last);
    // Il rimescolo avviene FRA le mani, mai a meta': lo decide la carta di taglio.
    const shuffled = this.shoe.shuffleIfNeeded();
    if (!this.placeBet(bet)) {
      // La puntata di prima non si puo' ripetere: si torna alla fiche scelta.
      this.last = null;
      this.setLaid(0);
      sfxDenied();
      this.hud.message(bs('noMoney'), 'warn');
      return;
    }
    this.last = { stake: bet, chip };
    const t = ++this.token;
    this.roundActive = true;
    sfxBetConfirm();
    this.phase = 'dealing';
    this.hud.setWin(0);
    this.hud.message(shuffled ? bs('shuffling') : '');
    this.refreshControls();
    await this.clearTable();
    if (!this.alive(t)) return;

    const r = new BlackjackRound(this.shoe, bet);
    this.round = r;
    this.updateShoeCount();
    this.addHandView(0);
    this.arrange();
    // Le fiche posate sul cerchio diventano quelle della mano, senza un secondo volo.
    const already = this.laid > 0;
    this.setLaid(0);
    this.syncChips(!already);

    // Ordine reale: giocatore, banco scoperta, giocatore, banco coperta.
    const [p1, p2] = r.hands[0]!.cards;
    const [d1, d2] = r.dealer;
    await this.dealToHand(0, p1!, t);
    if (!this.alive(t)) return;
    await this.dealToDealer(d1!, true, t);
    if (!this.alive(t)) return;
    await this.dealToHand(0, p2!, t);
    if (!this.alive(t)) return;
    await this.dealToDealer(d2!, false, t);
    if (!this.alive(t)) return;

    await this.resume(t);
  }

  /** Dopo la distribuzione o l'assicurazione: si gioca, oppure la mano e' gia' decisa. */
  private async resume(t: number): Promise<void> {
    const r = this.round!;
    if (r.phase === 'insurance') {
      this.phase = 'insurance';
      this.hud.message(`${bs('insuranceAsk')} — ${bs('insuranceCost', { n: formatMoney(insuranceCost(r.baseBet)) })}`);
      this.refreshControls();
      return;
    }
    if (r.phase === 'player') {
      this.enterPlayerTurn();
      return;
    }
    await this.dealerTurn(t);
  }

  private enterPlayerTurn(): void {
    const r = this.round!;
    this.phase = 'player';
    this.hud.message(r.hands.length > 1 ? bs('yourTurn', { i: r.active + 1, n: r.hands.length }) : bs('yourTurnOne'));
    this.markActive();
    this.refreshControls();
  }

  /** Esegue una mossa animata e poi decide dove va la mano. */
  private async act(fn: (t: number) => Promise<void>): Promise<void> {
    if (this.phase !== 'player' || !this.round) return;
    const t = this.token;
    this.phase = 'acting';
    this.hud.message('');
    this.refreshControls();
    await fn(t);
    if (!this.alive(t)) return;
    this.updateBadges();
    if (this.round.phase === 'player') this.enterPlayerTurn();
    else await this.dealerTurn(t);
  }

  private hit(): Promise<void> {
    return this.act(async (t) => {
      const r = this.round!;
      const idx = r.active;
      const c = r.hit();
      if (!c) return;
      await this.dealToHand(idx, c, t);
      if (!this.alive(t)) return;
      const h = r.hands[idx]!;
      if (handTotal(h.cards).total > 21) this.hud.message(bs('bust', { n: handTotal(h.cards).total }), 'warn');
    });
  }

  private stand(): Promise<void> {
    return this.act(async () => {
      this.round!.stand();
    });
  }

  /**
   * Raddoppio e divisione: le fiche escono PRIMA della mossa. Se il saldo
   * non basta la mossa non avviene e la mano resta com'era.
   */
  private paidMove(move: Exclude<PaidMove, 'insurance'>): Promise<void> {
    if (this.phase !== 'player' || !this.round) return Promise.resolve();
    const cost = moveCost(this.round, move);
    if (cost <= 0) return Promise.resolve();
    if (!this.placeBet(cost, { countRound: false })) {
      this.hud.message(bs('noFunds'), 'warn');
      return Promise.resolve();
    }
    sfxChip();
    return this.act(async (t) => {
      const r = this.round!;
      const idx = r.active;
      if (move === 'double') {
        const c = r.double();
        this.syncChips();
        if (c) await this.dealToHand(idx, c, t, true);
        return;
      }
      // Divisione: la seconda carta passa a una mano nuova subito a destra.
      const from = this.handViews[idx]!;
      const moved = from.cards.pop()!;
      const pair = r.split();
      if (!pair) return;
      from.badge.visible = false;
      const fresh = this.addHandView(idx + 1);
      fresh.row.addChild(moved);
      fresh.cards.push(moved);
      // La fiche nuova parte da quella di prima.
      fresh.chips.position.copyFrom(from.chips.position);
      fresh.chips.scale.copyFrom(from.chips.scale);
      for (const v of [...from.cards, moved]) gsap.to(v, { rotation: 0, duration: 0.3 * this.speed });
      this.syncChips();
      this.arrange(0.4);
      await wait(0.42 * this.speed);
      if (!this.alive(t)) return;
      await this.dealToHand(idx, pair[0], t);
      if (!this.alive(t)) return;
      await this.dealToHand(idx + 1, pair[1], t);
    });
  }

  private async insurance(take: boolean): Promise<void> {
    if (this.phase !== 'insurance' || !this.round) return;
    const r = this.round;
    const t = this.token;
    if (take) {
      const cost = moveCost(r, 'insurance');
      if (!this.placeBet(cost, { countRound: false })) {
        this.hud.message(bs('noFunds'), 'warn');
        return;
      }
      sfxChip();
      r.takeInsurance();
    } else {
      r.declineInsurance();
    }
    this.phase = 'acting';
    this.syncChips();
    this.refreshControls();
    await this.resume(t);
  }

  // ═══════════════════════════════════════════════ BANCO E SALDO

  private async dealerTurn(t: number): Promise<void> {
    const r = this.round!;
    this.phase = 'dealer';
    this.markActive(true);
    this.refreshControls();
    // Scopre la coperta.
    const hole = this.dealerViews[1];
    if (hole && !hole.isFaceUp) {
      sfxCardFlip();
      await hole.flip(true, 0.34 * this.speed);
      if (!this.alive(t)) return;
    }
    this.updateBadges(true);
    const before = r.dealer.length;
    r.playDealer();
    for (const c of r.dealer.slice(before)) {
      await this.dealToDealer(c, true, t);
      if (!this.alive(t)) return;
      this.updateBadges(true);
    }
    await this.finishHand(t);
  }

  /** Salda la mano UNA volta. Chiamata dalla fine animazione o da `resolvePending`. */
  private settleOnce(): void {
    const r = this.round;
    if (!r || this.settledToken === this.token) return;
    this.settledToken = this.token;
    const { stake, payout } = settlement(r);
    this.settle(stake, payout);
    this.roundActive = false;
    // Momenti per i riconoscimenti: blackjack servito, tutte le mani vinte dopo una divisione.
    for (const kind of blackjackEvents(r.hands, r.outcomes().map((o) => o.result))) bus.emit('game:event', { game: this.gameId, kind });
  }

  private async finishHand(t: number): Promise<void> {
    const r = this.round!;
    this.settleOnce();
    const { stake, payout } = settlement(r);
    this.updateBadges(true);
    this.hud.setWin(payout);
    this.hud.message(this.verdict(r), payout > stake ? 'win' : payout === 0 ? 'warn' : 'info');
    this.phase = 'idle';
    this.hud.setPrimary(bs('newHand'));
    this.refreshControls();
    this.updateShoeCount();

    const outs = r.outcomes();
    outs.forEach((o, i) => {
      const v = this.handViews[i];
      if (v && (o.result === 'win' || o.result === 'blackjack')) for (const c of v.cards) c.setGlow(true);
    });
    if (payout > stake) {
      // Il presentatore suona gia' la vincita: niente sfxWin doppio.
      if (!this.alive(t)) return;
      const at = this.fx.toLocal({ x: this.stage.w / 2, y: this.stage.winY }, this.world);
      await this.presenter.present(payout, stake, { x: at.x, y: at.y });
    } else if (payout === stake) {
      sfxChip();
    } else if (payout === 0) {
      sfxLose();
    }
  }

  /** Il messaggio di fine mano: singola mano = esito preciso, piu' mani = bilancio. */
  private verdict(r: BlackjackRound): string {
    const outs = r.outcomes();
    const dTot = handTotal(r.dealer).total;
    const dBJ = isBlackjack(r.dealer);
    if (outs.length === 1) {
      const o = outs[0]!;
      const p = handTotal(r.hands[0]!.cards).total;
      let line = describe(o, p, dTot, dBJ);
      if (r.insurance > 0 && r.insuranceReturn() > 0) line += ` · ${bs('insuranceWon')}`;
      return line;
    }
    const { stake, payout } = settlement(r);
    if (payout > stake) return bs('totalWin', { n: formatMoney(payout - stake) });
    if (payout === stake) return bs('totalPush');
    return dTot > 21 ? bs('dealerBust', { n: dTot }) : bs('totalLose');
  }

  protected resolvePending(): void {
    if (!this.round || this.settledToken === this.token) return;
    // Uscita a mano aperta: si sta su tutto, il banco gioca, si paga.
    this.round.forceFinish();
    this.settleOnce();
    // Le coroutine ancora in volo vedono un gettone nuovo e si fermano.
    this.token++;
    this.phase = 'idle';
  }

  // ═══════════════════════════════════════════════ CARTE E FICHE

  private shoeMouth(): { x: number; y: number } {
    const k = this.shoeSprite.scale.x;
    const c = Math.cos(this.shoeSprite.rotation) * k;
    const s = Math.sin(this.shoeSprite.rotation) * k;
    return {
      x: this.shoeSprite.x + SHOE_MOUTH.x * c - SHOE_MOUTH.y * s,
      y: this.shoeSprite.y + SHOE_MOUTH.x * s + SHOE_MOUTH.y * c,
    };
  }

  /** Volo dal sabot. Se intanto lo schermo e' cambiato, alla fine si rimette tutto a posto. */
  private async fly(v: CardView, to: { x: number; y: number }, flip: boolean, rotation?: number): Promise<void> {
    const stage = this.stage;
    const from = this.shoeMouth();
    v.position.set(from.x, from.y);
    v.rotation = 0.5;
    this.flying.add(v);
    sfxCardDeal();
    await v.deal({ from, to, flip, rotation, arc: stage.kind === 'low' ? -30 : -70, duration: 0.5 * this.speed });
    this.flying.delete(v);
    if (stage !== this.stage && !this.disposed && !v.destroyed) this.arrange();
  }

  private async dealToDealer(c: Card, faceUp: boolean, t: number): Promise<void> {
    const s = this.stage.dealer(this.dealerViews.length + 1, this.split);
    const v = new CardView(c, { width: s.w });
    this.dealerRow.addChild(v);
    this.dealerViews.push(v);
    this.flying.add(v);
    this.arrangeDealer(0.25);
    await this.fly(v, s.cards[s.cards.length - 1]!, faceUp);
    if (!this.alive(t)) return;
    this.updateShoeCount();
    this.updateBadges();
  }

  /** `side`: la carta del raddoppio, posata di traverso. */
  private async dealToHand(idx: number, c: Card, t: number, side = false): Promise<void> {
    const hv = this.handViews[idx];
    if (!hv) return;
    const v = new CardView(c, { width: this.handSpots(idx).w });
    hv.row.addChild(v);
    hv.cards.push(v);
    hv.side = side;
    this.flying.add(v);
    const s = this.handSpots(idx);
    this.arrangeHand(idx, 0.25);
    await this.fly(v, s.cards[s.cards.length - 1]!, true, side ? Math.PI / 2 : undefined);
    if (!this.alive(t)) return;
    this.updateShoeCount();
    this.updateBadges();
  }

  private addHandView(at: number): HandView {
    const node = new Container();
    const row = new Container();
    const chips = new ChipStack(STACK_K);
    const badge = new Pill();
    badge.visible = false;
    node.addChild(row, chips, badge);
    const hv: HandView = { node, row, cards: [], chips, badge, side: false };
    this.handsLayer.addChildAt(node, at);
    this.handViews.splice(at, 0, hv);
    return hv;
  }

  /** Le pile seguono le puntate del motore: raddoppio, divisione, assicurazione. */
  private syncChips(animate = true): void {
    const r = this.round;
    if (!r) return;
    r.hands.forEach((h, i) => {
      const pile = this.handViews[i]?.chips;
      if (pile && pile.value !== h.bet) pile.set(h.bet, animate && !settings().reducedMotion);
    });
    if (this.insuranceChips.value !== r.insurance) this.insuranceChips.set(r.insurance, !settings().reducedMotion);
  }

  private updateBadges(revealDealer = false): void {
    const r = this.round;
    if (!r) return;
    r.hands.forEach((h, i) => {
      const v = this.handViews[i];
      if (!v || v.cards.length < h.cards.length || h.cards.length === 0) return;
      v.badge.visible = true;
      const bj = isBlackjack(h.cards, h.fromSplit);
      const total = handTotal(h.cards);
      v.badge.set(
        // Al telefono la pillola e' accanto alle carte: «BJ», e la parola intera sta nel messaggio.
        bj && this.stage.kind === 'desk' ? bs('blackjack') : badgeLabel(total, bj, h.done || r.phase === 'done'),
        total.total > 21 ? PALETTE.red.light : bj ? PALETTE.gold.light : PALETTE.text.strong
      );
    });
    this.refreshMarks();
    const shown = this.dealerViews.filter((c) => c.isFaceUp).length;
    if (shown === 0) return;
    const hole = this.dealerViews[1];
    const visible = revealDealer || (hole?.isFaceUp ?? false) ? r.dealer.slice(0, this.dealerViews.length) : [r.dealerUp];
    this.dealerBadge.visible = true;
    this.dealerBadge.set(
      badgeLabel(handTotal(visible), visible.length === 2 && isBlackjack(visible), r.phase === 'done'),
      handTotal(visible).total > 21 ? PALETTE.red.light : PALETTE.text.strong
    );
  }

  /** Alone sulla mano attiva quando ce n'e' piu' d'una. */
  private markActive(off = false): void {
    const r = this.round;
    this.handViews.forEach((v, i) => {
      const on = !off && !!r && r.hands.length > 1 && i === r.active;
      for (const c of v.cards) c.setGlow(on, !settings().reducedMotion);
    });
  }

  /** Raccoglie le carte della mano precedente verso il pozzo a sinistra. */
  private async clearTable(): Promise<void> {
    const cards = [...this.dealerViews, ...this.handViews.flatMap((h) => h.cards)];
    const hands = this.handViews;
    // Il tavolo e' subito libero: chi punta non aspetta che le carte siano uscite.
    this.handViews = [];
    this.dealerViews = [];
    this.dealerBadge.visible = false;
    this.insuranceChips.clear();
    for (const h of hands) {
      h.badge.visible = false;
      h.chips.clear();
    }
    this.arrange();
    if (cards.length && !settings().reducedMotion) {
      await Promise.all(cards.map((c, i) => c.sweep(this.stage.pit, i * 0.02, 0.35)));
    }
    for (const c of cards) if (!c.destroyed) c.destroy();
    for (const h of hands) if (!h.node.destroyed) h.node.destroy({ children: true });
  }

  // ═══════════════════════════════════════════════ REGOLE

  protected tutorialGame(): TutorialStep[] {
    return [
      { title: bs('tutGoalT'), text: bs('tutGoalX'), target: () => this.tableTarget() },
      { title: bs('tutMovesT'), text: bs('tutMovesX'), target: '.go-hud__bar' },
    ];
  }

  private tableTarget(): ReturnType<ReturnType<BlackjackScene['designTarget']>> {
    const { kind, w, h } = this.stage;
    return (kind === 'desk' ? this.designTarget(470, 120, 980, 700) : this.designTarget(0, 0, w, h))();
  }

  protected rules(): Node {
    return rulesPage(
      rulesHero(this.gameId),
      rulesSection('emerald', 'spade-suit', bs('rulesTable'), rulesBullets(bs('rulesTableBody').split('\n'))),
      rulesSection(
        'sapphire',
        'heart-suit',
        bs('rulesMoves'),
        rulesTerms([bs('rulesHit'), bs('rulesStand'), bs('rulesDouble'), bs('rulesSplit'), bs('rulesInsurance')])
      ),
      rulesSection(
        'gold',
        'coin',
        bs('rulesPays'),
        rulesTerms([bs('rulesPayBJ'), bs('rulesPayWin'), bs('rulesPayPush'), bs('rulesPayIns')]),
        rulesNote(bs('rulesRound'))
      ),
      rulesFootnote(bs('rulesRtp'))
    );
  }

  dispose(): void {
    // Le coroutine in volo trovano un gettone nuovo e non toccano piu' nulla.
    this.token++;
    this.btn = null;
    if (this.onMoveKey) window.removeEventListener('keydown', this.onMoveKey);
    this.onMoveKey = null;
    super.dispose();
  }
}

// ─────────────────────────────────────────────── AIUTI

function describe(o: HandOutcome, p: number, d: number, dBJ: boolean): string {
  switch (o.result) {
    case 'blackjack':
      return bs('blackjack');
    case 'bust':
      return bs('bust', { n: p });
    case 'push':
      return bs('push', { n: dBJ ? 'BJ' : p });
    case 'win':
      return d > 21 ? bs('dealerBust', { n: d }) : bs('win', { n: p, d });
    case 'lose':
      return dBJ ? bs('dealerBlackjack') : bs('lose', { n: p, d });
  }
}

/** Misura a cui si preparano le scritte delle pillole: quella a cui si vedono. */
const pillText = () => (getSceneDensity() === null ? 22 : 44);

/** Pillola scura con il totale: leggibile sopra qualunque carta o feltro. */
class Pill extends Container {
  private readonly shape = new Graphics();
  private readonly digits: Text;
  private readonly size = pillText();
  private half = 0;
  /** `x` di `place` e' il bordo sinistro. */
  private fromLeft = false;

  constructor() {
    super();
    this.digits = makeText('', 'value', this.size);
    this.addChild(this.shape, this.digits);
    this.set('', PALETTE.text.strong);
  }

  set(text: string, color: number): void {
    this.digits.text = text;
    this.digits.style.fill = color;
    const z = this.size;
    const w = Math.max(z * 2.4, this.digits.width + z * 1.3);
    const h = z * 1.74;
    this.shape.clear().roundRect(-w / 2, -h / 2, w, h, h / 2).fill({ color: PALETTE.plum.abyss, alpha: 0.82 });
    this.shape.roundRect(-w / 2, -h / 2, w, h, h / 2).stroke({ color: PALETTE.gold.core, width: z * 0.07, alpha: 0.9 });
    this.half = w / 2;
    this.anchorEdge();
  }

  /** `size`: altezza delle cifre. */
  place(x: number, y: number, size: number, left: boolean, dur: number): void {
    this.fromLeft = left;
    this.anchorEdge();
    const k = size / this.size;
    glide(this, { x, y }, dur);
    glide(this.scale, { x: k, y: k }, dur);
  }

  private anchorEdge(): void {
    this.pivot.x = this.fromLeft ? -this.half : 0;
  }
}

/** Porta un oggetto a dei valori: subito, o con un movimento. */
function glide(o: object, to: Record<string, number>, dur: number): void {
  gsap.killTweensOf(o, Object.keys(to).join(','));
  if (dur <= 0) Object.assign(o, to);
  else gsap.to(o, { ...to, duration: dur, ease: 'power2.inOut' });
}

const wait = (s: number) => new Promise<void>((res) => void gsap.delayedCall(s, res));

const RING_R = 64;

function ringTexture(): Texture {
  const S = RING_R * 2 + 12;
  return bake('bj/ring', S, S, (ctx) => ring(ctx, S / 2, S / 2, RING_R), { mip: true });
}

/** Segnaposto di una carta: tratti grossi, si vedono anche sul telefono. */
function slotTexture(): Texture {
  return bake('bj/slot', CARD_W + 8, CARD_H + 8, (ctx, w, h) => {
    ctx.translate(w / 2, h / 2);
    ctx.scale(1.7, 1.7);
    cardSlot(ctx, 0, 0, 1 / 1.7, 0.55);
  });
}

function ring(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = rgba(PALETTE.plum.abyss, 0.14);
  ctx.fill();
  goldArc(ctx, x, y, r, 0, Math.PI * 2, 2, 0.75);
}

const LOW_WORDS_Y = 190;

/** Schermo basso: solo la regola che conta, su due righe sotto il sabot. */
function lowWordsTexture(): Texture {
  return bake(`bj/words/${getLanguage()}`, 560, 130, (ctx, w) => {
    const cx = w / 2;
    const cy = -700 - LOW_WORDS_Y;
    const words = bs('tablePay').split(' ');
    arcText(ctx, words.slice(0, -4).join(' '), cx, cy, 918, 46);
    arcText(ctx, words.slice(-4).join(' '), cx, cy, 970, 46);
    goldArc(ctx, cx, cy, 1006, Math.PI * 0.43, Math.PI * 0.57, 1.8, 0.7);
  });
}

/** Il tavolo del telefono: feltro, bracciolo e, se ci stanno, le scritte ad arco. */
function phoneTableTexture(stage: BlackjackStage): Texture {
  return bake(`bj/table/${stage.kind}/${stage.w}/${getLanguage()}`, stage.w, stage.h, (ctx, w, h) => {
    const low = stage.kind === 'low';
    const edge = h * (low ? 0.5 : 0.34);
    const drop = h * (low ? 0.98 : 0.86);
    const turn = low ? 0.18 : 0.28;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(20, 20);
      ctx.lineTo(w - 20, 20);
      ctx.lineTo(w - 20, edge);
      ctx.bezierCurveTo(w - 60, drop, w * (1 - turn), h - 16, w / 2, h - 16);
      ctx.bezierCurveTo(w * turn, h - 16, 60, drop, 20, edge);
      ctx.closePath();
    };
    felt(ctx, w, h, path, h * 0.5);
    if (!low) {
      const cx = w / 2;
      const cy = -546;
      arcText(ctx, bs('tableRule'), cx, cy, 856, 32, { alpha: 0.9 });
      arcText(ctx, bs('tablePay'), cx, cy, 910, 52, { alpha: 0.98 });
      goldArc(ctx, cx, cy, 950, Math.PI * 0.35, Math.PI * 0.65, 1.8, 0.7);
      arcText(ctx, bs('tableIns'), cx, cy, 974, 27, { alpha: 0.8, spacing: 0.3 });
      goldArc(ctx, cx, cy, 998, Math.PI * 0.35, Math.PI * 0.65, 1.8, 0.7);
      feltStar(ctx, cx - 470, 299, 11, 0.8);
      feltStar(ctx, cx + 470, 299, 11, 0.8);
    }
    leatherRail(ctx, path, 28);
    brassEdge(ctx, path, 3);
  });
}

/** Velluto smeraldo e ombra del bracciolo: il feltro "scende" sotto la pelle. */
function felt(ctx: Ctx, w: number, h: number, path: () => void, light: number): void {
  path();
  velvet(ctx, w, h, FELT_EMERALD, w / 2, light, w * 0.55);
  ctx.save();
  path();
  ctx.clip();
  const v = ctx.createRadialGradient(w / 2, h * 0.45, h * 0.35, w / 2, h * 0.45, w * 0.6);
  v.addColorStop(0, rgba(PALETTE.plum.abyss, 0));
  v.addColorStop(1, rgba(PALETTE.plum.abyss, 0.3));
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/**
 * Il tavolo, cotto una volta: lato del banco dritto in alto, lato dei
 * giocatori a semicerchio in basso, come i tavoli veri. Le scritte seguono
 * archi concentrici al banco, cosi' "si leggono" dal posto del giocatore.
 */
function tableTexture(): Texture {
  return bake(
    `bj/table/${getLanguage()}`,
    1920,
    TABLE_H,
    (ctx, w, h) => {
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(120, 22);
        ctx.lineTo(w - 120, 22);
        ctx.lineTo(w - 120, 300);
        ctx.bezierCurveTo(w - 160, 690, 1340, h - 10, 960, h - 10);
        ctx.bezierCurveTo(580, h - 10, 160, 690, 120, 300);
        ctx.closePath();
      };
      felt(ctx, w, h, path, h * 0.5);

      // Le scritte e la fascia dell'assicurazione, su archi centrati sul banco.
      // Fra le carte del banco (fondo a ~324) e quelle del giocatore (cima a
      // ~479) ci sono 160 px: tre righe, misurate, non una di piu'.
      const cx = 960;
      const cy = ARC_CY;
      arcText(ctx, bs('tableRule'), cx, cy, 392, 22, { alpha: 0.85 });
      arcText(ctx, bs('tablePay'), cx, cy, 440, 34, { font: 'display', alpha: 0.95 });
      goldArc(ctx, cx, cy, 478, Math.PI * 0.21, Math.PI * 0.79, 1.6, 0.7);
      arcText(ctx, bs('tableIns'), cx, cy, 499, 17, { alpha: 0.7, spacing: 0.3 });
      goldArc(ctx, cx, cy, 520, Math.PI * 0.21, Math.PI * 0.79, 1.6, 0.7);
      feltStar(ctx, cx - 352, cy + 372, 8, 0.8);
      feltStar(ctx, cx + 352, cy + 372, 8, 0.8);

      // Postazioni: segnaposto delle carte e cerchio della puntata.
      for (const x of SEATS) {
        cardSlot(ctx, x, 640 - TABLE_Y, 150 / CARD_W, 0.3);
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, 824 - TABLE_Y, 46, 0, Math.PI * 2);
        ctx.fillStyle = rgba(PALETTE.plum.abyss, 0.108);
        ctx.fill();
        ctx.restore();
        goldArc(ctx, x, 824 - TABLE_Y, 46, 0, Math.PI * 2, 1.4, 0.6);
      }
      // Segnaposto del banco.
      cardSlot(ctx, 960 - 29, 226 - TABLE_Y, 140 / CARD_W, 0.3);
      cardSlot(ctx, 960 + 29, 226 - TABLE_Y, 140 / CARD_W, 0.3);

      // Bracciolo e ottone sopra a tutto.
      leatherRail(ctx, path, 30);
      brassEdge(ctx, path, 3);
    },
    { res: 1 }
  );
}
