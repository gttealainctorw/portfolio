// Shared page behaviour: language, navigation, smooth scroll, reveals, page transitions.
import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { SITE } from '../site.config.js';
import { initCursor } from '../ui/cursor.js';

gsap.registerPlugin(ScrollTrigger, SplitText);

// `?motion=1` forces full motion (useful to review animations on a machine set to reduce motion)
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches && !new URLSearchParams(location.search).has('motion');
export { gsap, ScrollTrigger, SplitText };

// ---------------------------------------------------------------- language
export function initLang() {
  const root = document.documentElement;
  const buttons = [...document.querySelectorAll('[data-set-lang]')];
  const titles = { en: root.dataset.titleEn || document.title, es: root.dataset.titleEs || document.title };
  function set(l, persist = true) {
    root.dataset.lang = l;
    root.lang = l;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setLang === l)));
    document.title = titles[l];
    document.querySelectorAll('[data-aria-en]').forEach((el) => el.setAttribute('aria-label', el.dataset[l === 'es' ? 'ariaEs' : 'ariaEn']));
    if (persist) { try { localStorage.setItem('lab-lang', l); } catch { /* private mode */ } }
    document.dispatchEvent(new CustomEvent('lab:lang', { detail: l }));
    ScrollTrigger.refresh();
  }
  buttons.forEach((b) => b.addEventListener('click', () => set(b.dataset.setLang)));
  set(root.dataset.lang === 'es' ? 'es' : 'en', false);
}

// ---------------------------------------------------------------- navigation
export function initNav() {
  const nav = document.querySelector('[data-nav]');
  if (!nav) return;
  const menu = nav.querySelector('[data-menu]');
  let lastY = scrollY;
  const onScroll = () => {
    const y = scrollY;
    nav.classList.toggle('is-scrolled', y > 24);
    if (!nav.classList.contains('is-open')) nav.classList.toggle('is-hidden', y > 480 && y > lastY + 2);
    if (y < lastY - 2) nav.classList.remove('is-hidden');
    lastY = y;
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  menu?.addEventListener('click', () => {
    const open = !nav.classList.contains('is-open');
    nav.classList.toggle('is-open', open);
    menu.setAttribute('aria-expanded', String(open));
  });
  nav.querySelectorAll('.nav__links a').forEach((a) => a.addEventListener('click', () => { nav.classList.remove('is-open'); menu?.setAttribute('aria-expanded', 'false'); }));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { nav.classList.remove('is-open'); menu?.setAttribute('aria-expanded', 'false'); } });

  // current section
  const links = new Map([...nav.querySelectorAll('.nav__links a[href^="#"]')].map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) links.forEach((a, id) => a.setAttribute('aria-current', String(id === e.target.id)));
  }, { rootMargin: '-45% 0px -50% 0px' });
  links.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
}

// ---------------------------------------------------------------- smooth scroll
let lenis = null;
export function initScroll() {
  if (!reducedMotion) {
    lenis = new Lenis({ duration: 1.25, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true, wheelMultiplier: 0.9 });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
    if (import.meta.env.DEV) window.__lenis = lenis;
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href');
    const el = id.length > 1 && document.querySelector(id);
    if (!el) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(el, { offset: -72 });
    else el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    history.replaceState(null, '', id);
    el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  });
  return lenis;
}

