/**
 * THE ROYAL MIRAGE — Video poker "Jacks or Better 9/6"
 *
 *   world
 *   ├─ cabinet    cornice laccata e velluto zaffiro (art.ts, una texture)
 *   ├─ paytable   a sinistra: premi, colonna rubino, riga accesa
 *   ├─ title      la combinazione che si ha in mano, in grande
 *   └─ cards      cinque carte fisse con il loro cartiglio TENUTA
 *
 * Le posizioni le decide `stage.ts`, per computer e telefono.
 *
 * ── Il giro ──
 *   Distribuisci → placeBet(puntata) → cinque carte girate in fila
 *   click (o tasti 1-5) → TENUTA sulle carte da tenere
 *   Pesca → le altre si rigirano e arrivano le nuove → evaluate → settle
 *
 * Lo stato della mano vive in `VideoPokerMachine` (puro, testato): la
 * scena lo interroga e anima. `finish()` pesca UNA volta sola, quindi ne'
 * un doppio "Pesca" ne' l'uscita a meta' animazione possono pescare due
 * volte; il gettone `token` ferma le animazioni di una mano chiusa.
 *
 * Come sulle macchine vere, durante la scelta la tabella accende gia' la
 * riga della combinazione servita: e' l'aiuto che impedisce di scartare
 * per distrazione una coppia di Fanti.
 */

import { Container, Sprite, type Text } from 'pixi.js';
import { gsap } from 'gsap';
import { GameScene, type SceneHudOptions } from '@/games/common/GameScene';
import { makeText, textStyle } from '@/games/common/text';
import { fitTable } from '@/games/common/fitTable';
import { type Viewport } from '@/core/App';
import { button } from '@/ui/dom/el';
import { actions, settings, wallet } from '@/state/store';
import { formatMoney } from '@/state/wallet';
import { PALETTE } from '@/art/palette';
import { defaultRng } from '@/games/slots/engine/rng';
import { CardView } from '@/games/cards/CardView';
import { CARD_W, warmCardTextures } from '@/games/cards/art';
import { isModalOpen } from '@/ui/dom/Modal';
import { sfxBetConfirm, sfxCardDeal, sfxCardFlip, sfxChip, sfxLose } from '@/audio/synth';
import { PAYS, PAY_ORDER, PokerHand, type HandRank } from './rules';
import { bus } from '@/state/events';
import { videoPokerEvents } from '@/games/common/gameEvents';
import { VideoPokerMachine, type DrawResult } from './machine';
import { cabinetTexture, holdBadgeTexture, paytableTexture, rowHighlightTexture } from './art';
import { videoPokerStage, type VideoPokerStage } from './stage';
import { vs } from './strings';
import type { TutorialStep } from '@/ui/dom/Tutorial';
import { rulesFootnote, rulesHero, rulesNote, rulesPage, rulesSection, rulesSteps, rulesTable } from '@/games/common/rulesLayout';

type Phase = 'idle' | 'dealing' | 'hold' | 'drawing';

interface Pending {
  token: number;
  result: DrawResult;
}

export class VideoPokerScene extends GameScene {
  readonly name = 'videopoker';
  readonly gameId = 'videopoker' as const;
  protected backdropDim = 0.46;
  /** Il tavolo sta nella sala in marmo del palazzo, la stessa della lobby. */

  private readonly rng = defaultRng();
  private readonly machine = new VideoPokerMachine();
  private phase: Phase = 'idle';
  private token = 0;
  private pending: Pending | null = null;

  private cards: CardView[] = [];
  private holds: Sprite[] = [];
  /** Etichette "CAMBIA" della modalita' "tocca per scartare". */
  private discards: Sprite[] = [];

  /** Modalita' di tocco scelta nelle Impostazioni. */
  private get discardMode(): boolean {
    return settings().vpTapMode === 'discard';
  }
  private stage: VideoPokerStage = videoPokerStage(fitTable(1840, 826, false));
  private cab!: Sprite;
  private pay!: Sprite;
  private rowHL!: Sprite;
  /** Riga accesa, per rimetterla a posto quando cambia lo schermo. */
  private litRow = -1;
  private names: Text[] = [];
  private prizes: Text[] = [];
  /** La combinazione in mano, sopra le carte. */
  private handText!: Text;
  /** Promemoria dei tasti 1-5, solo dal computer. */
  private keysText!: Text;

