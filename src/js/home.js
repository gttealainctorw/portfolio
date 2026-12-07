import { initCore, reducedMotion, webglAvailable, gsap, ScrollTrigger } from './core/core.js';
import { mountSim } from './sim/sim-view.js';

// the journey is a story: always start it from the beginning (unless a #section was asked for)
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
if (!location.hash) scrollTo(0, 0);

initCore();
const root = document.documentElement;
const hasGL = webglAvailable();
if (!hasGL) root.classList.add('no-webgl');

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bell = (x, a, b, c, d) => ss(a, b, x) * (1 - ss(c, d, x));

// ---------------------------------------------------------------- preloader
const pre = document.querySelector('[data-preloader]');
const countEl = pre?.querySelector('[data-preload-count]');
const barEl = pre?.querySelector('[data-preload-bar]');
// time-based so a throttled background tab still finishes promptly
let shown = 0, target = 0, lastT = performance.now();
const paint = () => {
  if (countEl) countEl.textContent = String(Math.round(shown * 100)).padStart(3, '0');
  if (barEl) barEl.style.transform = `scaleX(${shown})`;
};
const step = () => {
  const now = performance.now();
  const dt = Math.min(1, (now - lastT) / 1000);
  lastT = now;
  shown += (target - shown) * (1 - Math.exp(-dt * 7));
  if (target >= 1 && 1 - shown < 0.005) shown = 1;
  paint();
};
(function count() { step(); if (shown < 1) requestAnimationFrame(count); })();
const until100 = () => new Promise((res) => { (function w() { step(); shown >= 1 ? res() : setTimeout(w, 30); })(); });

// hero title lines rise from masks after the preloader
const heroLines = [...document.querySelectorAll('.hero__title .ln')].map((ln) => {
  const inner = document.createElement('span');
  inner.innerHTML = ln.innerHTML;
  ln.textContent = '';
  ln.classList.add('split-line');
  ln.append(inner);
  return inner;
});
if (!reducedMotion) {
  gsap.set(heroLines, { yPercent: 110 });
  gsap.set('[data-intro]', { opacity: 0, y: 24 });
}
function playIntro() {
  if (reducedMotion) return;
  gsap.to(heroLines, { yPercent: 0, duration: 1.6, ease: 'expo.out', stagger: 0.12, delay: 0.35 });
  gsap.to('[data-intro]', { opacity: 1, y: 0, duration: 1.4, ease: 'expo.out', stagger: 0.12, delay: 0.7 });
}

// ---------------------------------------------------------------- the 3D world
const canvas = document.querySelector('[data-world]');
let world = null;
async function boot() {
  const t0 = performance.now();
  if (hasGL && canvas) {
    try {
      const { World } = await import('./world/world.js');
      world = new World(canvas, { reducedMotion });
      await world.init((p) => { target = Math.max(target, p * 0.98); });
    } catch (err) {
      console.warn('3D world disabled', err);
      root.classList.add('no-webgl');
      world = null;
    }
  }
  await document.fonts?.ready;
  target = 1;
  await until100();
  const wait = Math.max(0, 1100 - (performance.now() - t0));
  await new Promise((r) => setTimeout(r, wait));
  pre?.classList.add('is-done');
  root.classList.remove('is-loading');
  setTimeout(() => pre?.setAttribute('hidden', ''), 1300);
  if (world) {
    // fingertips meet in the free band between the headline and the text under it
    const heroBeat = document.querySelector('.beat--hero');
    const heroFocus = () => {
      const title = document.querySelector('.hero__title'), foot = document.querySelector('.hero__foot');
      if (!title || !foot || !heroBeat || scrollY > 4) return;
      heroBeat.style.height = '';
      // short screens: grow the hero just enough to leave a band for the hands
      const need = innerHeight * 0.26 - (foot.getBoundingClientRect().top - title.getBoundingClientRect().bottom);
      if (need > 0) heroBeat.style.height = `${heroBeat.offsetHeight + need}px`;
      const top = title.getBoundingClientRect().bottom, bottom = Math.min(innerHeight, foot.getBoundingClientRect().top);
      if (bottom > top) world.heroFocus = (top + (bottom - top) * 0.55) / innerHeight;
      ScrollTrigger.refresh();
    };
    heroFocus();
    addEventListener('resize', heroFocus);
    world.startIntro(); world.start(); bindBeats();
  }
  playIntro();
  ScrollTrigger.refresh();
}
boot();