// ---------------------------------------------------------------- reveals
export function initReveals() {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
  document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));

  // headlines with explicit .line spans (case-study titles): lines rise from a mask on load
  const lined = [...document.querySelectorAll('[data-split] .line')];
  lined.forEach((line) => {
    const inner = document.createElement('span');
    inner.innerHTML = line.innerHTML;
    line.textContent = '';
    line.classList.add('split-line');
    line.append(inner);
  });
  if (!reducedMotion && lined.length) {
    gsap.from('[data-split] .split-line > span', { yPercent: 110, duration: 1.4, ease: 'expo.out', stagger: 0.1, delay: 0.3 });
  }
  // other headlines: SplitText into masked lines, revealed when they enter the viewport
  const splits = [];
  const splitVisible = () => {
    splits.splice(0).forEach((s) => s.revert());
    document.querySelectorAll('[data-split]').forEach((el) => {
      if (el.querySelector('.split-line')) return;
      const langKids = el.querySelectorAll(':scope > [lang]');
      const target = langKids.length ? [...langKids].find((k) => k.lang === document.documentElement.lang) : el;
      if (!target) return;
      splits.push(SplitText.create(target, {
        type: 'lines', mask: 'lines', linesClass: 'sl', autoSplit: true,
        onSplit: (self) => reducedMotion ? null : gsap.from(self.lines, {
          yPercent: 108, duration: 1.3, ease: 'expo.out', stagger: 0.085,
          scrollTrigger: { trigger: el, start: 'top 88%', once: true },
        }),
      }));
    });
  };
  document.fonts?.ready.then(splitVisible);
  document.addEventListener('lab:lang', () => { splits.splice(0).forEach((s) => s.revert()); });

  // manifesto: words light up as you read
  document.querySelectorAll('[data-words]').forEach((el) => {
    const wrapWords = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) frag.append(part);
            else { const w = document.createElement('span'); w.className = 'w'; w.textContent = part; frag.append(w); }
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.classList.contains('mark')) {
          n.classList.add('w');
        } else if (n.nodeType === 1) wrapWords(n);
      });
    };
    wrapWords(el);
    const words = [...el.querySelectorAll('.w')];
    if (reducedMotion) { words.forEach((w) => w.classList.add('is-lit')); return; }
    // inside a sticky scroll beat the words follow the beat's progress, otherwise the element's
    const beat = el.closest('[data-beat]');
    ScrollTrigger.create({
      trigger: beat || el, start: beat ? 'top top' : 'top 80%', end: beat ? 'bottom bottom' : 'bottom 45%', scrub: true,
      onUpdate: (st) => {
        const p = beat ? Math.min(1, Math.max(0, (st.progress - 0.08) / 0.55)) : st.progress;
        const visible = words.filter((w) => w.offsetParent !== null);
        const n = Math.round(p * visible.length);
        visible.forEach((w, i) => w.classList.toggle('is-lit', i < n));
      },
    });
  });
}

// ---------------------------------------------------------------- page transitions (vertical line wipe)
export function initTransitions() {
  const curtain = document.querySelector('.curtain');
  if (!curtain) return;
  curtain.innerHTML = Array.from({ length: 8 }, (_, i) => `<i style="--i:${i}"></i>`).join('');
  let arrived = false;
  try { arrived = sessionStorage.getItem('lab-wipe') === '1'; sessionStorage.removeItem('lab-wipe'); } catch { /* ignore */ }
  if (arrived && !reducedMotion) {
    curtain.classList.add('is-cover');
    requestAnimationFrame(() => requestAnimationFrame(() => { curtain.classList.remove('is-cover'); curtain.classList.add('is-reveal'); }));
    setTimeout(() => curtain.classList.remove('is-reveal'), 1100);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-transition]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || reducedMotion) return;
    e.preventDefault();
    try { sessionStorage.setItem('lab-wipe', '1'); } catch { /* ignore */ }
    curtain.classList.remove('is-reveal');
    curtain.classList.add('is-cover');
    setTimeout(() => { location.href = a.href; }, 640);
  });
  addEventListener('pageshow', (e) => { if (e.persisted) curtain.classList.remove('is-cover'); });
}

// ---------------------------------------------------------------- contact details (optional, from site.config.js)
export function initContact() {
  const list = document.querySelector('[data-contact]');
  if (!list) return;
  const add = (href, label, external = true) => {
    const li = document.createElement('li');
    li.innerHTML = `<a class="link-cta" data-cursor-hover href="${href}" ${external ? 'target="_blank" rel="noopener"' : ''}>${label}<i aria-hidden="true">${external ? '↗' : '→'}</i></a>`;
    list.append(li);
  };
  if (SITE.email) add(`mailto:${SITE.email}`, SITE.email, false);
  if (SITE.linkedin) add(SITE.linkedin, 'LinkedIn');
  if (SITE.cv) add(SITE.cv, 'CV (PDF)');
}

export function initYear() { document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); }); }

export function initCore() {
  initCursor({ reducedMotion });
  initLang();
  initNav();
  initScroll();
  initReveals();
  initTransitions();
  initContact();
  initYear();
}

export function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
