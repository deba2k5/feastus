// Decorative motion: parallax mountains, typewriter headline, scroll reveals.
// Everything here is optional. Without it the page still shows its final state.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (min-width: 1024px)').matches;
const hero = document.querySelector('.hero');
const header = document.querySelector('header');
document.documentElement.classList.add('js-motion');

// Mountain ridges, drawn from a seeded random so they look the same every visit.
function ridge(seed, base, amp, step, peaks, sharp) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pts = [];
  for (let x = -40; x <= 1480; x += step) {
    const p = peaks.reduce((h, [cx, w, ht]) => h + ht * Math.exp(-((x - cx) ** 2) / (2 * w * w)), 0);
    pts.push([x, base - p - rnd() * amp]);
  }
  let d = `M-40 400 L${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; d += sharp ? ` L${x1} ${y1.toFixed(1)}` : ` Q${x0} ${y0} ${(x0 + x1) / 2} ${(y0 + y1) / 2}`; }
  return d + ' L1480 400 Z';
}
const LAYERS = [
  { k: .42, px: 6, seed: 11, base: 262, amp: 26, step: 30, sharp: 1, peaks: [[160, 70, 110], [420, 90, 150], [760, 80, 175], [1050, 95, 130], [1330, 70, 145]], fill: ['#ffcf9f', '#ff9d5c'] },
  { k: .30, px: 12, seed: 23, base: 300, amp: 22, step: 34, sharp: 1, peaks: [[60, 90, 110], [330, 100, 120], [620, 85, 140], [930, 110, 105], [1250, 95, 130]], fill: ['#ff8a45', '#ff6a24'] },
  { k: .18, px: 20, seed: 37, base: 338, amp: 14, step: 40, peaks: [[230, 140, 95], [760, 160, 110], [1260, 130, 80]], fill: ['#ff6a2b', '#e2470f'] },
  { k: .08, px: 30, seed: 53, base: 376, amp: 8, step: 40, peaks: [[160, 180, 55], [700, 220, 70], [1200, 200, 50]], fill: ['#b8360b', '#7d2105'] },
  { k: 0, px: 0, seed: 71, base: 400, amp: 4, step: 36, peaks: [[420, 260, 34], [1100, 280, 28]], fill: ['#fff8f1', '#fff8f1'] },
];
let layerEls = [], copy, sun;
if (hero) {
  hero.insertAdjacentHTML('afterbegin', '<div class="sky" aria-hidden="true"></div><div class="sun" aria-hidden="true"></div>');
  sun = hero.querySelector('.sun'); copy = hero.querySelector('.copy');
  layerEls = LAYERS.map((L, i) => {
    const id = 'mg' + i, d = ridge(L.seed, L.base, L.amp, L.step, L.peaks, L.sharp);
    hero.insertAdjacentHTML('beforeend', `<svg class="layer" viewBox="0 0 1440 400" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.fill[0]}"/><stop offset="1" stop-color="${L.fill[1]}"/></linearGradient></defs><path d="${d}" fill="url(#${id})"/></svg>`);
    return hero.lastElementChild;
  });
  hero.insertAdjacentHTML('beforeend', '<div class="scrollcue" aria-hidden="true"></div>');
}

// Parallax: scroll moves far layers more than near ones; the pointer adds a little depth on desktop.
let cur = { y: 0, mx: 0, my: 0 }, tgt = { y: 0, mx: 0, my: 0 }, raf = 0;
function frame() {
  const a = reduce ? 1 : .12; let moving = false;
  for (const k in cur) { cur[k] += (tgt[k] - cur[k]) * a; if (Math.abs(tgt[k] - cur[k]) > .05) moving = true; else cur[k] = tgt[k]; }
  const y = cur.y;
  layerEls.forEach((el, i) => { const L = LAYERS[i]; el.style.transform = `translate3d(${cur.mx * L.px}px,${y * L.k + cur.my * L.px * .4}px,0)`; });
  if (sun) sun.style.transform = `translate3d(${cur.mx * 4}px,${y * .55}px,0)`;
  if (copy) { copy.style.transform = `translate3d(0,${y * .35}px,0)`; copy.style.opacity = Math.max(0, 1 - y / 320); }
  raf = moving ? requestAnimationFrame(frame) : 0;
}
const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
function onScroll() {
  const y = scrollY; header?.classList.toggle('solid', y > 40 || !hero);
  if (hero && y < hero.offsetHeight + 200) { tgt.y = y; kick(); }
}
addEventListener('scroll', onScroll, { passive: true }); onScroll();
if (hero && fine && !reduce) addEventListener('pointermove', e => { tgt.mx = e.clientX / innerWidth - .5; tgt.my = e.clientY / innerHeight - .5; kick(); }, { passive: true });

// Typewriter: cycles through the phrases in data-phrases. Screen readers get the full list once.
const typed = document.querySelector('.typed');
if (typed) {
  const phrases = typed.dataset.phrases.split('|');
  typed.parentElement.setAttribute('aria-label', phrases.join(' '));
  typed.setAttribute('aria-hidden', 'true');
  if (!reduce) {
    let p = 0, n = phrases[0].length, del = true;
    typed.textContent = phrases[0];
    const tick = () => {
      const s = phrases[p];
      if (del) { n--; if (n <= 0) { del = false; p = (p + 1) % phrases.length; } }
      else { n++; if (n >= phrases[p].length) { del = true; typed.textContent = phrases[p]; return setTimeout(tick, 2400); } }
      typed.textContent = (del ? s : phrases[p]).slice(0, n);
      setTimeout(tick, del ? 28 : 55 + Math.random() * 40);
    };
    setTimeout(tick, 2600);
  }
}