  /** Tieni/Scarta dal tavolo: lo stesso dato della voce nelle Impostazioni. */
  private tapBtn: HTMLButtonElement | null = null;
  private readonly onKey = (e: KeyboardEvent) => this.handleKey(e);

  protected hudOptions(): SceneHudOptions {
    return {
      primaryLabel: vs('deal'),
      onPrimary: () => this.onPrimary(),
      betMode: 'stepper',
    };
  }

  protected build(): void {
    this.cab = new Sprite();
    this.pay = new Sprite();
    this.rowHL = new Sprite();
    this.rowHL.visible = false;
    const cells = new Container();
    for (const rank of PAY_ORDER) {
      const name = makeText(vs(rank).toUpperCase(), 'label', 33, { fill: PALETTE.gold.light, letterSpacing: 1.5 });
      name.anchor.set(0, 0.5);
      const prize = makeText(`${PAYS[rank]}×`, 'value', 37, { fill: PALETTE.text.strong });
      this.names.push(name);
      this.prizes.push(prize);
      cells.addChild(name, prize);
    }
    this.handText = makeText('', 'gold', 58);
    this.keysText = makeText(vs('keys'), 'small', 24);
    this.keysText.anchor.set(1, 0.5);

    const cardLayer = new Container();
    const badge = (label: string) => {
      const b = new Sprite(holdBadgeTexture(label));
      b.anchor.set(0.5);
      b.visible = false;
      // Il tocco e' della carta: il cartiglio le sta un po' sopra.
      b.eventMode = 'none';
      return b;
    };
    for (let i = 0; i < 5; i++) {
      const v = new CardView(null, { width: this.stage.card.w });
      v.eventMode = 'static';
      v.cursor = 'pointer';
      v.on('pointertap', () => this.toggleHold(i));
      this.cards.push(v);
      this.holds.push(badge(vs('held')));
      this.discards.push(badge(vs('discard')));
      cardLayer.addChild(v, this.holds[i]!, this.discards[i]!);
    }

    this.world.addChild(this.cab, this.pay, this.rowHL, cells, this.handText, this.keysText, cardLayer);
    this.arrange();
  }

  // ═══════════════════════════════════════════════ DISPOSIZIONE

  protected override fitWorld(vp: Viewport): void {
    const a = this.tableArea(vp);
    if (!a) return;
    const f = fitTable(a.w, a.h, vp.compact);
    this.placeWorld(f.k, a.x + f.dx, a.y + f.dy, f.stretch);
    if (f.kind === this.stage.kind && f.w === this.stage.w) return;
    this.stage = videoPokerStage(f);
    this.arrange();
  }

  private arrange(): void {
    const st = this.stage;
    const { pay } = st;
    this.cab.texture = cabinetTexture(st);
    this.pay.texture = paytableTexture(st);
    this.pay.position.set(pay.x, pay.y);
    this.rowHL.texture = rowHighlightTexture(st);
    this.rowHL.position.set(pay.x + 8, this.rowY(Math.max(0, this.litRow)));
    this.names.forEach((t, i) => {
      t.style.fontSize = pay.name;
      t.position.set(pay.x + 26, this.rowY(i) + pay.rowH / 2);
    });
    this.prizes.forEach((t, i) => {
      t.style.fontSize = pay.prize;
      t.position.set(pay.x + pay.w - pay.colW / 2 - 8, this.rowY(i) + pay.rowH / 2);
    });
    this.keysText.visible = st.kind === 'desk';
    this.keysText.position.set(st.w - 80, st.h - 78);
    this.handText.visible = !!st.title;
    if (st.title) {
      this.handText.style = textStyle('gold', st.title.size);
      this.handText.position.set(st.title.x, st.title.y);
    }
    this.cards.forEach((c, i) => {
      gsap.killTweensOf(c, 'x,y');
      c.scale.set(st.card.w / CARD_W);
      c.position.set(st.card.xs[i]!, this.cardY(i));
      for (const b of [this.holds[i]!, this.discards[i]!]) {
        b.position.set(st.card.xs[i]!, st.badgeY);
        b.scale.set(st.badgeW / 168);
      }
    });
  }

