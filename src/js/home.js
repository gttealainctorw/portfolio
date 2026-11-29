import { initCore, reducedMotion, webglAvailable, gsap, ScrollTrigger } from './core/core.js';
import { mountSim } from './sim/sim-view.js';

initCore();
const hasGL = webglAvailable();
if (!hasGL) document.documentElement.classList.add('no-webgl');

// ---------------------------------------------------------------- hero
const heroEl = document.querySelector('[data-hero]');
const heroCanvas = document.querySelector('[data-hero-canvas]');
if (heroEl && heroCanvas && hasGL) {
  // separate chunk: text paints first, the hands assemble right after
  import('./hero/hero.js').then(({ createHero }) => {
    // fingertips meet in the free band between the buttons and the quick index
    const layout = () => {
      const h = heroEl.getBoundingClientRect();
      const top = heroEl.querySelector('.hero__cta').getBoundingClientRect().bottom - h.top;
      const bottom = heroEl.querySelector('.hero__index').getBoundingClientRect().top - h.top;
      if (!(h.height > 0) || bottom <= top) return null;
      // slightly below the middle of the band: the human hand's knuckles rise above its fingertip
      return { focus: (top + (bottom - top) * 0.58) / h.height, room: (bottom - top) / h.height };
    };
    const hero = createHero(heroCanvas, { reducedMotion, layout });
    hero.start();
    document.fonts?.ready.then(() => hero.resize());
    document.documentElement.classList.add('has-hero');
    let inView = true;
    new IntersectionObserver(([e]) => {
      inView = e.isIntersecting;
      if (inView) hero.start(); else hero.stop();
    }).observe(heroEl);
    document.addEventListener('visibilitychange', () => { if (document.hidden) hero.stop(); else if (inView) hero.start(); });
    ScrollTrigger.create({ trigger: heroEl, start: 'top top', end: 'bottom top', onUpdate: (st) => hero.setScroll(st.progress) });
  }).catch((err) => { console.warn('hero disabled', err); document.documentElement.classList.add('no-webgl'); });
}
if (heroEl && !reducedMotion) {
  gsap.to('.hero__copy', { yPercent: -18, opacity: 0, ease: 'none', scrollTrigger: { trigger: heroEl, start: 'top top', end: '70% top', scrub: true } });
}

// ---------------------------------------------------------------- robot cards: inspect in 3D on demand
let active = null; // { name, viewer, stage }
async function inspect(name, stage, btn) {
  if (active?.name === name) return;
  if (active) { active.viewer.dispose(); active.stage.classList.remove('is-live'); active = null; }
  btn.disabled = true;
  const status = document.createElement('div');
  status.className = 'vstatus';
  status.innerHTML = '<div class="vstatus__ring"></div>';
  stage.append(status);
  try {
    const [{ createViewer }, { CONFIGS }] = await Promise.all([import('./viewer/viewer.js'), import('./viewer/configs.js')]);
    const viewer = await createViewer(stage, CONFIGS[name], { compact: true, reducedMotion });
    stage.classList.add('is-live', 'viewer--compact');
    active = { name, viewer, stage };
    viewer.setHotspots(false);
  } catch (err) {
    console.warn(err);
    btn.disabled = false;
  } finally {
    status.classList.add('is-done');
    setTimeout(() => status.remove(), 600);
  }
}
document.querySelectorAll('[data-inspect]').forEach((btn) => {
  if (!hasGL) { btn.hidden = true; return; }
  btn.addEventListener('click', () => inspect(btn.dataset.inspect, btn.closest('[data-stage]'), btn));
});
// warm the cache when the robots come into view (model files are ~100–130 kB)
const robots = document.getElementById('robots');
if (robots && hasGL) {
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 600));
    idle(() => { import('./viewer/viewer.js'); });
  }, { rootMargin: '200px' });
  io.observe(robots);
}

// ---------------------------------------------------------------- control lab
const simRoot = document.querySelector('[data-sim]');
if (simRoot) mountSim(simRoot, { reducedMotion });

// cards drift a little against the scroll (depth, not decoration)
if (!reducedMotion) {
  document.querySelectorAll('.robot-card__poster').forEach((img) => {
    gsap.fromTo(img, { yPercent: -4 }, { yPercent: 4, ease: 'none', scrollTrigger: { trigger: img.closest('.robot-card'), start: 'top bottom', end: 'bottom top', scrub: true } });
  });
}
