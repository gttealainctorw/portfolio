import { initCore, reducedMotion, webglAvailable } from './core/core.js';
import { mountSim } from './sim/sim-view.js';
import { BalanceSim } from './sim/balance-sim.js';

initCore();
const robot = document.body.dataset.robot;
const hasGL = webglAvailable();

// ---------------------------------------------------------------- section index
const toc = document.querySelector('[data-toc]');
if (toc) {
  const links = new Map([...toc.querySelectorAll('a')].map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) links.forEach((a, id) => a.setAttribute('aria-current', String(id === e.target.id)));
  }, { rootMargin: '-40% 0px -55% 0px' });
  links.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
}

// ---------------------------------------------------------------- bars / small reveals
document.querySelectorAll('[data-bars]').forEach((el) => {
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add('is-in'); io.disconnect(); } }, { threshold: 0.3 });
  io.observe(el);
});

// smoothstep plot (PerPetro control chapter)
const sPath = document.querySelector('[data-smooth]');
if (sPath) {
  const pts = [], vel = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60, x = 30 + t * 270;
    pts.push(`${i ? 'L' : 'M'}${x.toFixed(1)} ${(180 - (3 * t * t - 2 * t * t * t) * 160).toFixed(1)}`);
    vel.push(`${i ? 'L' : 'M'}${x.toFixed(1)} ${(180 - ((6 * t - 6 * t * t) / 1.5) * 160).toFixed(1)}`);
  }
  sPath.setAttribute('d', pts.join(''));
  document.querySelector('[data-smooth-v]')?.setAttribute('d', vel.join(''));
}

// ---------------------------------------------------------------- simulations (balance page)
document.querySelectorAll('[data-sim]').forEach((el) => mountSim(el, { reducedMotion, window: el.dataset.sim === 'hero' ? 8 : 10 }));

// ---------------------------------------------------------------- 3D viewer (lazy)
const stage = document.querySelector('[data-viewer]');
let viewer = null, loading = null;

function pressed(groupSel, btn) {
  stage.querySelectorAll(groupSel).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
}

async function loadViewer() {
  if (viewer || loading || !stage) return loading;
  const status = document.createElement('div');
  status.className = 'vstatus';
  status.innerHTML = '<div class="vstatus__ring"></div>';
  stage.append(status);
  loading = (async () => {
    const [{ createViewer }, { CONFIGS }] = await Promise.all([import('./viewer/viewer.js'), import('./viewer/configs.js')]);
    viewer = await createViewer(stage, CONFIGS[stage.dataset.viewer], {
      reducedMotion,
      infoEl: stage.querySelector('[data-viewer-info]'),
      onPoseEnd: () => document.querySelectorAll('[data-pose]').forEach((b) => b.setAttribute('aria-pressed', 'false')),
    });
    status.classList.add('is-done');
    setTimeout(() => status.remove(), 600);
    wireToolbar();
    if (import.meta.env.DEV) window.__viewer = viewer;
    return viewer;
  })().catch((err) => {
    console.warn('3D viewer unavailable', err);
    status.remove();
    stage.classList.add('viewer--failed');
    loading = null;
  });
  return loading;
}

function wireToolbar() {
  stage.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { viewer.goView(b.dataset.view); pressed('[data-view]', b); }));
  stage.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { viewer.setMode(b.dataset.mode); pressed('[data-mode]', b); }));
  stage.querySelector('[data-explode]')?.addEventListener('input', (e) => viewer.setExplode(Number(e.target.value)));
  stage.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on));
    if (b.dataset.toggle === 'hotspots') viewer.setHotspots(on);
    if (b.dataset.toggle === 'standins') viewer.setPartsVisible((m) => m.userData.source === 'standin', on);
  }));
  const push = stage.querySelector('[data-push-sim]');
  if (push) push.addEventListener('click', () => runTwinPush());
}

// "Push" on the balance twin: run the controller model and tilt the 3D robot with it
let twinSim = null, twinRaf = 0;
function runTwinPush() {
  const out = stage.querySelector('[data-tilt-out]');
  if (!twinSim) twinSim = new BalanceSim({ angle0: 0 });
  twinSim.push(1.8, 0.1);       // 3x the 0.6 N MATLAB push so the motion is visible (peaks near 7 deg)
  stage.classList.add('is-sim');
  viewer.setAutoRotate(false);
  if (!reducedMotion) viewer.goView('side');
  cancelAnimationFrame(twinRaf);
  let last = performance.now(), acc = 0, quiet = 0;
  const step = (now) => {
    acc += Math.min(0.05, (now - last) / 1000); last = now;
    let s = null;
    while (acc >= 0.005) { s = twinSim.tick(); acc -= 0.005; }
    if (s) {
      viewer.setTilt((s.theta * Math.PI) / 180, s.x);
      if (out) out.textContent = `${s.theta >= 0 ? '+' : ''}${s.theta.toFixed(2)}°`;
      quiet = Math.abs(s.theta) < 0.6 && Math.abs(s.v) < 0.02 ? quiet + 1 : 0;
      if (s.fallen && twinSim.t - twinSim.fellAt > 1.5) twinSim.reset(0);
    }
    if (quiet < 90) twinRaf = requestAnimationFrame(step);
  };
  twinRaf = requestAnimationFrame(step);
}

if (stage) {
  if (!hasGL) {
    stage.classList.add('viewer--failed');
    stage.querySelector('[data-viewer-load]')?.remove();
  } else {
    stage.querySelector('[data-viewer-load]')?.addEventListener('click', loadViewer);
    // load once the visitor approaches the model chapter
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); loadViewer(); } }, { rootMargin: '300px 0px' });
    io.observe(stage);
  }
}

// voice-command buttons play the firmware routines on the model
document.querySelectorAll('[data-pose]').forEach((b) => b.addEventListener('click', async () => {
  if (!hasGL) return;
  document.querySelectorAll('[data-pose]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  const v = viewer || (await loadViewer());
  if (!v) return;
  v.playPose(b.dataset.pose);
}));

export { robot };
