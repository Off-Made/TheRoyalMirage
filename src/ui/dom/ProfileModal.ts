/**
 * THE ROYAL MIRAGE — Modale profilo
 *
 * Nome, rango, statistiche, storico delle ultime giocate.
 *
 * Il dato più onesto che mostriamo è il RISULTATO NETTO (vinto - puntato).
 * Un casinò vero non te lo dice mai; qui sì, perché il gioco è una
 * simulazione e capire la matematica fa parte dell'esperienza.
 */

import { button, div, el, progressBar } from './el';
import { showModal } from './Modal';
import { getState, wallet, progression, actions, modeDef } from '@/state/store';
import { tierFor, tierProgress, nextTier, VIP_TIERS } from '@/state/progression';
import { formatMoney } from '@/state/wallet';
import { rewardsSummary } from '@/state/rewards';
import { t, num, getLanguage } from '@/i18n';
import { formatPlayTime } from '@/state/playTime';
import type { TranslationKey } from '@/i18n';
import { PALETTE, css } from '@/art/palette';
import { ACHIEVEMENTS, ACHIEVEMENT_COUNT } from '@/state/achievements';
import { GAMES } from '@/games/registry';
import { challengeSection } from './ChallengeViews';
import { accountDisplayName, accountOpener, accountUsername, paintAvatar } from '../accountEntry';

/** Nome leggibile del gioco di una transazione (lo storico salva l'id). */
function gameName(id: string): string {
  const g = GAMES.find((x) => x.id === id);
  return g ? t(g.nameKey) : id;
}

function statCell(labelKey: TranslationKey, value: string, accent?: string): HTMLElement {
  const v = el('span', { class: 'go-pstat__value numeric', text: value });
  if (accent) v.style.color = accent;
  return div('go-pstat', el('span', { class: 'go-pstat__label', i18n: labelKey }), v);
}

export interface ProfileHandlers {
  /** "Prova la sfida" (sezione Sfida High Roller senza tentativi). */
  onTryChallenge?: () => void;
}

