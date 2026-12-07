// A small dot + trailing ring cursor for mouse users. Grows over interactive elements and can
// show a short label (data-cursor="Drag"). Touch and keyboard users keep the system behaviour.
export function initCursor({ reducedMotion = false } = {}) {
  if (!matchMedia('(pointer: fine)').matches) return;
  let el = document.querySelector('.cursor');
  if (!el) {
    el = document.createElement('div');
    el.className = 'cursor';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<i class="cursor__dot"></i><i class="cursor__ring"></i>';
    document.body.append(el);
  }
  const dot = el.querySelector('.cursor__dot');
  const ring = el.querySelector('.cursor__ring');
  let label = el.querySelector('.cursor__label');
  if (!label) { label = document.createElement('span'); label.className = 'cursor__label'; el.append(label); }
  document.documentElement.classList.add('has-cursor');

  const pos = { x: innerWidth / 2, y: innerHeight / 2 }, ringPos = { ...pos };
  let shown = false;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    pos.x = e.clientX; pos.y = e.clientY;
    if (!shown) { shown = true; ringPos.x = pos.x; ringPos.y = pos.y; el.style.opacity = '1'; }
  }, { passive: true });
  document.addEventListener('pointerleave', () => { el.style.opacity = '0'; shown = false; });
  addEventListener('pointerdown', () => el.classList.add('is-down'));
  addEventListener('pointerup', () => el.classList.remove('is-down'));

  const hoverSel = 'a, button, [data-cursor-hover], [data-cursor], input[type="range"], label';
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest(hoverSel);
    el.classList.toggle('is-hover', !!t && !t.closest('[data-cursor]'));
    const lab = e.target.closest('[data-cursor]')?.dataset.cursor || '';
    label.textContent = lab;
    el.classList.toggle('has-label', !!lab);
    if (lab) el.classList.add('is-hover');
  });

  const k = reducedMotion ? 1 : 0.18;
  (function tick() {
    ringPos.x += (pos.x - ringPos.x) * k;
    ringPos.y += (pos.y - ringPos.y) * k;
    dot.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
    ring.style.transform = `translate3d(${ringPos.x}px, ${ringPos.y}px, 0)`;
    label.style.transform = `translate3d(${ringPos.x}px, ${ringPos.y}px, 0) translate(-50%, -50%)`;
    requestAnimationFrame(tick);
  })();
}
