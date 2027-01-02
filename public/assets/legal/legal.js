/* THE ROYAL MIRAGE - Privacy e termini: sezioni, indice, passaggio tra le due pagine e ritorno al gioco (D116). */
(() => {
  let secs = [];
  let links = [];
  const wide = matchMedia('(min-width: 861px)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const moves = () => !calm.matches && !!document.body.animate;

  // Dal telefono la sezione scorre, senza scatti (Mirko, 2/1). Si puo' ritoccare a meta': riparte da li'.
  const going = new Map();
  const set = (d, open) => {
    going.get(d)?.cancel();
    going.delete(d);
    d.classList.remove('closing');
    d.open = open;
  };
  const slide = (d) => {
    const sec = d.querySelector('.sec');
    const open = !d.open || d.classList.contains('closing');
    const from = d.open ? sec.getBoundingClientRect().height : 0;
    const fade = d.open ? getComputedStyle(sec).opacity : 0;
    set(d, true);
    d.classList.toggle('closing', !open);
    // Si muove solo la parte che si vede: una sezione lunga non deve ne' correre ne' farsi aspettare.
    const seen = Math.max(60, innerHeight - sec.getBoundingClientRect().top + 40);
    const full = Math.min(sec.offsetHeight, seen);
    const at = (h, o) => ({ height: `${h}px`, paddingBottom: h ? '6px' : 0, opacity: o, overflow: 'hidden' });
    const a = sec.animate([at(Math.min(from, full), fade), at(open ? full : 0, open ? 1 : 0)], { duration: 240 + Math.min(180, full * 0.35), easing: 'cubic-bezier(.35,.05,.2,1)', fill: 'forwards' });
    going.set(d, a);
    a.onfinish = () => set(d, open);
  };
  // Dal computer tutto aperto; senza questo script le sezioni si aprono comunque.
  const lay = () => {
    if (wide.matches) secs.forEach((d) => set(d, true));
  };
  const show = () => {
    const d = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (d && d.tagName === 'DETAILS') {
      set(d, true);
      d.scrollIntoView({ behavior: 'instant' });
    }
  };

  // Indice: accesa la sezione che si sta leggendo. Le ultime sono corte e non arrivano mai in alto: avvicinandosi
  // alla fine la riga di lettura scende verso il fondo, cosi' si accendono tutte, una per volta (Mirko, 2/1).
  let queued = false;
  let picked = -1; // scelta dall'indice: resta accesa finche' non si scorre a mano
  const mark = () => {
    queued = false;
    const room = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const span = Math.min(room, innerHeight - 140);
    const line = 140 + (innerHeight - 140) * Math.max(0, 1 - (room - scrollY) / span);
    let on = 0;
    secs.forEach((d, i) => d.getBoundingClientRect().top < line && (on = i));
    if (picked >= 0) on = picked;
    links.forEach((a, i) => a.classList.toggle('on', i === on));
  };

  /** Il testo della pagina c'e': si preparano sezioni e indice. */
  const setup = () => {
    going.clear();
    secs = [...document.querySelectorAll('details')];
    links = [...document.querySelectorAll('.index a')];
    secs.forEach((d) =>
      d.querySelector('summary').addEventListener('click', (e) => {
        if (wide.matches) return e.preventDefault();
        if (!moves()) return;
        e.preventDefault();
        slide(d);
      })
    );
    picked = -1;
    links.forEach((a, i) =>
      a.addEventListener('click', () => {
        picked = i;
        mark();
      })
    );
    lay();
    mark();
  };

  // Privacy <-> termini senza ricaricare: lo sfondo viola scorre fino alla scelta e cambia solo il testo (Mirko, 2/1).
  // Se qualcosa non va si apre la pagina normalmente.
  const wrap = document.querySelector('.wrap');
  const pill = document.querySelector('.pill');
  const tabs = [...document.querySelectorAll('.tabs a')];
  const pages = new Map();
  const load = (path) => {
    if (!pages.has(path)) {
      const p = fetch(path).then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))));
      p.catch(() => pages.delete(path));
      pages.set(path, p);
    }
    return pages.get(path);
  };
  const clean = (path) => path.replace(/\/+$/, '');
  let here = clean(location.pathname);
  let turn = 0;
  const choose = (path) => {
    const from = pill.getBoundingClientRect();
    tabs.forEach((a) => {
      const on = clean(a.pathname) === path;
      a.classList.toggle('on', on);
      on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    });
    pill.classList.toggle('two', tabs[1].classList.contains('on'));
    pill.getAnimations?.().forEach((a) => a.cancel());
    const to = pill.getBoundingClientRect();
    if (moves()) pill.animate([{ transform: `translateX(${from.left - to.left}px)`, width: `${from.width}px` }, { transform: 'none', width: `${to.width}px` }], { duration: 360, easing: 'cubic-bezier(.35,.05,.2,1)' });
  };
  const body = () => [...wrap.children].filter((x) => !x.classList.contains('top'));
  const go = async (path, push) => {
    const n = ++turn;
    choose(path);
    if (path === here) return body().forEach((x) => x.getAnimations?.().forEach((a) => a.cancel()));
    try {
      const out = moves() ? body().map((x) => x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => 0)) : [];
      const [html] = await Promise.all([load(path), ...out]);
      if (n !== turn) return;
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const fresh = [...doc.querySelector('.wrap').children].filter((x) => !x.classList.contains('top'));
      body().forEach((x) => x.remove());
      wrap.append(...fresh);
      wrap.querySelector('.lang').replaceWith(doc.querySelector('.lang'));
      document.title = doc.title;
      here = path;
      if (push) history.pushState(null, '', path);
      setup();
      if (moves()) fresh.forEach((x) => x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' }));
    } catch {
      if (n === turn) location.assign(path);
    }
  };
  tabs.forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // aprire in un'altra scheda resta possibile
      e.preventDefault();
      void go(clean(a.pathname), true);
    })
  );
  // Indietro e avanti del browser. Anche l'indice cambia l'indirizzo, ma la pagina e' la stessa.
  addEventListener('popstate', () => clean(location.pathname) !== here && void go(clean(location.pathname), false));

  wide.addEventListener('change', lay);
  addEventListener('hashchange', show);
  addEventListener('beforeprint', () => secs.forEach((d) => set(d, true)));
  for (const ev of ['wheel', 'touchmove', 'keydown', 'pointerdown']) addEventListener(ev, () => (picked = -1), { passive: true });
  addEventListener('scroll', () => queued || ((queued = true), requestAnimationFrame(mark)), { passive: true });
  setup();
  show();
  // I caratteri, arrivando, allungano il testo: si torna al punto giusto.
  document.fonts.ready.then(show);
  // L'altra pagina si prepara subito: al tocco il testo e' gia' pronto.
  addEventListener('load', () => tabs.forEach((a) => clean(a.pathname) !== here && load(clean(a.pathname)).catch(() => 0)));

  // Aperta dal gioco in un'altra scheda: si chiude e si ritrova tutto com'era.
  document.querySelector('.back').addEventListener('click', () => {
    if (window.opener && !window.opener.closed) window.close();
    setTimeout(() => location.assign('/'), 250);
  });
})();
