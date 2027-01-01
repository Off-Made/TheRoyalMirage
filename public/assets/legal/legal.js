/* THE ROYAL MIRAGE - Privacy e termini: sezioni, indice e ritorno al gioco (D116). */
(() => {
  const secs = [...document.querySelectorAll('details')];
  const wide = matchMedia('(min-width: 861px)');
  // Dal computer tutto aperto; senza questo script le sezioni si aprono comunque.
  const lay = () => {
    if (wide.matches) secs.forEach((d) => (d.open = true));
  };
  wide.addEventListener('change', lay);
  lay();
  secs.forEach((d) => d.querySelector('summary').addEventListener('click', (e) => wide.matches && e.preventDefault()));
  const show = () => {
    const d = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (d && d.tagName === 'DETAILS') {
      d.open = true;
      d.scrollIntoView({ behavior: 'instant' });
    }
  };
  addEventListener('hashchange', show);
  show();
  // I caratteri, arrivando, allungano il testo: si torna al punto giusto.
  document.fonts.ready.then(show);
  addEventListener('beforeprint', () => secs.forEach((d) => (d.open = true)));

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
