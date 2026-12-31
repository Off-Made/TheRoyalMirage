/**
 * THE ROYAL MIRAGE — Arte del video poker
 *
 * La macchina e' un "cabinet" di lusso visto di fronte:
 *
 * tabella dei premi a sinistra, cinque carte a destra sul velluto zaffiro.
 * Le misure le decide `stage.ts`.
 *
 * Tutte le parti statiche si cuociono una volta; le luci della tabella
 * (colonna attiva, riga vincente) sono sprite a parte che la scena accende
 * e spegne senza ridisegnare nulla.
 */

import type { Texture } from 'pixi.js';
import { bake } from '@/art/textureCache';
import { PALETTE, css, rgba } from '@/art/palette';
import { goldFill, roundRectPath, setGlow, clearGlow, starPath } from '@/art/materials';
import { FONT_STACK } from '@/core/fonts';
import { CARD_W } from '@/games/cards/art';
import type { VideoPokerStage } from './stage';
import { ROWS } from './stage';
import { FELT_TURQUOISE, velvet, feltStar, cardSlot, embossedText } from '@/games/cards/table';

/** Chiave e densita' dei disegni: al telefono decide la scena, sul computer basta una volta e mezza. */
const key = (name: string, st: VideoPokerStage) => `vp/${name}/${st.kind}/${st.w}`;
const density = (st: VideoPokerStage) => (st.kind === 'desk' ? { res: 1.5 } : {});

/** Cornice della macchina con velluto e segnaposto delle carte. */
export function cabinetTexture(st: VideoPokerStage): Texture {
  return bake(key('cabinet', st), st.w, st.h, (ctx, w, h) => {
    // Corpo in lacca nera con filo d'oro: lo stesso cabinet delle slot.
    ctx.save();
    setGlow(ctx, PALETTE.plum.abyss, 30, 0.495);
    roundRectPath(ctx, 10, 10, w - 20, h - 20, 34);
    const lac = ctx.createLinearGradient(0, 0, 0, h);
    lac.addColorStop(0, css(PALETTE.plum.high));
    lac.addColorStop(0.5, css(PALETTE.plum.raised));
    lac.addColorStop(1, css(PALETTE.plum.abyss));
    ctx.fillStyle = lac;
    ctx.fill();
    clearGlow(ctx);
    ctx.restore();
    roundRectPath(ctx, 10, 10, w - 20, h - 20, 34);
    ctx.lineWidth = 5;
    ctx.strokeStyle = goldFill(ctx, 0, 0, w, h, { lightAngle: -Math.PI / 2, polish: 1 });
    ctx.stroke();
    roundRectPath(ctx, 19, 19, w - 38, h - 38, 27);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = rgba(PALETTE.gold.light, 0.45);
    ctx.stroke();

    // Pannello di velluto.
    const ix = 30;
    const iy = 30;
    const iw = w - 60;
    const ih = h - 60;
    roundRectPath(ctx, ix, iy, iw, ih, 22);
    velvet(ctx, w, h, FELT_TURQUOISE, w * 0.62, h * 0.6, w * 0.6);
    // Trama di losanghe appena accennata nel pelo del velluto.
    ctx.save();
    roundRectPath(ctx, ix, iy, iw, ih, 22);
    ctx.clip();
    ctx.strokeStyle = rgba(PALETTE.gold.light, 0.06);
    ctx.lineWidth = 1;
    for (let y = iy; y < iy + ih + 60; y += 56) {
      for (let x = ix; x < ix + iw + 60; x += 56) {
        const ox = ((y - iy) / 56) % 2 === 0 ? 0 : 28;
        starPath(ctx, x + ox, y, 12, 5, 4, -Math.PI / 2);
        ctx.stroke();
      }
    }
    ctx.restore();
    roundRectPath(ctx, ix, iy, iw, ih, 22);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = goldFill(ctx, ix, iy, iw, ih, { lightAngle: -Math.PI / 2 });
    ctx.stroke();

    // Stelle d'angolo, dalla parte delle carte.
    for (const y of [46, h - 46]) feltStar(ctx, w - 46, y, 12);
    for (const x of st.card.xs) {
      ctx.save();
      ctx.translate(x, st.card.y);
      ctx.scale(1.7, 1.7);
      cardSlot(ctx, 0, 0, st.card.w / CARD_W / 1.7, 0.35);
      ctx.restore();
    }
    if (st.kind !== 'low') embossedText(ctx, 'JACKS OR BETTER', st.pay.x + st.pay.w + 184, h - 78, 27, { alpha: 0.85, spacing: 0.12 });
  }, density(st));
}

