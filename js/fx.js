// Feel: press inversion, flicker on release, key click, haptic tick, typewriter.
import { S } from './store.js';

let ctx = null;
function audio() {
  if (!ctx) {
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // respect the silent switch
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch { ctx = null; }
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Sound: short CC0 samples (Kenney "Interface Sounds"), one per kind of action.
// The choice can be changed on sound.html; it is stored in localStorage and read here.
export const SFX_DEFAULT = {
  tap: 'click_002', tick: 'tick_001', flip: 'click_003', ok: 'select_007', bad: 'error_004',
  done: 'confirmation_001', decrypt: 'glitch_002', toggle: 'select_002',
};
export const SFX_GAIN = 1;
export function sfxChoice() {
  try { return { ...SFX_DEFAULT, ...JSON.parse(localStorage.getItem('kotoba.sfx') || '{}') }; }
  catch { return { ...SFX_DEFAULT }; }
}
const bufs = new Map();      // name -> AudioBuffer | Promise
export function loadSfx(name) {
  const a = audio(); if (!a || bufs.has(name)) return bufs.get(name);
  const p = fetch(`sfx/${name}.wav`).then(r => r.arrayBuffer())
    .then(b => new Promise((ok, no) => a.decodeAudioData(b, ok, no)))
    .then(buf => { bufs.set(name, buf); return buf; })
    .catch(() => { bufs.delete(name); });
  bufs.set(name, p);
  return p;
}
let preloaded = false;
function preload() { if (preloaded) return; preloaded = true; Object.values(sfxChoice()).forEach(loadSfx); }
export function play(name, gain = SFX_GAIN) {
  const a = audio(); if (!a) return;
  const b = bufs.get(name);
  if (!(b instanceof AudioBuffer)) { loadSfx(name); return false; }
  const src = a.createBufferSource(); src.buffer = b;
  const g = a.createGain(); g.gain.value = gain;
  src.connect(g).connect(a.destination); src.start();
  return true;
}
export function click(kind = 'tap') {
  if (!S.settings.sound || kind === 'none') return;
  const a = audio(); if (!a) return;
  preload();
  if (play(sfxChoice()[kind] || sfxChoice().tap)) return;
  // not loaded yet: fall back to a tiny synthesized tick
  const len = Math.floor(a.sampleRate * 0.012);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6) * 0.2;
  const src = a.createBufferSource(); src.buffer = buf; src.connect(a.destination); src.start();
}

// iOS 18+: toggling a <input switch> through its label gives a system haptic tick.
let hxLabel = null;
export function haptic() {
  if (!S.settings.haptic) return;
  if (navigator.vibrate) { navigator.vibrate(8); return; }
  if (!hxLabel) {
    const i = document.createElement('input');
    i.type = 'checkbox'; i.id = 'hx'; i.setAttribute('switch', '');
    hxLabel = document.createElement('label'); hxLabel.htmlFor = 'hx'; hxLabel.id = 'hxl';
    hxLabel.style.display = 'none';
    document.body.append(i, hxLabel);
  }
  hxLabel.click();
}

export function feedback(kind) { click(kind); haptic(); }

// Press handling for every element with [data-k]. Inverts while held, flickers on release,
// then runs the handler registered for that element.
const handlers = new WeakMap();
export function on(el, fn) { el.classList.add('k'); handlers.set(el, fn); return el; }

let active = null, sx = 0, sy = 0;
function target(e) { let t = e.target; while (t && t !== document.body) { if (handlers.has(t)) return t; t = t.parentElement; } return null; }
document.addEventListener('pointerdown', e => {
  const t = target(e); if (!t) return;
  active = t; sx = e.clientX; sy = e.clientY;
  if (t.dataset.fx !== 'load') { t.classList.remove('fire'); t.classList.add('on'); }
  click(t.dataset.sfx || (t.dataset.fx === 'load' ? 'flip' : 'tap'));
}, { passive: true });
document.addEventListener('pointermove', e => {
  if (active && Math.hypot(e.clientX - sx, e.clientY - sy) > 12) { active.classList.remove('on'); active = null; }
}, { passive: true });
document.addEventListener('pointercancel', () => { if (active) active.classList.remove('on'); active = null; });
document.addEventListener('pointerup', e => {
  const t = active; active = null; if (!t) return;
  haptic();
  fire(t, e);
});

// Large areas (a whole card) don't flash; they run a quick linear load bar instead.
function fire(t, e) {
  const fn = handlers.get(t);
  if (t.dataset.fx === 'load') { loadBar(() => fn && fn(e)); return; }
  t.classList.remove('on'); void t.offsetWidth; t.classList.add('fire');
  setTimeout(() => { t.classList.remove('fire'); fn && fn(e); }, 120);
}

// Fire a registered element from the keyboard with the same visual
export function trigger(el) {
  if (!el || !handlers.has(el)) return;
  click(el.dataset.sfx || (el.dataset.fx === 'load' ? 'flip' : 'tap'));
  fire(el);
}

let loading = false;
// Classic CLI spinner in the hint line under the card: | / - \ turning once and a half.
export function loadBar(done) {
  if (loading) return; loading = true;
  const host = document.getElementById('ld');
  const label = host?.dataset.label || 'reveal';
  const F = ['|', '/', '-', '\\'];
  let i = 0;
  const step = () => {
    if (host) host.innerHTML = `<span class="w">${F[i % 4]}</span> <span class="g">${label}</span>`;
    if (++i <= 6) setTimeout(step, 34);
    else { loading = false; done(); }
  };
  step();
}

// "Decrypt": every character flickers through random glyphs, then locks in from left to right.
const FULL = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモラリルレロワン';
const HALF = '#%&@*+=<>/\\|01';
const rnd = s => s[Math.floor(Math.random() * s.length)];
export function decode(el, text, ms = 520) {
  const chars = [...text];
  if (el.id === 'mean') click('decrypt');
  const t0 = performance.now();
  const frame = () => {
    const p = Math.min(1, (performance.now() - t0) / ms);
    const locked = Math.floor(p * chars.length);
    el.textContent = chars.map((ch, k) => k < locked || /\s/.test(ch) ? ch : ch.charCodeAt(0) < 0x2000 ? rnd(HALF) : rnd(FULL)).join('');
    if (p < 1) setTimeout(frame, 40); else el.textContent = text;
  };
  frame();
}

// Typewriter into an element. Returns a function that finishes immediately.
export function type(el, text, cps = 90) {
  let i = 0, done = false, timer;
  const cur = document.createElement('span'); cur.className = 'cur';
  el.textContent = ''; el.append(document.createTextNode(''), cur);
  const step = () => {
    i = Math.min(text.length, i + Math.max(1, Math.round(cps / 60)));
    el.firstChild.nodeValue = text.slice(0, i);
    if (i >= text.length) { finish(); return; }
    timer = requestAnimationFrame(step);
  };
  function finish() { if (done) return; done = true; cancelAnimationFrame(timer); el.firstChild.nodeValue = text; cur.remove(); }
  timer = requestAnimationFrame(step);
  return finish;
}

// stagger the print-in of .ln lines inside a root
export function printIn(root) {
  const lines = root.querySelectorAll('.ln');
  lines.forEach((n, i) => n.style.setProperty('--i', i));
  // if animations are paused (background tab, low power), never leave lines hidden
  root.classList.remove('printed');
  clearTimeout(root._pt);
  root._pt = setTimeout(() => root.classList.add('printed'), lines.length * 22 + 120);
}

let toastT;
export function toast(msg) {
  const t = document.getElementById('toast');
  if (!S.settings.showZh) msg = msg.replace(/\s*\[[^\]]*[\u4e00-\u9fff][^\]]*\]/g, '');
  t.firstElementChild.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1400);
}
