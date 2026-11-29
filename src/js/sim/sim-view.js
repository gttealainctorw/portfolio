// Live views of the BalanceSim: an oscilloscope-style plot and a side-view robot.
import { BalanceSim } from './balance-sim.js';

const css = (name, el = document.documentElement) => getComputedStyle(el).getPropertyValue(name).trim();

function fitCanvas(cv) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const r = cv.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { w, h, dpr };
}

/**
 * Mounts a simulation onto a container that holds [data-sim-canvas], optional
 * [data-sim-robot], [data-out=*] read-outs, [data-sim-push], [data-sim-reset]
 * and gain inputs [data-gain=kp|kd|ks].
 */
export function mountSim(root, { window: windowS = 10, onSample, reducedMotion = false } = {}) {
  const scope = root.querySelector('[data-sim-canvas]');
  const robotCv = root.querySelector('[data-sim-robot]');
  const outs = Object.fromEntries([...root.querySelectorAll('[data-out]')].map((el) => [el.dataset.out, el]));
  const sim = new BalanceSim({ angle0: 4 });
  const N = Math.round(windowS * 200);
  const buf = { theta: new Float32Array(N), est: new Float32Array(N), pwm: new Float32Array(N), tgt: new Float32Array(N), head: 0, count: 0 };
  let running = false, visible = false, raf = 0, last = 0, acc = 0, statusEl = root.querySelector('[data-sim-status]');

  function record(s) {
    const i = buf.head;
    buf.theta[i] = s.theta; buf.est[i] = s.est; buf.pwm[i] = s.pwm / 255; buf.tgt[i] = s.tgt;
    buf.head = (i + 1) % N; buf.count = Math.min(N, buf.count + 1);
  }

  function drawScope() {
    if (!scope) return;
    const { w, h, dpr } = fitCanvas(scope);
    const g = scope.getContext('2d');
    g.clearRect(0, 0, w, h);
    const mid = h * 0.55, degPx = (h * 0.42) / 8; // ±8° full scale
    g.lineWidth = 1 * dpr;
    g.strokeStyle = css('--line-2');
    g.beginPath(); g.moveTo(0, mid); g.lineTo(w, mid); g.stroke();
    g.font = `${10 * dpr}px ${css('--f-mono')}`;
    g.fillStyle = css('--fg-3');
    for (const d of [-6, -3, 3, 6]) { const y = mid - d * degPx; g.fillText(`${d > 0 ? '+' : ''}${d}°`, w - 34 * dpr, y - 3 * dpr); }
    const series = [['pwm', css('--signal'), (v) => mid - v * h * 0.4, 1.2], ['est', css('--amber'), (v) => mid - v * degPx, 1.2], ['theta', css('--fg'), (v) => mid - v * degPx, 1.8]];
    for (const [key, color, map, lw] of series) {
      g.strokeStyle = color; g.lineWidth = lw * dpr; g.beginPath();
      for (let k = 0; k < buf.count; k++) {
        const idx = (buf.head - buf.count + k + N) % N;
        const x = (k / (N - 1)) * w;
        const y = map(buf[key][idx]);
        k ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
  }

  function drawRobot(s) {
    if (!robotCv) return;
    const { w, h, dpr } = fitCanvas(robotCv);
    const g = robotCv.getContext('2d');
    g.clearRect(0, 0, w, h);
    const ground = h * 0.82, scale = (h * 0.62) / 0.16; // px per metre (robot ~0.16 m tall)
    const wheelR = 0.0325 * scale;
    // ground ticks scroll with position so translation is visible
    g.strokeStyle = css('--line-2'); g.lineWidth = dpr;
    g.beginPath(); g.moveTo(0, ground); g.lineTo(w, ground); g.stroke();
    const off = ((s.x * scale) % (20 * dpr) + 20 * dpr) % (20 * dpr);
    for (let x = -off; x < w; x += 20 * dpr) { g.beginPath(); g.moveTo(x, ground); g.lineTo(x - 6 * dpr, ground + 6 * dpr); g.stroke(); }
    const cx = w / 2, cy = ground - wheelR;
    const th = (s.theta * Math.PI) / 180;
    g.save(); g.translate(cx, cy); g.rotate(th);
    const id = css('--amber');
    // decks: base, mid, upper (spacing from build_twin.py: 0, 48, 101 mm above the base)
    const deckW = 0.10 * scale, t = Math.max(2 * dpr, 0.004 * scale);
    g.fillStyle = css('--fg-3');
    for (const z of [0.0015, 0.048 + 0.0015, 0.101 + 0.0015]) g.fillRect(-deckW / 2, -z * scale - t, deckW, t);
    g.fillStyle = css('--line-2');
    for (const sx of [-1, 1]) g.fillRect(sx * deckW * 0.42 - dpr, -0.104 * scale, 2 * dpr, 0.104 * scale);
    g.fillStyle = id;
    g.fillRect(-0.011 * scale, -0.05 * scale, 0.022 * scale, 0.045 * scale); // gearbox
    g.restore();
    // wheel
    g.strokeStyle = css('--fg'); g.lineWidth = 2 * dpr;
    g.beginPath(); g.arc(cx, cy, wheelR, 0, Math.PI * 2); g.stroke();
    const rot = s.x / 0.0325;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(rot) * wheelR, cy + Math.sin(rot) * wheelR); g.stroke();
    if (s.push) {
      const dir = Math.sign(s.push);
      g.fillStyle = css('--signal');
      const y = cy - 0.07 * scale, x0 = cx - dir * 0.09 * scale;
      g.beginPath(); g.moveTo(x0, y - 5 * dpr); g.lineTo(x0 + dir * 24 * dpr, y); g.lineTo(x0, y + 5 * dpr); g.fill();
    }
    if (s.fallen) {
      g.fillStyle = css('--signal'); g.font = `600 ${11 * dpr}px ${css('--f-mono')}`;
      g.fillText('FALL > 40° · MOTORS CUT', 12 * dpr, 20 * dpr);
    }
  }

  function updateOut(s) {
    if (outs.theta) outs.theta.textContent = `${s.theta >= 0 ? '+' : ''}${s.theta.toFixed(2)}°`;
    if (outs.pwm) outs.pwm.textContent = `${Math.round(s.pwm)}`;
    if (outs.x) outs.x.textContent = `${s.x.toFixed(2)} m`;
    if (outs.tgt) outs.tgt.textContent = `${s.tgt.toFixed(2)}°`;
    if (outs.p) outs.p.textContent = s.p.toFixed(0);
    if (outs.d) outs.d.textContent = s.d.toFixed(0);
    if (outs.v) outs.v.textContent = `${s.v.toFixed(2)} m/s`;
    if (statusEl) statusEl.dataset.state = s.fallen ? 'fallen' : 'balancing';
  }

  let lastSample = sim.sample();
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now; acc += dt;
    while (acc >= 0.005) { lastSample = sim.tick(); record(lastSample); acc -= 0.005; }
    if (sim.fallen && sim.t - sim.fellAt > 1.6) reset();
    drawScope(); drawRobot(lastSample); updateOut(lastSample);
    onSample?.(lastSample, sim);
    raf = requestAnimationFrame(frame);
  }

  function start() { if (running || !visible) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { running = false; cancelAnimationFrame(raf); }
  function reset() { sim.reset(4); buf.head = 0; buf.count = 0; }

  root.querySelectorAll('[data-sim-push]').forEach((b) => b.addEventListener('click', () => {
    sim.push(0.6 * Number(b.dataset.simPush), 0.1);
    if (reducedMotion && !running) { visible = true; start(); }
  }));
  root.querySelector('[data-sim-reset]')?.addEventListener('click', () => { prefill(); drawScope(); drawRobot(lastSample); updateOut(lastSample); });
  root.querySelectorAll('[data-gain]').forEach((inp) => {
    const out = root.querySelector(`[data-gain-out="${inp.dataset.gain}"]`);
    const apply = () => { sim.setGains({ [inp.dataset.gain]: Number(inp.value) }); if (out) out.textContent = Number(inp.value).toFixed(inp.step && inp.step.includes('.') ? 2 : 0); };
    inp.addEventListener('input', apply); apply();
  });
  root.querySelector('[data-sim-drive]')?.addEventListener('input', (e) => { sim.drive = Number(e.target.value); });

  // Pre-fill the window with the documented scenario (released at 4°, 0.6 N push), so the
  // scope is never empty: with reduced motion this static trace is all that is drawn.
  function prefill() {
    reset();
    const pushAt = windowS * 0.45;
    while (sim.t < windowS - 1e-9) {
      if (Math.abs(sim.t - pushAt) < 0.0026) sim.push(0.6, 0.1);
      lastSample = sim.tick(); record(lastSample);
    }
  }
  prefill();

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !reducedMotion) start(); else if (!visible) stop(); }, { rootMargin: '100px' });
  io.observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (visible && !reducedMotion) start(); });
  new ResizeObserver(() => { drawScope(); drawRobot(lastSample); updateOut(lastSample); }).observe(root);
  drawScope(); drawRobot(lastSample); updateOut(lastSample);

  return { sim, start, stop, reset };
}