// Scroll reveal. Pages redraw their cards every few seconds, so each card animates only the first time it appears.
const seen = new Set();
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12, rootMargin: '0px 0px -40px 0px' });
const keyOf = el => el.className.replace(/\b(reveal|in)\b/g, '').trim() + '|' + (el.id || el.querySelector('h2')?.textContent || [...el.parentElement.children].indexOf(el));
function prep(el) {
  if (el.classList.contains('reveal')) return;
  const key = keyOf(el);
  el.classList.add('reveal');
  if (reduce || seen.has(key)) { el.classList.add('in'); return; }
  seen.add(key);
  const r = el.getBoundingClientRect();
  if (r.top < innerHeight) { el.style.transitionDelay = Math.min(document.querySelectorAll('.reveal:not(.in)').length - 1, 5) * 90 + 'ms'; requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in'))); el.addEventListener('transitionend', () => (el.style.transitionDelay = ''), { once: true }); }
  else io.observe(el);
}
const scan = () => document.querySelectorAll('main section, main .pass, main .titlecard, main > .note, #out > .note').forEach(prep);
scan();
new MutationObserver(scan).observe(document.querySelector('main'), { childList: true, subtree: true });
// Fail-safe: if anything is still hidden after a while (observer missed it), show it.
setTimeout(() => document.querySelectorAll('.reveal:not(.in)').forEach(el => { const r = el.getBoundingClientRect(); if (r.top < innerHeight) el.classList.add('in'); }), 2500);

// Numbers in stat cards pop when they change.
const before = new Map(); // "container#index" -> value text
new MutationObserver(() => document.querySelectorAll('.stats').forEach((box, b) => [...box.children].forEach((d, i) => {
  const s = d.querySelector('strong'); if (!s) return;
  const key = (box.id || b) + '#' + i + d.querySelector('span')?.textContent, old = before.get(key);
  before.set(key, s.textContent);
  if (!reduce && old !== undefined && old !== s.textContent) s.animate([{ transform: 'scale(.7)', opacity: .2 }, { transform: 'scale(1.08)', opacity: 1 }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.34,1.56,.64,1)' });
}))).observe(document.querySelector('main'), { childList: true, subtree: true });

// Section number badges: "1. Event" -> [1] Event
const numbered = [...document.querySelectorAll('main section > h2')].filter(h => /^\d+\.\s/.test(h.textContent));
numbered.forEach(h => { const [, n, rest] = h.textContent.match(/^(\d+)\.\s+(.*)$/); h.innerHTML = `<span class="num" aria-hidden="true">${n}</span><span>${rest}</span>`; h.setAttribute('aria-label', `Step ${n}: ${rest}`); });

// Scroll progress line
const bar = document.createElement('div'); bar.className = 'progress'; bar.setAttribute('aria-hidden', 'true'); document.body.append(bar);

// Step rail for pages with numbered sections (organiser)
let steps, pill, links = [];
if (numbered.length >= 3) {
  steps = document.createElement('nav'); steps.className = 'steps'; steps.setAttribute('aria-label', 'Steps');
  steps.innerHTML = '<span class="pill" aria-hidden="true"></span>' + numbered.map((h, i) => {
    const sec = h.parentElement; sec.id ||= 'step' + (i + 1);
    const label = h.textContent.replace(/^\d+/, '').replace(/\s*\(.*\)/, '').trim();
    return `<a href="#${sec.id}"><i>${i + 1}</i><span>${label}</span></a>`;
  }).join('');
  (document.querySelector('main .titlecard') || numbered[0].parentElement).after(steps);
  pill = steps.querySelector('.pill'); links = [...steps.querySelectorAll('a')];
  links.forEach(a => a.addEventListener('click', e => { e.preventDefault(); document.querySelector(a.hash).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); }));
}
let active = -1;
function spy() {
  const max = document.documentElement.scrollHeight - innerHeight;
  bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  if (!steps) return;
  let a = 0; numbered.forEach((h, i) => { if (h.parentElement.getBoundingClientRect().top < innerHeight * .42) a = i; });
  if (scrollY >= max - 4) a = numbered.length - 1;
  if (a === active) return; active = a;
  links.forEach((l, i) => l.classList.toggle('on', i === a));
  const l = links[a]; pill.style.width = l.offsetWidth + 'px'; pill.style.transform = `translateX(${l.offsetLeft}px)`;
  if (steps.scrollWidth > steps.clientWidth) steps.scrollTo({ left: l.offsetLeft - 40, behavior: 'smooth' });
}
addEventListener('scroll', spy, { passive: true }); addEventListener('resize', () => { active = -1; spy(); }); spy();
document.fonts?.ready.then(() => { active = -1; spy(); });

// Birds drifting across the hero sky
if (hero && !reduce) {
  const flock = document.createElement('div'); flock.className = 'birds'; flock.setAttribute('aria-hidden', 'true');
  [[14, 34, -4, .9], [20, 40, -20, .7], [10, 46, -31, .6], [26, 30, -12, 1]].forEach(([top, dur, delay, sc]) => {
    flock.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 26 12" style="top:${top}%;animation-duration:${dur}s;animation-delay:${delay}s;scale:${sc}"><path d="M1 3 Q7 1 13 8 Q19 1 25 3" style="animation-delay:${delay / 7}s"/></svg>`);
  });
  hero.querySelector('.sun').after(flock);
}