  private rowY(i: number): number {
    return this.stage.pay.y + 10 + i * this.stage.pay.rowH;
  }

  /** Durante la scelta: una carta tenuta si alza, una da cambiare si abbassa. */
  private cardY(i: number): number {
    const { card, lift } = this.stage;
    if (this.phase !== 'hold') return card.y;
    const held = this.machine.held[i]!;
    if (this.discardMode) return held ? card.y : card.y + Math.max(8, lift);
    return held ? card.y - lift : card.y;
  }

  /** Cuoce il mazzo a tavolo fermo. Vedi `BlackjackScene.tick`. */
  protected tick(): void {
    if (!this.roundActive) warmCardTextures(2);
    this.watchSharpness(this.phase === 'dealing' || this.phase === 'drawing', this.phase === 'idle');
  }

  async enter(): Promise<void> {
    this.sharpArt(1.1);
    await super.enter();
    this.tapBtn = button('', { variant: 'secondary', size: 'sm', onClick: () => this.toggleTapMode() });
    this.tapBtn.classList.add('go-hud__toggle');
    this.hud.topExtra.append(this.tapBtn);
    window.addEventListener('keydown', this.onKey);
    this.refreshControls();
    this.hud.message(vs('hintIdle'));
  }

  // ═══════════════════════════════════════════════ STATO

  private get disposed(): boolean {
    return this.root.destroyed;
  }

  private alive(t: number): boolean {
    return !this.disposed && this.token === t;
  }

  private get speed(): number {
    return settings().reducedMotion ? 0.05 : 1;
  }

  /** Puntata dell'HUD: la mano in corso usa quella fissata alla distribuzione. */
  private get denom(): number {
    return wallet().bet;
  }

  /**
   * Solo a mano ferma: a carte servite il modo ha gia' deciso quali carte
   * partono tenute (`holdAll` in modalita' Scarta), e cambiarlo li' le
   * scambierebbe di significato sotto gli occhi del giocatore.
   */
  private toggleTapMode(): void {
    if (this.phase !== 'idle') return;
    actions.updateSettings({ vpTapMode: this.discardMode ? 'hold' : 'discard' });
    this.hud.message(this.discardMode ? vs('tapNowDiscard') : vs('tapNowHold'));
    this.refreshControls();
  }

  private refreshControls(): void {
    const free = this.phase === 'idle';
    if (this.tapBtn) {
      this.tapBtn.textContent = this.discardMode ? vs('tapDiscard') : vs('tapHold');
      this.tapBtn.disabled = !free;
    }
    this.hud.lockBet(!free);
    this.hud.setPrimary(this.phase === 'hold' || this.phase === 'drawing' ? vs('draw') : vs('deal'), {
      enabled: free || this.phase === 'hold',
    });
  }

  private highlightRow(rank: HandRank | null, strong: boolean): void {
    gsap.killTweensOf(this.rowHL);
    const i = rank ? PAY_ORDER.indexOf(rank as (typeof PAY_ORDER)[number]) : -1;
    this.litRow = i;
    if (i < 0) {
      this.rowHL.visible = false;
      return;
    }
    this.rowHL.visible = true;
    this.rowHL.y = this.rowY(i);
    this.rowHL.alpha = strong ? 1 : 0.7;
    if (strong && !settings().reducedMotion) gsap.to(this.rowHL, { alpha: 0.55, duration: 0.45, yoyo: true, repeat: 7, ease: 'sine.inOut' });
  }

  // ═══════════════════════════════════════════════ CONTROLLI

  private onPrimary(): void {
    if (this.phase === 'idle') void this.deal();
    else if (this.phase === 'hold') void this.draw();
  }

  private handleKey(e: KeyboardEvent): void {
    if (e.repeat || isModalOpen()) return;
    const tgt = e.target as HTMLElement | null;
    if (tgt && /^(INPUT|TEXTAREA|SELECT)$/.test(tgt.tagName)) return;
    const m = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
    if (!m) return;
    e.preventDefault();
    this.toggleHold(Number(m[1]) - 1);
  }

