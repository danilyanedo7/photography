(() => {
  const root = document.documentElement;
  const smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  const pad = (n) => String(n).padStart(2, '0');

  /* ---------- home: hovering a photo or a name brings its series forward ---------- */
  const wall = document.querySelector('[data-wall]');
  if (wall && matchMedia('(hover: hover)').matches) {
    const nav = document.querySelector('.series-index');
    const tiles = [...wall.querySelectorAll('[data-s]')];
    const names = [...nav.querySelectorAll('[data-s]')];
    const now = document.querySelector('[data-now]');
    let on = null;

    const focus = (s) => {
      if (s === on) return;
      on = s;
      wall.classList.toggle('is-focus', s !== null);
      nav.classList.toggle('is-focus', s !== null);
      tiles.forEach((t) => t.classList.toggle('is-dim', t.dataset.s !== s));
      names.forEach((a) => a.classList.toggle('is-on', a.dataset.s === s));
      const a = names.find((n) => n.dataset.s === s);
      if (now) {
        if (a) {
          const b = document.createElement('b');
          b.textContent = a.dataset.title;
          now.replaceChildren(a.dataset.num, b, `${a.dataset.count} photographs`);
        }
        now.classList.toggle('is-on', !!a);
      }
    };

    document.addEventListener('pointerover', (e) => {
      const hit = e.target.closest('.tile[data-s], .series-index [data-s]');
      if (hit) focus(hit.dataset.s);
      else if (!e.target.closest('[data-wall], .series-index')) focus(null); // gaps keep the current series
    });
    root.addEventListener('mouseleave', () => focus(null));
  }

  /* ---------- series: scroll, keys, frame index, overview ---------- */
  const reel = document.querySelector('[data-reel]');
  if (!reel) return;

  const frames = [...reel.querySelectorAll('[data-frame]')];
  const end = reel.querySelector('[data-frame-end]');
  const stops = [...frames, end];
  const counter = document.querySelector('[data-current]');
  const index = [...document.querySelectorAll('[data-goto]')];
  const toggle = document.querySelector('[data-grid-toggle]');
  let current = 0;
  let grid = false;

  const mark = (i) => {
    if (i === current) return;
    current = i;
    counter.textContent = pad(i + 1);
    index.forEach((a, j) => (j === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
    history.replaceState(null, '', i ? `#${i + 1}` : location.pathname + location.search);
  };

  // whichever photograph fills most of the screen is the current one
  const seen = new IntersectionObserver((entries) => {
    if (grid) return;
    for (const e of entries) {
      if (e.isIntersecting) mark(frames.indexOf(e.target));
    }
  }, { threshold: 0.55 });
  frames.forEach((f) => seen.observe(f));
  new IntersectionObserver(([e]) => {
    if (!grid && e.isIntersecting) mark(frames.length - 1);
  }, { threshold: 0.55 }).observe(end);

  const go = (i, behavior = smooth) => {
    const target = stops[Math.max(0, Math.min(stops.length - 1, i))];
    target.scrollIntoView({ behavior, block: 'start' });
  };

  const where = () => {
    // position from scroll offset, so fast key presses don't skip or stall
    const y = scrollY + innerHeight / 2;
    let i = 0;
    stops.forEach((s, j) => { if (s.offsetTop <= y) i = j; });
    return i;
  };

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea')) return;
    if (grid) {
      if (e.key === 'Escape') setGrid(false);
      return;
    }
    if (['ArrowDown', 'ArrowRight', 'PageDown', 'j'].includes(e.key)) { e.preventDefault(); go(where() + 1); }
    else if (['ArrowUp', 'ArrowLeft', 'PageUp', 'k'].includes(e.key)) { e.preventDefault(); go(where() - 1); }
  });

  index.forEach((a, i) => a.addEventListener('click', (e) => {
    e.preventDefault();
    if (grid) setGrid(false, i);
    else go(i, Math.abs(i - current) > 3 ? 'auto' : smooth);
  }));

  // overview: contact sheet of the whole series
  const imgs = frames.map((f) => f.querySelector('img'));
  const setGrid = (on, focus = current) => {
    grid = on;
    root.classList.toggle('is-grid', on);
    toggle.setAttribute('aria-pressed', String(on));
    toggle.textContent = on ? 'Close' : 'Overview';
    imgs.forEach((img) => {
      if (on) { img.dataset.sizes = img.sizes; img.sizes = '180px'; img.loading = 'lazy'; }
      else if (img.dataset.sizes) img.sizes = img.dataset.sizes;
    });
    if (on) scrollTo(0, 0);
    else { frames[focus].scrollIntoView({ block: 'start' }); current = -1; mark(focus); }
  };

  toggle.addEventListener('click', () => setGrid(!grid));
  reel.addEventListener('click', (e) => {
    if (!grid) return;
    const f = e.target.closest('[data-frame]');
    if (f) setGrid(false, frames.indexOf(f));
  });
})();
