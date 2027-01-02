/**
 * THE ROYAL MIRAGE — Il biglietto di compleanno (D119; bozze 111 e 113): auguri
 * e regali da una parte, la slot dei giri dall'altra. Riscuotendo il biglietto
 * entra in un pacco, il pacco trema, si apre e ne esce "Regalo riscosso!".
 */
import { iconUrl, type IconName } from '@/art/images';
import { PALETTE, css } from '@/art/palette';
import { sfxCoin, sfxDenied } from '@/audio/synth';
import type { ClaimAnswer } from '@/cloud/birthday';
import { gameById } from '@/games/registry';
import { applyTranslations, t, type TranslationKey } from '@/i18n';
import { GIFT_AMOUNT, GIFT_BET, GIFT_SLOTS, GIFT_SPINS, type GiftSlot } from '@/state/birthday';
import { formatMoney } from '@/state/wallet';
import { motionOff } from '../motion';
import { button, div, el } from './el';
import { gameCover } from './GameCover';
import { closeModal, showModal } from './Modal';
import { toast } from './Toasts';

export interface BirthdayCardOptions {
  name: string;
  /** Giorni che restano dopo oggi: 0 = oggi e' l'ultimo. */
  daysLeft: number;
  claim: (slot: GiftSlot) => Promise<ClaimAnswer>;
  play: (slot: GiftSlot) => void;
}

const SOFT = 'cubic-bezier(.35,.05,.2,1)';
const img = (name: IconName, size: number) => el('img', { attrs: { src: iconUrl(name), alt: '', 'aria-hidden': true, width: size, height: size, draggable: 'false' } });
/** 500 €, senza i decimali: e' un regalo, non uno scontrino. */
const round = (cents: number) => formatMoney(cents).replace(/[.,]00(?=\D*$)/, '');

const gift = (icon: IconName, big: HTMLElement, small: string) => div('go-bday__gift', img(icon, 38), big, el('span', { text: small }));

// Il pacco: davanti e dietro separati, la card esce da in mezzo.
const BOX_BACK = '<svg viewBox="0 0 210 220" aria-hidden="true"><rect class="d3" x="18" y="74" width="174" height="60" rx="9"/><rect class="d2" x="18" y="74" width="174" height="60" rx="9"/><rect class="d3" x="26" y="80" width="158" height="44" rx="6"/></svg>';
const BOX_FRONT =
  '<svg viewBox="0 0 210 220" aria-hidden="true"><rect class="d3" x="18" y="86" width="174" height="126" rx="12"/><rect class="p2" x="18" y="86" width="174" height="126" rx="12"/><rect class="d3" x="18" y="86" width="174" height="26" opacity=".35"/><rect class="g1" x="92" y="86" width="26" height="126"/><rect class="g2" x="92" y="86" width="8" height="126"/>' +
  '<g class="lid"><path class="g1" d="M105 48C78 6 40 14 46 36c4 16 40 14 59 12Z"/><path class="g2" d="M105 48c27-42 65-34 59-12-4 16-40 14-59 12Z"/><rect class="p1" x="8" y="48" width="194" height="44" rx="11"/><rect class="p0" x="8" y="48" width="194" height="12" rx="6" opacity=".7"/><rect class="g1" x="90" y="48" width="30" height="44"/><rect class="g2" x="90" y="48" width="9" height="44"/><circle class="g3" cx="105" cy="47" r="11"/><circle class="g1" cx="105" cy="45" r="9"/></g></svg>';

