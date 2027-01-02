/**
 * THE ROYAL MIRAGE — "Non voglio piu' questi auguri" (4.7, D120; bozza 118 A).
 *
 * Una pagina a se', senza il gioco: /auguri e /auguri/en. Si apre dal link
 * dell'email, senza accesso: il codice segreto dopo il # dice al database di
 * chi si parla. Aprirla non cambia niente (i programmi di posta aprono i link
 * da soli): il consenso si toglie solo premendo "Conferma".
 */
type Answer = { status: 'ok'; on: boolean } | { status: 'unknown' } | { status: 'offline' };

const TEXT = {
  it: {
    ask: ['Niente più auguri?', 'Non ti manderemo più l’email il giorno del tuo compleanno.', 'Il regalo nel gioco lo trovi lo stesso.'],
    off: ['Fatto!', 'Non riceverai più gli auguri via email.', 'Puoi cambiare idea quando vuoi, anche dal tuo account.'],
    on: ['Bentornato tra noi!', 'Riceverai di nuovo gli auguri il giorno del tuo compleanno.', 'Puoi cambiare idea quando vuoi, anche dal tuo account.'],
    bad: ['Link non valido', 'Questo link non funziona più.', 'Puoi cambiare la scelta dal tuo account: Account, «Auguri di compleanno via email».'],
    net: ['Non riusciamo a collegarci', 'Controlla la connessione e riprova.', ''],
    wait: 'Un momento…',
    confirm: 'Conferma',
    play: 'Vai al gioco',
    undo: 'Ci ho ripensato',
    retry: 'Riprova',
  },
  en: {
    ask: ['No more birthday wishes?', 'We will no longer email you on your birthday.', 'You will still find the gift in the game.'],
    off: ['Done!', 'You will no longer receive birthday wishes by email.', 'You can change your mind at any time, also from your account.'],
    on: ['Welcome back!', 'You will receive birthday wishes again.', 'You can change your mind at any time, also from your account.'],
    bad: ['Link not valid', 'This link no longer works.', 'You can change this from your account: Account, “Birthday wishes by email”.'],
    net: ['We cannot connect', 'Check your connection and try again.', ''],
    wait: 'One moment…',
    confirm: 'Confirm',
    play: 'Go to the game',
    undo: 'I changed my mind',
    retry: 'Try again',
  },
} as const;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const CHECK = '<svg viewBox="0 0 64 64"><path d="M15 33.5 27 45.5 49 20.5"/></svg>';

const lang = document.documentElement.lang === 'en' ? 'en' : 'it';
const t = TEXT[lang];
const box = document.querySelector<HTMLElement>('.box')!;
const token = location.hash.slice(1);

async function choice(on: boolean | null): Promise<Answer> {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, '');
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (!UUID.test(token)) return { status: 'unknown' };
  if (!url || !key) return { status: 'offline' };
  try {
    const r = await fetch(`${url}/rest/v1/rpc/birthday_email_choice`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: token, p_on: on }),
    });
    if (!r.ok) return { status: 'offline' };
    return (await r.json()) as Answer;
  } catch {
    return { status: 'offline' };
  }
}

type Button = { text: string; main: boolean; run: () => void };

function show(text: readonly string[], look: 'party' | 'done' | 'plain', buttons: Button[]): void {
  const mark = document.createElement('div');
  mark.className = `mark ${look}`;
  mark.setAttribute('aria-hidden', 'true');
  if (look === 'done') mark.innerHTML = CHECK;
  else mark.innerHTML = `<img src="/assets/icons/${look === 'party' ? 'party-popper' : 'bell'}.webp" alt="" width="76" height="76">`;
  const title = document.createElement('h1');
  title.textContent = text[0]!;
  title.tabIndex = -1;
  const lines = text.slice(1).filter(Boolean).map((x, i) => Object.assign(document.createElement('p'), { textContent: x, className: i ? 'note' : '' }));
  const row = document.createElement('div');
  row.className = 'buttons';
  for (const b of buttons) {
    const e = Object.assign(document.createElement('button'), { type: 'button', textContent: b.text, className: b.main ? 'main' : 'second' });
    e.addEventListener('click', b.run);
    row.append(e);
  }
  box.replaceChildren(mark, title, ...lines, row);
  box.removeAttribute('aria-busy');
  title.focus({ preventScroll: true });
}

const play: Button = { text: t.play, main: true, run: () => location.assign('/') };

/** Chiede al database; mentre aspetta i pulsanti restano fermi, cosi' non si preme due volte. */
async function go(on: boolean | null): Promise<void> {
  box.setAttribute('aria-busy', 'true');
  box.querySelectorAll('button').forEach((b) => (b.disabled = true));
  const a = await choice(on);
  if (a.status === 'unknown') return show(t.bad, 'plain', [play]);
  if (a.status !== 'ok') return show(t.net, 'plain', [{ text: t.retry, main: true, run: () => void go(on) }]);
  // Solo aperta, con gli auguri ancora accesi: si chiede conferma.
  if (on === null && a.on) return show(t.ask, 'party', [{ text: t.confirm, main: true, run: () => void go(false) }]);
  if (a.on) return show(t.on, 'party', [play]);
  show(t.off, 'done', [play, { text: t.undo, main: false, run: () => void go(true) }]);
}

// Un altro link aperto nella stessa scheda cambia solo cio' che sta dopo il #.
addEventListener('hashchange', () => location.reload());
box.textContent = t.wait;
void go(null);
