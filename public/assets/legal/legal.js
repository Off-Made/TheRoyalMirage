/* THE ROYAL MIRAGE - Privacy e termini: sezioni, indice e ritorno al gioco (D116). */
(() => {
  const secs = [...document.querySelectorAll('details')];
  const wide = matchMedia('(min-width: 861px)');
  // Dal computer tutto aperto; senza questo script le sezioni si aprono comunque.
  const lay = () => {
    if (wide.matches) secs.forEach((d) => set(d, true));
  };

  // Dal telefono la sezione scorre, senza scatti (Mirko, 2/1). Si puo' ritoccare a meta': riparte da li'.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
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
  wide.addEventListener('change', lay);
  lay();
  secs.forEach((d) => d.querySelector('summary').addEventListener('click', (e) => {
    if (wide.matches) return e.preventDefault();
    if (calm.matches || !d.animate) return;
    e.preventDefault();
    slide(d);
  }));
  const show = () => {
    const d = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (d && d.tagName === 'DETAILS') {
      set(d, true);
      d.scrollIntoView({ behavior: 'instant' });
    }
  };
  addEventListener('hashchange', show);
  show();
  // I caratteri, arrivando, allungano il testo: si torna al punto giusto.
  document.fonts.ready.then(show);
  addEventListener('beforeprint', () => secs.forEach((d) => set(d, true)));

  // Indice: accesa la sezione che si sta leggendo.
  const links = [...document.querySelectorAll('.index a')];
  let queued = false;
  const mark = () => {
    queued = false;
    const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    let on = 0;
    secs.forEach((d, i) => d.getBoundingClientRect().top < 140 && (on = i));
    if (end) on = secs.length - 1;
    links.forEach((a, i) => a.classList.toggle('on', i === on));
  };
  addEventListener('scroll', () => queued || ((queued = true), requestAnimationFrame(mark)), { passive: true });
  mark();

  // Aperta dal gioco in un'altra scheda: si chiude e si ritrova tutto com'era.
  document.querySelector('.back').addEventListener('click', () => {
    if (window.opener && !window.opener.closed) window.close();
    setTimeout(() => location.assign('/'), 250);
  });
})();