  private toggleHold(i: number): void {
    if (this.phase !== 'hold' || !this.machine.toggle(i)) return;
    sfxChip();
    this.paintHold(i);
  }

  /**
   * Stato visivo di una carta durante la scelta. "Tieni": la carta tenuta
   * brilla e porta TENUTA. "Scarta": tutte partono tenute, quella toccata
   * si abbassa, si spegne e porta CAMBIA. Il motore e' lo stesso: cambia solo
   * cosa significa il tocco.
   */
  private paintHold(i: number): void {
    const held = this.machine.held[i]!;
    const card = this.cards[i]!;
    if (this.discardMode) {
      this.holds[i]!.visible = false;
      this.discards[i]!.visible = !held;
      card.setGlow(false, false);
      card.alpha = held ? 1 : 0.5;
    } else {
      this.discards[i]!.visible = false;
      this.holds[i]!.visible = held;
      card.alpha = 1;
      card.setGlow(held, !settings().reducedMotion);
    }
    gsap.killTweensOf(card, 'y');
    gsap.to(card, { y: this.cardY(i), duration: 0.12 * this.speed });
  }

  // ═══════════════════════════════════════════════ LA MANO

  private async deal(): Promise<void> {
    if (this.phase !== 'idle') return;
    const denom = this.denom;
    const stake = this.machine.stake(denom);
    if (!this.placeBet(stake)) {
      this.hud.message(vs('insufficient'), 'warn');
      return;
    }
    const t = ++this.token;
    this.roundActive = true;
    this.phase = 'dealing';
    sfxBetConfirm();
    this.machine.start(new PokerHand(this.rng), denom);
    this.hud.setWin(0);
    this.hud.message('');
    this.handText.text = '';
    this.highlightRow(null, false);
    this.refreshControls();

    // Giu' le carte della mano precedente, tutte insieme.
    await Promise.all(
      this.cards.map((c, i) => {
        this.holds[i]!.visible = false;
        this.discards[i]!.visible = false;
        c.alpha = 1;
        c.setGlow(false, false);
        gsap.killTweensOf(c);
        c.y = this.stage.card.y;
        return c.flip(false, 0.24 * this.speed);
      })
    );
    if (!this.alive(t)) return;
    const hand = this.machine.hand!;
    for (let i = 0; i < 5; i++) {
      this.cards[i]!.setCard(hand.cards[i]!);
      sfxCardDeal();
      await this.cards[i]!.flip(true, 0.26 * this.speed);
      if (!this.alive(t)) return;
    }

    this.phase = 'hold';
    if (this.discardMode) {
      this.machine.holdAll();
      for (let i = 0; i < 5; i++) this.paintHold(i);
    }
    const pre = this.machine.preview();
    if (pre && pre.rank !== 'nothing') {
      this.handText.text = vs(pre.rank).toUpperCase();
      this.highlightRow(pre.rank, false);
    }
    this.hud.message(vs(this.discardMode ? 'hintDiscard' : 'hint'));
    this.refreshControls();
  }

  private async draw(): Promise<void> {
    if (this.phase !== 'hold') return;
    const result = this.machine.finish();
    if (!result) return;
    const t = this.token;
    this.pending = { token: t, result };
    this.phase = 'drawing';
    this.hud.message('');
    this.refreshControls();

    const hand = this.machine.hand!;
    // CAMBIA parla della carta vecchia: sparisce quando si gira, e quella nuova arriva gia' piena.
    for (const i of result.replaced) {
      const card = this.cards[i]!;
      this.discards[i]!.visible = false;
      gsap.killTweensOf(card, 'y,alpha');
      gsap.to(card, { y: this.stage.card.y, alpha: 1, duration: 0.16 * this.speed });
    }
    await Promise.all(result.replaced.map((i) => this.cards[i]!.flip(false, 0.22 * this.speed)));
    if (!this.alive(t)) return;
    for (const i of result.replaced) {
      this.cards[i]!.setCard(hand.cards[i]!);
      sfxCardFlip();
      await this.cards[i]!.flip(true, 0.26 * this.speed);
      if (!this.alive(t)) return;
    }
    this.finishHand(t);
  }