// ---------------------------------------------------------------- scroll beats -> world
function bindBeats() {
  const panels = Object.fromEntries(['r1', 'r2', 'r3'].map((k) => [k, document.querySelector(`[data-rpanel="${k}"]`)]));
  const calls = {
    r1: { robot: 'balance', el: document.querySelector('[data-callouts="r1"]') },
    r2: { robot: 'perpetro', el: document.querySelector('[data-callouts="r2"]') },
    r3: { robot: 'network', el: document.querySelector('[data-callouts="r3"]') },
  };
  // the result callout follows whichever camera frame the network is computing
  const netPred = document.querySelector('[data-net-pred]');
  const netMargins = [...document.querySelectorAll('[data-net-margin]')];
  const netWinner = document.querySelector('[data-callouts="r3"] [data-anchor="winner"]');
  const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  let netFrame = -1;
  // on portrait screens the panel sits on top: aim the network at the band between it and the bottom edge
  const netFocus = () => {
    const panel = panels.r3, sticky = panel?.parentElement;
    if (!panel || !sticky) return;
    const bottom = panel.getBoundingClientRect().bottom - sticky.getBoundingClientRect().top;
    world.netFocus = (bottom + sticky.offsetHeight) / 2 / sticky.offsetHeight;
  };
  netFocus();
  addEventListener('resize', netFocus);
  if (panels.r3) new ResizeObserver(netFocus).observe(panels.r3);   // fonts, language switch
  for (const c of Object.values(calls)) c.items = [...(c.el?.querySelectorAll('[data-anchor]') || [])];
  const hud = document.querySelector('.journey-hud');
  const hudIndex = hud?.querySelector('[data-hud-index]');
  const hudLabel = hud?.querySelector('[data-hud-label]');
  const hudBar = hud?.querySelector('[data-hud-bar]');

  document.querySelectorAll('[data-beat]').forEach((sec) => {
    const name = sec.dataset.beat;
    ScrollTrigger.create({
      trigger: sec, start: 'top top', end: name === 'hero' ? 'bottom top' : 'bottom bottom', scrub: false,
      onUpdate: (st) => { world.progress[name] = st.progress; },
      onRefresh: (st) => { world.progress[name] = st.progress; },
    });
  });
  const journey = document.querySelector('[data-journey]');
  ScrollTrigger.create({
    trigger: journey, start: 'top top', end: 'bottom top',
    onUpdate: (st) => { if (hudBar) hud.style.setProperty('--p', st.progress); },
    onLeave: () => { world.stop(); canvas.classList.add('is-off'); },
    onEnterBack: () => { canvas.classList.remove('is-off'); world.start(); },
  });

  const labels = {
    en: ['Hands', 'Self-Balancing Robot', 'PerPetro XIAO', 'Ternary Digit Recognizer', 'The rest of the lab'],
    es: ['Manos', 'Robot autobalanceado', 'PerPetro XIAO', 'Reconocedor ternario', 'El resto del laboratorio'],
  };
  world.onFrame = (w) => {
    const P = w.progress;
    if (panels.r1) panels.r1.style.setProperty('--show', bell(P.r1, 0.12, 0.26, 0.8, 0.9).toFixed(3));
    if (panels.r2) panels.r2.style.setProperty('--show', bell(P.r2, 0.3, 0.44, 0.86, 0.94).toFixed(3));
    if (panels.r3) panels.r3.style.setProperty('--show', bell(P.r3, 0.2, 0.3, 0.88, 0.95).toFixed(3));
    const windows = { r1: bell(P.r1, 0.42, 0.52, 0.7, 0.8), r2: bell(P.r2, 0.46, 0.54, 0.8, 0.86), r3: bell(P.r3, 0.27, 0.34, 0.86, 0.92) };
    const net = w.netState;
    if (net && netWinner) {
      if (net.frame !== netFrame) {
        netFrame = net.frame;
        const f = w.network.frames[net.frame];
        if (netPred) netPred.textContent = String(f.pred);
        netMargins.forEach((el) => { el.textContent = fmt(f.margin); });
      }
      netWinner.style.opacity = (windows.r3 * ss(0.8, 0.95, net.p)).toFixed(3);
    }
    for (const [k, c] of Object.entries(calls)) {
      if (!c.el) continue;
      const show = windows[k];
      c.el.style.setProperty('--show', show.toFixed(3));
      if (show < 0.01) continue;
      for (const item of c.items) {
        const p = w.project(c.robot, item.dataset.anchor);
        if (p) item.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
      }
    }
    if (hud) {
      const i = P.exit > 0.3 ? 4 : P.r3 > 0.15 ? 3 : P.r2 > 0.2 ? 2 : P.morph > 0.7 ? 1 : 0;
      hud.classList.toggle('is-on', P.hero > 0.6 && P.exit < 0.9);
      const lang = root.dataset.lang === 'es' ? 'es' : 'en';
      if (hudIndex) hudIndex.textContent = String(i).padStart(2, '0');
      if (hudLabel && hudLabel.textContent !== labels[lang][i]) hudLabel.textContent = labels[lang][i];
    }
  };
}

// ---------------------------------------------------------------- control lab
const simRoot = document.querySelector('[data-sim]');
if (simRoot) mountSim(simRoot, { reducedMotion });

// ---------------------------------------------------------------- work index: image follows the cursor
const preview = document.querySelector('[data-preview-float]');
if (preview && matchMedia('(pointer: fine)').matches) {
  const img = preview.querySelector('img');
  let x = 0, y = 0, px = 0, py = 0, on = false;
  document.querySelectorAll('[data-preview]').forEach((row) => {
    row.addEventListener('pointerenter', () => { img.src = row.dataset.preview; on = true; preview.classList.add('is-on'); });
    row.addEventListener('pointerleave', () => { on = false; preview.classList.remove('is-on'); });
  });
  addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; }, { passive: true });
  (function follow() {
    px += (x - px) * 0.14; py += (y - py) * 0.14;
    if (on || preview.classList.contains('is-on')) preview.style.transform = `translate3d(${px + 24}px, ${py - 120}px, 0) rotate(${(x - px) * 0.04}deg)`;
    requestAnimationFrame(follow);
  })();
}