export function openProfile(handlers: ProfileHandlers = {}): void {
  const state = getState();
  const w = wallet();
  const p = progression();
  const tier = tierFor(p.xp);
  const next = nextTier(tier.level);

  // ── Intestazione: nome modificabile + rango
  const nameInput = el('input', {
    class: 'go-input go-profile__name',
    attrs: {
      type: 'text',
      maxlength: 18,
      value: state.profile.name,
      spellcheck: 'false',
      autocomplete: 'off',
    },
    i18nAttr: { placeholder: 'profile.namePlaceholder' },
    on: {
      // `input` e non `change`: salviamo mentre si scrive, così chiudere la
      // modale senza premere Invio non perde il nome.
      input: (e) => actions.setName((e.target as HTMLInputElement).value),
    },
  });

  const open = accountOpener();
  const accName = accountDisplayName();
  const withAccount = !!open && accName !== null;

  const rankBadge = el('span', { class: 'go-profile__rank', text: t(tier.key as TranslationKey) });
  rankBadge.style.color = css(tier.color);
  rankBadge.style.borderColor = css(tier.color);

  const xpBar = progressBar(tierProgress(p.xp));
  const xpText = el('span', {
    class: 'go-profile__xp numeric',
    text: next
      ? `${num(p.xp)} / ${num(next.xp)} ${t('common.xp')}`
      : `${num(p.xp)} ${t('common.xp')} · ${t('vip.maxed')}`,
  });

  // Con l'account (bozza 32, Mirko 22/12): foto grande, nome e username a meta'
  // della foto; a destra il livello VIP e "Account", alti uguali. Il nome si
  // cambia dall'Account (3.6a). Senza account: il nome scritto qui, come prima.
  let identity: HTMLElement;
  if (withAccount) {
    const circle = el('span', { class: 'go-profile-btn__avatar go-profile__avatar', attrs: { 'aria-hidden': true } });
    paintAvatar(circle, accName!);
    const user = accountUsername();
    identity = div(
      'go-profile__identity go-profile__identity--account',
      div(
        'go-profile__who',
        circle,
        div(
          'go-profile__who-text',
          el('span', { class: 'go-profile__name--account', text: accName! }),
          user ? el('span', { class: 'go-profile__username', text: `@${user}` }) : null
        )
      ),
      div('go-profile__side', rankBadge, button({ i18n: 'account.open' }, { variant: 'secondary', size: 'sm', class: 'go-profile__account', onClick: open! }))
    );
  } else {
    identity = div('go-profile__identity', div('go-profile__name-row', el('label', { class: 'go-pstat__label', i18n: 'profile.name' }), nameInput), rankBadge);
  }

  const header = div(
    'go-profile__head',
    identity,
    div('go-profile__xp-row', xpBar, xpText)
    // Niente piu' "puntata massima" del rango: la puntata e' libera fino al saldo.
  );

  // ── Statistiche
  const net = w.totalWon - w.totalWagered;
  const stats = div(
    'go-profile__stats',
    statCell('hud.balance', formatMoney(w.balance)),
    statCell('profile.totalWagered', formatMoney(w.totalWagered)),
    statCell('profile.totalWon', formatMoney(w.totalWon)),
    statCell('profile.biggestWin', formatMoney(w.biggestWin)),
    statCell('profile.spins', num(w.spins)),
    statCell('profile.playTime', formatPlayTime(getState().profile.playSeconds ?? 0, getLanguage())),
    statCell(
      'profile.netResult',
      `${net >= 0 ? '+' : '−'}${formatMoney(Math.abs(net))}`,
      net >= 0 ? css(PALETTE.win.core) : css(PALETTE.loss.core)
    )
  );
  // Premi (3.18r): i soldi del saldo che non vengono dalle giocate. Come le
  // altre caselle, sono quelli della modalita' in cui si sta giocando.
  const mode = modeDef();
  const r = rewardsSummary(w, mode.progression ? p : null, mode.startingBalance);
  stats.append(statCell('profile.rewards', `+${formatMoney(r.total)}`, css(PALETTE.gold.light)));
  if (r.parts && r.total > 0) {
    const row = (key: TranslationKey, cents: number) =>
      div('go-prewards__row', el('dt', { class: 'go-pstat__label', i18n: key }), el('dd', { class: 'numeric', text: formatMoney(cents) }));
    stats.append(
      el(
        'dl',
        { class: 'go-pstat go-prewards' },
        mode.progression ? row('menu.achievements', r.parts.achievements) : null,
        mode.progression ? row('profile.rewards.vip', r.parts.vip) : null,
        r.parts.birthday > 0 ? row('profile.rewards.birthday', r.parts.birthday) : null,
        row(mode.progression ? 'profile.rewards.gifts' : mode.autoRefill ? 'profile.rewards.refills' : 'profile.rewards.daily', r.parts.gifts)
      )
    );
  }

  // ── Riconoscimenti e giochi provati
  const meta = div(
    'go-profile__meta',
    el('span', {
      class: 'go-pstat__label',
      text: t('profile.achievementsCount', { n: p.achievements.length, total: ACHIEVEMENT_COUNT }),
    }),
    el('span', {
      class: 'go-pstat__label',
      text: `${t('profile.gamesPlayed')}: ${p.gamesPlayed.length} / ${GAMES.length}`,
    }),
    el('span', { class: 'go-pstat__label', text: t('daily.streak', { n: p.streak }) })
  );

  // ── Per gioco: puntato, vinto, netto e ritorno EFFETTIVO accanto al
  // teorico. Con pochi giri il ritorno effettivo balla molto: e' proprio
  // la lezione (la varianza), e il teorico accanto la rende leggibile.
  const statRows = GAMES.map((g) => ({ g, s: w.stats.find((x) => x.game === g.id) }))
    .filter((r) => r.s && r.s.rounds > 0)
    .map(({ g, s }) => {
      const netG = s!.won - s!.wagered;
      const rtp = s!.wagered > 0 ? (s!.won / s!.wagered) * 100 : 0;
      const netEl = el('span', {
        class: 'go-grow__num numeric',
        text: `${netG >= 0 ? '+' : '−'}${formatMoney(Math.abs(netG))}`,
      });
      netEl.style.color = netG > 0 ? css(PALETTE.win.core) : netG < 0 ? css(PALETTE.loss.core) : css(PALETTE.text.mute);
      return div(
        'go-grow',
        el('span', { class: 'go-hrow__game', text: t(g.nameKey) }),
        el('span', { class: 'go-grow__num numeric', text: num(s!.rounds) }),
        el('span', { class: 'go-grow__num numeric', text: formatMoney(s!.wagered) }),
        el('span', { class: 'go-grow__num numeric', text: formatMoney(s!.won) }),
        netEl,
        el('span', { class: 'go-grow__num numeric', text: formatMoney(s!.biggestWin) }),
        el('span', {
          class: 'go-grow__num numeric',
          text: `${rtp.toFixed(1)}% · ${g.rtp.toFixed(1)}%`,
        })
      );
    });
  const head = div(
    'go-grow go-grow--head',
    ...(['profile.col.game', 'profile.col.rounds', 'profile.col.wagered', 'profile.col.won', 'profile.col.net', 'profile.col.best', 'profile.col.rtp'] as const).map(
      (k) => el('span', { i18n: k })
    )
  );
  const perGame = div(
    'go-group',
    el('h3', { class: 'go-group__title', i18n: 'profile.perGame' }),
    statRows.length
      ? div('go-history go-pergame', head, ...statRows)
      : el('p', { class: 'go-pstat__label', i18n: 'profile.noHistory' }),
    statRows.length ? el('p', { class: 'go-pstat__label', i18n: 'profile.rtpNote' }) : null
  );

  // ── Storico
  const rows = w.history.slice(0, 6).map((h) => {
    const profit = h.payout - h.bet;
    const amount = el('span', {
      class: 'go-hrow__amount numeric',
      text: `${profit >= 0 ? '+' : '−'}${formatMoney(Math.abs(profit))}`,
    });
    amount.style.color = profit > 0 ? css(PALETTE.win.core) : profit < 0 ? css(PALETTE.loss.core) : css(PALETTE.text.mute);
    return div(
      'go-hrow',
      el('span', { class: 'go-hrow__game', text: gameName(h.game) }),
      el('span', { class: 'go-hrow__bet numeric', text: formatMoney(h.bet) }),
      amount,
      el('span', { class: 'go-hrow__balance numeric', text: formatMoney(h.balance) })
    );
  });

  const history = div(
    'go-group',
    el('h3', { class: 'go-group__title', i18n: 'profile.history' }),
    rows.length
      ? div('go-history', ...rows)
      : el('p', { class: 'go-pstat__label', i18n: 'profile.noHistory' })
  );

  // ── Bacheca dei riconoscimenti, per gruppo
  const got = new Set(p.achievements);
  const groups = ['play', 'wins', 'wealth', 'loyalty', 'games'] as const;
  const trophies = div(
    'go-group',
    el('h3', { class: 'go-group__title', i18n: 'achievement.title' }),
    ...groups.map((g) =>
      div(
        'go-trophies',
        el('span', { class: 'go-trophies__group', i18n: `achievement.group.${g}` }),
        div(
          'go-trophies__row',
          ...ACHIEVEMENTS.filter((a) => a.group === g).map((a) => {
            const on = got.has(a.id);
            const name = t(`ach.${a.id}` as TranslationKey);
            const desc = t(`ach.${a.id}.desc` as TranslationKey);
            return div(
              `go-trophy${on ? ' is-on' : ''}`,
              el('span', { class: 'go-trophy__icon', text: a.icon, attrs: { 'aria-hidden': true } }),
              el('span', { class: 'go-trophy__name', text: name }),
              el('span', { class: 'go-trophy__desc', text: on ? desc : `${t('achievement.locked')} · ${desc}` })
            );
          })
        )
      )
    )
  );

  // ── Scala dei ranghi
  const ladder = div(
    'go-group',
    el('h3', { class: 'go-group__title', i18n: 'vip.title' }),
    div(
      'go-ladder',
      ...VIP_TIERS.map((vt) => {
        const reached = p.xp >= vt.xp;
        const node = div(
          `go-ladder__item${reached ? ' is-reached' : ''}${vt.level === tier.level ? ' is-current' : ''}`,
          el('span', { class: 'go-ladder__name', text: t(vt.key as TranslationKey) }),
          el('span', { class: 'go-ladder__xp numeric', text: num(vt.xp) })
        );
        node.style.setProperty('--tier-color', css(vt.color));
        return node;
      })
    )
  );

  showModal({
    titleKey: 'profile.title',
    width: 880,
    body: div('go-profile', header, stats, meta, perGame, challengeSection(() => handlers.onTryChallenge?.()), ladder, trophies, history),
  });
}