/** Coriandoli dal pacco. Il disegno si toglie da solo quando sono caduti tutti. */
function confetti(host: HTMLElement, x: number, y: number): void {
  const cv = el('canvas', { class: 'go-bday__confetti', attrs: { 'aria-hidden': true } }) as HTMLCanvasElement;
  const cx = cv.getContext('2d');
  if (!cx) return;
  host.append(cv);
  const k = Math.min(2, devicePixelRatio);
  cv.width = innerWidth * k;
  cv.height = innerHeight * k;
  const colors = [PALETTE.neon.pink, PALETTE.neon.halo, PALETTE.gold.core, PALETTE.gold.light, PALETTE.win.core, PALETTE.neon.cyan].map((c) => css(c));
  let bits = Array.from({ length: 110 }, (_, i) => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.7;
    const f = 13 * (0.45 + Math.random() * 0.75);
    return { x, y, vx: Math.cos(a) * f, vy: Math.sin(a) * f, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, s: 6 + Math.random() * 6, c: colors[i % colors.length]!, age: 0, p: Math.random() * 6 };
  });
  let last = performance.now();
  const draw = (now: number) => {
    if (!cv.isConnected) return;
    const d = Math.min(2.5, (now - last) / 16.7); // stessa velocita' a 60 e a 120 Hz
    last = now;
    cx.setTransform(k, 0, 0, k, 0, 0);
    cx.clearRect(0, 0, innerWidth, innerHeight);
    bits = bits.filter((b) => b.y < innerHeight + 30 && b.age < 190);
    for (const b of bits) {
      b.age += d;
      b.vx *= 0.985 ** d;
      b.vy = b.vy * 0.985 ** d + 0.2 * d;
      b.x += (b.vx + Math.sin(b.age / 9 + b.p) * 0.7) * d;
      b.y += b.vy * d;
      b.r += b.vr * d;
      cx.save();
      cx.translate(b.x, b.y);
      cx.rotate(b.r);
      cx.scale(1, Math.abs(Math.cos(b.age / 7 + b.p)));
      cx.globalAlpha = Math.max(0, Math.min(1, (190 - b.age) / 40));
      cx.fillStyle = b.c;
      cx.fillRect(-b.s / 2, -b.s / 3, b.s, b.s * 0.66);
      cx.restore();
    }
    if (bits.length) requestAnimationFrame(draw);
    else cv.remove();
  };
  requestAnimationFrame(draw);
}