  /** Salda la mano UNA volta: dalla fine dell'animazione o da `resolvePending`. */
  private settleOnce(): Pending | null {
    const p = this.pending;
    if (!p) return null;
    this.pending = null;
    this.settle(p.result.stake, p.result.win);
    this.roundActive = false;
    // Momenti per i riconoscimenti: poker e scala reale.
    for (const kind of videoPokerEvents(p.result.evaluation.rank)) bus.emit('game:event', { game: this.gameId, kind });
    return p;
  }

  private finishHand(t: number): void {
    const p = this.pending;
    if (!p || p.token !== t) return;
    this.settleOnce();
    const { evaluation, win, stake } = p.result;
    this.phase = 'idle';
    this.refreshControls();
    this.hud.setWin(win);
    for (const h of this.holds) h.visible = false;
    for (const d of this.discards) d.visible = false;
    this.cards.forEach((c, i) => {
      gsap.killTweensOf(c);
      c.alpha = 1;
      c.y = this.stage.card.y;
      c.setGlow(evaluation.cards.includes(i), !settings().reducedMotion);
    });
    if (win > 0) {
      this.handText.text = evaluation.rank === 'royalFlush' ? vs('royalTitle') : vs(evaluation.rank).toUpperCase();
      this.highlightRow(evaluation.rank, true);
      this.hud.message(vs('youWin', { hand: vs(evaluation.rank), amount: formatMoney(win) }), 'win');
      const at = this.fx.toLocal({ x: this.stage.card.xs[2]!, y: this.stage.winY }, this.world);
      void this.presenter.present(win, stake, {
        x: at.x,
        y: at.y,
        title: evaluation.rank === 'royalFlush' ? vs('royalTitle') : undefined,
        forceBig: evaluation.rank === 'royalFlush',
      });
    } else {
      this.handText.text = '';
      this.highlightRow(null, false);
      this.hud.message(vs('noWin'));
      sfxLose();
    }
  }

  protected resolvePending(): void {
    // A mano aperta la macchina pesca con le carte gia' tenute e paga.
    if (this.phase === 'hold' || this.phase === 'dealing') {
      const result = this.machine.finish();
      if (result) this.pending = { token: this.token, result };
    }
    this.settleOnce();
    this.token++;
    this.phase = 'idle';
  }

  // ═══════════════════════════════════════════════ REGOLE

  protected tutorialGame(): TutorialStep[] {
    return [
      { title: vs('tutPayT'), text: vs('tutPayX'), target: this.pixiTarget(() => this.pay) },
      {
        title: vs('tutCardsT'),
        text: vs(this.discardMode ? 'tutCardsDiscard' : 'tutCardsHold'),
        target: () => {
          const { card } = this.stage;
          return this.designTarget(card.xs[0]! - card.w / 2, card.y - card.h / 2, card.xs[4]! - card.xs[0]! + card.w, card.h + 40)();
        },
      },
      { title: vs('tutCoinsT'), text: vs('tutCoinsX'), target: '.go-hud__meter--bet' },
    ];
  }

  protected rules(): Node {
    return rulesPage(
      rulesHero(this.gameId),
      rulesSection('emerald', 'joker', vs('rulesHow'), rulesSteps([vs('rules1'), vs('rules2'), vs('rules3'), vs('rules4')])),
      rulesSection(
        'gold',
        'crown',
        vs('rulesPays'),
        rulesTable(
          [vs('rulesHand'), vs('rulesPay')],
          PAY_ORDER.map((rank) => [vs(rank), `${PAYS[rank]}×`] as const)
        ),
        rulesNote(vs('rulesNote')),
        rulesNote(vs('rulesExit'))
      ),
      rulesFootnote(vs('rulesRtp'))
    );
  }

  dispose(): void {
    this.token++;
    window.removeEventListener('keydown', this.onKey);
    gsap.killTweensOf(this.rowHL);
    super.dispose();
  }
}