/** Vetro scuro della tabella dei premi, con righe alternate e colonna rubino. */
export function paytableTexture(st: VideoPokerStage): Texture {
  const { pay } = st;
  return bake(key('pay', st), pay.w, pay.h, (ctx, w, h) => {
    const box = () => roundRectPath(ctx, 2, 2, w - 4, h - 4, 16);
    ctx.save();
    setGlow(ctx, PALETTE.plum.abyss, 18, 0.44);
    box();
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, css(PALETTE.plum.lifted));
    g.addColorStop(1, css(PALETTE.plum.abyss));
    ctx.fillStyle = g;
    ctx.fill();
    clearGlow(ctx);
    box();
    ctx.clip();
    ctx.fillStyle = rgba(PALETTE.gold.light, 0.06);
    for (let i = 1; i < ROWS; i += 2) ctx.fillRect(0, 10 + i * pay.rowH, w, pay.rowH);
    ctx.restore();
    // Colonna dei premi: rubino acceso, come le macchine vere.
    roundRectPath(ctx, w - pay.colW - 8, 8, pay.colW, h - 16, 8);
    const ruby = ctx.createLinearGradient(0, 0, 0, h);
    ruby.addColorStop(0, css(PALETTE.red.light));
    ruby.addColorStop(0.5, css(PALETTE.red.core));
    ruby.addColorStop(1, css(PALETTE.red.deep));
    ctx.fillStyle = ruby;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = goldFill(ctx, w - pay.colW, 0, pay.colW, h, { lightAngle: 0 });
    ctx.stroke();
    box();
    ctx.lineWidth = 3;
    ctx.strokeStyle = goldFill(ctx, 0, 0, w, h, { lightAngle: -Math.PI / 2, polish: 1 });
    ctx.stroke();
  }, density(st));
}

/** Riga accesa (combinazione in mano / vincente): barra d'oro traslucida. */
export function rowHighlightTexture(st: VideoPokerStage): Texture {
  return bake(key('row', st), st.pay.w - 16, Math.ceil(st.pay.rowH), (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, rgba(PALETTE.gold.core, 0.15));
    g.addColorStop(0.5, rgba(PALETTE.gold.light, 0.42));
    g.addColorStop(1, rgba(PALETTE.gold.core, 0.15));
    roundRectPath(ctx, 1, 2, w - 2, h - 4, 6);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = rgba(PALETTE.gold.hot, 0.95);
    ctx.stroke();
  }, density(st));
}

/** Cartiglio "TENUTA" sotto la carta. */
export function holdBadgeTexture(label: string): Texture {
  return bake(`vp/hold/${label}`, 168, 46, (ctx, w, h) => {
    ctx.save();
    setGlow(ctx, PALETTE.gold.light, 14, 0.8);
    roundRectPath(ctx, 6, 5, w - 12, h - 10, (h - 10) / 2);
    ctx.fillStyle = goldFill(ctx, 6, 5, w - 12, h - 10, { lightAngle: -Math.PI / 2, polish: 1 });
    ctx.fill();
    clearGlow(ctx);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = css(PALETTE.gold.shadow);
    ctx.stroke();
    ctx.restore();
    ctx.font = `800 21px ${FONT_STACK.display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '3px';
    ctx.fillStyle = rgba(PALETTE.gold.hot, 0.6);
    ctx.fillText(label, w / 2, h / 2 + 2);
    ctx.fillStyle = css(PALETTE.gold.shadow);
    ctx.fillText(label, w / 2, h / 2 + 1);
  });
}