export function showBirthdayCard(o: BirthdayCardOptions): void {
  let slot: GiftSlot = GIFT_SLOTS[0];
  const title = o.name ? t('bday.title', { name: o.name }) : t('bday.titleNoName');

  const choices = GIFT_SLOTS.map((id) => {
    const b = el('button', { class: 'go-bday__slot', attrs: { type: 'button', role: 'radio' }, on: { click: () => pick(id) } }, gameCover(id, 'sm'), el('span', { i18n: gameById(id).nameKey })) as HTMLButtonElement;
    b.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const i = (GIFT_SLOTS.indexOf(id) + step + GIFT_SLOTS.length) % GIFT_SLOTS.length;
      pick(GIFT_SLOTS[i]!);
      choices[i]!.focus();
    });
    return b;
  });
  const pick = (id: GiftSlot) => {
    slot = id;
    choices.forEach((b, i) => {
      const on = GIFT_SLOTS[i] === id;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  };
  pick(slot);

  const take = button({ i18n: 'bday.claim' }, { variant: 'primary', size: 'lg', class: 'go-bday__cta', onClick: () => void claim() });
  const ticket = div(
    'go-bday__ticket',
    div(
      'go-bday__left',
      div('go-bday__head', img('party-popper', 84), el('h3', { text: title }), el('p', { i18n: 'bday.sub' })),
      div(
        'go-bday__gifts',
        gift('money-bag', el('b', { text: round(GIFT_AMOUNT) }), t('bday.career')),
        gift('slot-machine', el('b', { text: t('bday.nSpins', { n: GIFT_SPINS }) }), t('bday.each', { amount: round(GIFT_BET) }))
      )
    ),
    div(
      'go-bday__right',
      el('p', { class: 'go-bday__ask', id: 'go-bday-ask', i18n: 'bday.where' }),
      el('div', { class: 'go-bday__slots', attrs: { role: 'radiogroup', 'aria-labelledby': 'go-bday-ask' } }, ...choices),
      div('go-bday__foot', take, el('small', { text: o.daysLeft <= 0 ? t('bday.footLast') : o.daysLeft === 1 ? t('bday.footOne') : t('bday.footDays', { n: o.daysLeft }) }))
    )
  );
  const stage = div('go-bday', ticket);

  async function claim(): Promise<void> {
    take.disabled = true;
    take.classList.add('is-busy');
    const r = await o.claim(slot);
    if (!stage.isConnected) return;
    take.classList.remove('is-busy');
    if (r.status === 'offline') {
      take.disabled = false;
      sfxDenied();
      toast(t('backup.needNet'), 'warn');
      return;
    }
    if (r.status !== 'ok') {
      closeModal();
      toast(t('bday.over'), 'info');
      return;
    }
    await unwrap(r.slot);
  }

  async function unwrap(got: GiftSlot): Promise<void> {
    const still = motionOff();
    const money = el('b', { class: 'numeric', text: round(GIFT_AMOUNT) });
    const spins = el('b', { class: 'numeric', text: t('bday.nSpins', { n: GIFT_SPINS }) });
    const go = button({ i18n: 'bday.play' }, {
      variant: 'primary',
      size: 'lg',
      class: 'go-bday__cta',
      onClick: () => {
        closeModal();
        o.play(got);
      },
    });
    const done = div(
      'go-bday__done',
      img('party-popper', 66),
      el('h3', { i18n: 'bday.done' }),
      div('go-bday__gifts', gift('money-bag', money, t('bday.inBalance')), gift('slot-machine', spins, t('bday.on', { game: t(gameById(got).nameKey) }))),
      div('go-bday__buttons', go, button({ i18n: 'bday.later' }, { variant: 'ghost', size: 'md', class: 'go-bday__later', onClick: () => closeModal() }))
    );
    done.setAttribute('role', 'status');
    applyTranslations(done);
    const coins = () => [0, 0.08, 0.17].forEach((d) => sfxCoin(d));

    if (still) {
      ticket.remove();
      stage.append(done);
      coins();
      go.focus();
      return;
    }

    const alive = () => stage.isConnected;
    const anim = (e: Element, k: Keyframe[], opt: KeyframeAnimationOptions) => e.animate(k, { fill: 'both', easing: SOFT, ...opt }).finished.catch(() => undefined);
    const pause = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
    const back = div('go-bday__box go-bday__box--back');
    const front = div('go-bday__box');
    back.innerHTML = BOX_BACK;
    front.innerHTML = BOX_FRONT;
    const lid = front.querySelector<SVGElement>('.lid')!;
    stage.classList.add('is-opening');
    ticket.inert = true;
    stage.append(front);

    void anim(ticket, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(20px) scale(.16)', opacity: 1, offset: 0.85 }, { transform: 'translateY(40px) scale(.1)', opacity: 0 }], { duration: 480, easing: 'cubic-bezier(.5,0,.7,.4)' });
    await anim(front, [{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 360, delay: 260, easing: 'cubic-bezier(.2,1.3,.3,1)' });
    for (const a of [3, 6]) {
      if (!alive()) return;
      await anim(front, [0, -a, a, -a * 0.7, a * 0.5, 0].map((d) => ({ transform: `rotate(${d}deg)` })), { duration: 340, easing: 'linear' });
      await pause(90);
    }
    if (!alive()) return;

    // Il biglietto tiene il posto: cosi' il palco non cambia misura mentre il pacco si apre.
    done.style.opacity = '0';
    stage.append(back, done);
    const W = front.offsetWidth;
    const H = front.offsetHeight;
    // La card piccola deve stare dentro la scatola, nascosta dal davanti.
    const k = Math.min((W * 0.7) / done.offsetWidth, (H * 0.5) / done.offsetHeight);
    const down = H * 0.19;
    const up = -H * 0.16 - (done.offsetHeight * k) / 2;
    const q = front.getBoundingClientRect();
    confetti(stage, q.left + q.width / 2, q.top + q.height * 0.4);
    coins();
    void anim(lid, [{ transform: 'none', opacity: 1 }, { transform: 'translate(70px,-170px) rotate(64deg)', opacity: 0 }], { duration: 620, easing: 'cubic-bezier(.2,.7,.4,1)' });
    done.style.opacity = '';
    await anim(done, [{ transform: `translateY(${down}px) scale(${k})` }, { transform: `translateY(${up}px) scale(${k * 1.06})` }], { duration: 560, delay: 90, easing: 'cubic-bezier(.25,.8,.35,1)' });
    if (!alive()) return;
    done.classList.add('is-out');
    const t0 = performance.now();
    const count = (now: number) => {
      const x = Math.min(1, Math.max(0, now - t0) / 700);
      const y = 1 - (1 - x) ** 3;
      money.textContent = round(Math.round((GIFT_AMOUNT / 100) * y) * 100);
      spins.textContent = t('bday.nSpins', { n: Math.round(GIFT_SPINS * y) });
      if (x < 1 && alive()) requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
    for (const e of [front, back]) void anim(e, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(46px) scale(.86)', opacity: 0 }], { duration: 360, delay: 60 });
    await anim(done, [{ transform: `translateY(${up}px) scale(${k * 1.06})` }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.3,1.25,.4,1)' });
    if (!alive()) return;
    for (const e of [front, back, ticket]) e.remove();
    go.focus();
  }

  applyTranslations(stage);
  showModal({ titleKey: 'bday.home' as TranslationKey, body: stage, width: 840 });
  stage.closest('.go-modal')?.classList.add('go-bday-modal');
  take.focus();
}
