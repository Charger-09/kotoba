// MOJI: the user's beagle as 2D LCD sprites (app/data/beagle.json, built by tools/art/beagle_sprites.py).
// Every frame comes from the same three traced views, so the dog keeps one size whatever it does.
// Grey LCD of 120x76 dots with a visible grid and slow-pixel ghosting. It lives on its own:
// walks, turns, sniffs, sleeps at night. Tap it, drag it, feed it bones earned by studying, play ball.
import { S, save, today, dayLog } from './store.js';
import { counts, streak } from './srs.js';

const LCD = { bg: '#a4aa9c', off: '#9ba293', ink: [null, '#7f8579', '#4b5049', '#1f231f'] };
const F = {   // 3x5 LCD font
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111', F: '111100110100100',
  G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100', Q: '010101101110011', R: '110101110101101',
  S: '011100010001110', T: '111010010010010', U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111', '0': '111101101101111', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110',
  '4': '101101111001001', '5': '111100110001110', '6': '011100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001110',
  '/': '001001010100100', ' ': '000000000000000', '!': '010010010000010', '?': '110001010000010', '.': '000000000000010', '-': '000000111000000',
};
const SPR = {
  bone: ['.33.......33.', '3113333333113', '3111111111113', '3113333333113', '.33.......33.'],
  heart: ['.33.33.', '3223223', '3222223', '.32223.', '..323..', '...3...'],
  heartE: ['.33.33.', '3..3..3', '3.....3', '.3...3.', '..3.3..', '...3...'],
  heartS: ['.3.3.', '33333', '.333.', '..3..'],
  heartSE: ['.3.3.', '3.3.3', '.3.3.', '..3..'],
  boneS: ['3...3', '33333', '3...3'],
  z: ['3333', '..3.', '.3..', '3333'],
  spark: ['3...', '.3..', '..33'],
  crumb: ['3.', '.3'],
};

// ---------- several pets: each species keeps its own care record; bones (earned by studying) are shared ----------
export const SPECIES = [['beagle', 'beagle', '比格'], ['jrt', 'jack', '杰克罗素']];
export function petRecord(species) {
  if (!S.pets) { S.pets = { beagle: S.pet || null }; S.petUsed = (S.pet && S.pet.used) || {}; delete S.pet; }
  if (!S.pets[species]) S.pets[species] = { hunger: 3, happy: 3, at: Date.now(), bond: 0 };
  return S.pets[species];
}
export const activeSpecies = () => S.petActive || 'beagle';

// opt.set: 'v1' = traced beagle on a 120x76 LCD; 'v2' = the user's 32px pixel beagle on a 90x57 LCD
export async function mountPet(cv, ui, opt = {}) {
  const V2 = opt.set === 'v2';
  const W = V2 ? 90 : 120, H = V2 ? 57 : 76, GROUND = H - 3, U = V2 ? .5 : 1;   // U: distances measured in dog sizes (v2 dog is half as big)
  const span = () => 18 * U + Math.random() * (W - 36 * U);   // a random spot across the floor
  // growth: the beagle grows with the bond level (puppy -> young at Lv4 -> adult at Lv7)
  const STAGES = [['puppy', 1], ['young', 4], ['adult', 7]];
  const stageOf = lv => opt.stage || STAGES.filter(([, at]) => lv >= at).pop()[0];
  const dec = rows => rows.map(r => [...r].map(c => '.123'.indexOf(c)));
  let sp, PROPS = null, NW, NR, NH, NE, NJ, stage = null, flash = 0;
  async function loadSet(name) {
    const raw = await (await fetch(V2 ? `data/${SPC}-${name}.json` : 'data/beagle.json')).json();
    PROPS = raw._props || null; delete raw._props; delete raw._meta;
    sp = Object.fromEntries(Object.entries(raw).map(([k, rows]) => [k, dec(rows)]));
    const count = p => { let n = 0; while (sp[p + n]) n++; return n; };
    NW = count('walk'); NR = count('run'); NH = count('held'); NE = count('eat'); NJ = count('happy');
    stage = name;
  }
  const SPC = opt.species || activeSpecies();
  const P0 = petRecord(SPC);
  { const LV0 = [0, 10, 30, 60, 100, 150, 210, 280, 360, 450, 560]; await loadSet(V2 ? stageOf(LV0.filter(v => (P0.bond || 0) >= v).length) : 'v1'); }
  const BREST = PROPS ? 4 : 6 * U, BOFF = PROPS ? 15 : 13 * U, BREACH = PROPS ? 19 : 18 * U;   // ball resting height, where the dog stands to play, how far it reaches
  const ballDown = () => ball && ball.y >= GROUND - BREST - 1;
  const BALL = PROPS ? [0, 1, 2, 3].map(i => dec(PROPS['ball_' + i])) : null, BONE = PROPS ? PROPS.bone : SPR.bone;
  const ctx = cv.getContext('2d');
  const buf = new Uint8Array(W * H), ghost = new Float32Array(W * H);
  const P = P0; if (!S.petUsed) S.petUsed = {};
  const hrs = (Date.now() - P.at) / 3.6e6;
  if (hrs >= 4) { P.hunger = Math.max(0, P.hunger - Math.floor(hrs / 4)); P.happy = Math.max(0, P.happy - Math.floor(hrs / 6)); P.at = Date.now(); }
  save();
  // ---------- bones: earned by studying today (several sources), minus the ones already eaten ----------
  const sources = () => {
    const L = dayLog(), c = counts(), st = streak();
    const finished = L.n + L.r > 0 && c.newLeft + c.reviewLeft === 0;
    return [
      ['words', Math.floor((L.n + L.r) / 5), '每学 5 个词 +1'],
      ['triage', Math.floor((L.t || 0) / 20), '每筛查 20 个旧词 +1'],
      ['finish', finished ? 2 : 0, '完成今天全部任务 +2'],
      ['streak', st > 0 && st % 7 === 0 && L.n + L.r > 0 ? 3 : 0, '连续学习满 7 天的那天 +3'],
    ];
  };
  const earned = () => sources().reduce((a, x) => a + x[1], 0);
  const food = () => Math.max(0, earned() - (S.petUsed[today()] || 0));

  // ---------- bond: only goes up; daily caps keep it about care over days, not tapping ----------
  const LV = [0, 10, 30, 60, 100, 150, 210, 280, 360, 450, 560];
  const level = () => LV.filter(v => (P.bond || 0) >= v).length;
  const day = () => { if (!P.day || P.day.d !== today()) P.day = { d: today(), pet: 0, play: 0, feed: 0, fin: 0 }; return P.day; };
  function bond(kind, n, cap) {
    const d = day(); if (d[kind] >= cap) return;
    const before = level(); d[kind]++; P.bond = (P.bond || 0) + n; save();
    if (level() > before) {
      ui.level && ui.level(level()); setTimeout(() => hearts(4), 200);
      const next = V2 && stageOf(level());
      if (next && next !== stage) grow(next);
    }
  }
  { const c = counts(), L = dayLog(); if (L.n + L.r > 0 && c.newLeft + c.reviewLeft === 0) bond('fin', 5, 1); }
  const night = () => { const h = new Date().getHours(); return h >= 23 || h < 6; };

  // ---------- state ----------
  const dog = { x: W / 2, y: 0, vy: 0, dir: -1, face: -1, state: 'idle', t: 0, until: 2, target: null, turnT: 0, carry: false, carryT: 0 };
  let ball = null;          // {x, y, vx, vy, a}
  let bone = null;          // {x, y, vy, left: 3..0}
  let fx = [];
  let page = 'play', drag = null, down = null, clock = 0, blinkAt = 2;

  function set(state, dur) { dog.state = state; dog.t = 0; dog.until = dur; }
  function face(dir) { if (dir !== dog.face) { dog.turnT = .16; dog.face = dir; } dog.dir = dir; }
  function walkTo(x, run = false) { dog.target = Math.max(16 * U, Math.min(W - 16 * U, x)); face(dog.target > dog.x ? 1 : -1); set(run ? 'run' : 'walk', 12); }
  function think() {
    if (night() && Math.random() < .85) return set(dog.state === 'sleep' || dog.state === 'yawn' ? 'sleep' : 'yawn', dog.state === 'sleep' || dog.state === 'yawn' ? 10 : 1.4);
    const r = Math.random(), hungry = P.hunger <= 1;
    if (hungry && r < .3) { fx.push({ k: 'q', x: dog.x + 8, y: GROUND - 50 * U, t: 0, life: 1.8 }); return set('idle', 2.4); }
    if (r < .42) return walkTo(span());
    if (r < .52) return set('sniff', 2);
    if (r < .64) return set('idle', 2.2);
    if (r < .62 && sp.jump0) return set('jump', .6);
    if (r < .66 && sp.wag0) return set('wag', 1.8);
    if (r < .69 && sp.yawn) return set('yawn', 1.4);
    if (r < .72) return set('look', 1.6);
    if (r < .78) return set('back', 1.6);
    if (r < .9 && !hungry) return walkTo(span(), true);
    set('happy', 1.4);
  }
  set('idle', 1.5);

  // ---------- input ----------
  const toLcd = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
  const box = () => { const f = sp[frame()]; return [dog.x - f[0].length / 2, GROUND - f.length - dog.y, f[0].length, f.length]; };
  const onDog = (x, y) => { const [bx, by, bw, bh] = box(); return x > bx - 2 && x < bx + bw + 2 && y > by - 2 && y < by + bh + 2; };
  cv.addEventListener('pointerdown', e => {
    const [x, y] = toLcd(e); down = [x, y];
    if (page === 'play' && onDog(x, y)) { drag = { dx: x - dog.x, moved: false }; cv.setPointerCapture(e.pointerId); }
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) return;
    const [x, y] = toLcd(e);
    if (!drag.moved && Math.hypot(x - down[0], y - down[1]) > 2 * U) { drag.moved = true; dropBall(); dog.target = null; set('held', 99); ui.sfx('tap'); ui.say('held'); }
    if (drag.moved) { const hh = sp.held0.length; dog.x = Math.max(14 * U, Math.min(W - 14 * U, x - drag.dx * .3)); dog.y = Math.max(0, Math.min(GROUND - hh, GROUND - y - hh + 3)); }
  });
  cv.addEventListener('pointerup', e => {
    const [x, y] = toLcd(e);
    if (drag && drag.moved) { drag = null; dog.vy = 0; set('fall', 99); return; }
    drag = null;
    if (page === 'status') { page = 'play'; return; }
    if (onDog(x, y)) {
      if (dog.state === 'sleep') { set('idle', 1.5); ui.say('wake'); return; }
      dog.target = null; if (sp.jump0 && Math.random() < .5) { set('jump', .6); } else { set('happy', 1.6); dog.face = -1; }
      if (Math.random() < .35) { P.happy = Math.min(4, P.happy + 1); save(); }
      bond('pet', 1, 5);
      hearts(3); ui.sfx('ok'); ui.say('pet');
    } else if (dog.state !== 'sleep' && dog.state !== 'eat') walkTo(x);
  });
  function hearts(n) { const [, by] = box(); for (let i = 0; i < n; i++) fx.push({ k: 'heart', x: dog.x - 13 * U + i * 9 * U, y: by - 4, t: -i * .18, life: 1.3 }); }
  function dropBall() { if (dog.carry && ball) { dog.carry = false; ball.vx = dog.face * 10 * U; ball.vy = -8 * U; ball.y = GROUND - 12 * U; } }

  // ---------- growing up: the screen flashes, the new body appears ----------
  async function grow(next) {
    await new Promise(r => setTimeout(r, 600));   // let the page settle first when it happens on opening
    flash = 1.6; ui.sfx('done');
    await new Promise(r => setTimeout(r, 900));
    await loadSet(next); set('happy', 2.4); dog.face = -1;
    ui.grow && ui.grow(next);
  }

  // ---------- buttons ----------
  const api = {
    feed() {
      if (bone) return;
      if (food() <= 0) { ui.say('nofood'); ui.sfx('bad'); return; }
      S.petUsed[today()] = (S.petUsed[today()] || 0) + 1; save();
      dropBall(); ball = null;
      bone = { x: W * (.18 + Math.random() * .64), y: 6 * U, vy: 0, left: 3 }; page = 'play'; ui.sfx('tap');
    },
    play() {
      page = 'play';
      if (ball) { dropBall(); ball.n = 0; ball.vx = (ball.x < W / 2 ? 1 : -1) * 26 * U; ball.vy = -30 * U; ui.sfx('tap'); return; }
      const left = dog.x < W / 2;
      ball = { x: left ? W * .83 : W * .17, y: 8 * U, vx: (left ? -1 : 1) * 18 * U, vy: 0, a: 0 }; ui.sfx('tap');
    },
    status() { page = page === 'status' ? 'play' : 'status'; ui.sfx('toggle'); },
    food, sources, level, bond: () => P.bond || 0, stage: () => stage, species: SPC,
  };

  // ---------- frames ----------
  function frame() {
    const s = dog.state;
    if (dog.turnT > 0 && (s === 'walk' || s === 'run')) return 'front';
    if (s === 'walk') return 'walk' + (Math.floor(clock * (V2 ? 8 : 10)) % NW);
    if (s === 'run') return 'run' + (Math.floor(clock * (V2 ? 14 : 15)) % NR);
    if (s === 'held') return V2 ? 'held' + (Math.floor(clock * 5) % NH) : 'held' + [0, 1, 0, 2][Math.floor(clock * 3.2) % 4];
    if (s === 'fall') return 'held0';
    if (s === 'eat') return V2 ? 'eat' + (Math.floor(dog.t * 5) % NE) : dog.t < .25 ? 'bend' : 'eat' + (Math.floor(dog.t * 5) % 2);
    // v2: the generated head-down frames looked split in half; stand sideways and wag instead
    if (s === 'sniff') return V2 ? (sp.wag0 ? 'wag' + (Math.floor(dog.t * 3) % 2) : 'side') : dog.t < .3 || dog.t > dog.until - .3 ? 'bend' : 'eat' + (Math.floor(dog.t * 2) % 2);
    if (s === 'sleep') return 'sleep' + (Math.floor(clock / 1.1) % 2);
    if (s === 'jump') return 'jump' + Math.min(4, Math.floor(dog.t * 9));
    if (s === 'look') return 'look';
    if (s === 'wag') return sp.wag0 ? 'wag' + (Math.floor(clock * 7) % 2) : 'side';
    if (s === 'yawn') return sp.yawn ? (dog.t > .25 && dog.t < dog.until - .25 ? 'yawn' : 'blink') : 'blink';
    if (s === 'back') return 'back';
    if (s === 'happy') return NJ > 1 ? 'happy' + (Math.floor(clock * 6) % NJ) : 'happy';
    return clock > blinkAt - .14 && clock < blinkAt ? 'blink' : 'front';
  }
  const sideFrame = n => (V2 ? /^(walk|run|look|bend|side|sniff|wag|jump)/ : /^(walk|run|eat|look|bend|side)/).test(n);

  // ---------- simulation ----------
  function step(dt) {
    clock += dt; dog.t += dt; dog.turnT = Math.max(0, dog.turnT - dt);
    if (clock > blinkAt) blinkAt = clock + 2.5 + Math.random() * 3;
    const s = dog.state, busy = ['eat', 'held', 'fall', 'sleep'].includes(s);
    if (bone) {
      bone.vy += 70 * U * dt; bone.y = Math.min(GROUND - 5 * U, bone.y + bone.vy * dt);
      if (bone.y >= GROUND - 5 * U && !busy && dog.target == null) walkTo(bone.x + (bone.x > dog.x ? -14 : 14) * U);
    }
    if (ball && !dog.carry) {
      ball.vy += 80 * U * dt; ball.y += ball.vy * dt; ball.x += ball.vx * dt; ball.a += ball.vx * dt / (5 * U);
      if (ball.y > GROUND - BREST) { ball.y = GROUND - BREST; ball.vy = Math.abs(ball.vy) > 12 * U ? -ball.vy * .55 : 0; ball.vx *= .97; }
      if (ball.x < 6 * U || ball.x > W - 6 * U) { ball.vx *= -.8; ball.x = Math.max(6 * U, Math.min(W - 6 * U, ball.x)); }
      if (Math.abs(ball.vx) < .5 * U) ball.vx = 0;
      if (!busy && !bone && dog.target == null && ballDown() && (ball.n || 0) < 6) walkTo(ball.x + (ball.x > dog.x ? -BOFF : BOFF), true);
    }
    if (s === 'held') return;
    if (s === 'fall') { dog.vy -= 110 * U * dt; dog.y += dog.vy * dt; if (dog.y <= 0) { dog.y = 0; set('happy', .9); ui.sfx('flip'); } return; }
    if (s === 'walk' || s === 'run') {
      const v = (s === 'run' ? 26 : 11) * U * (P.hunger <= 1 ? .65 : 1);
      if (dog.turnT <= 0) dog.x += dog.dir * v * dt;
      if (dog.target != null && Math.abs(dog.target - dog.x) < 1.5 * U) {
        dog.target = null;
        if (bone && bone.y >= GROUND - 5 * U && Math.abs(bone.x - dog.x) < 18 * U) { face(bone.x > dog.x ? 1 : -1); dog.turnT = 0; set('eat', 3.2); }
        else if (ball && !dog.carry && Math.abs(ball.x - dog.x) < BREACH && ballDown()) {
          ball.n = (ball.n || 0) + 1;   // after a few rounds it gets tired and leaves the ball; B throws it again
          face(ball.x > dog.x ? 1 : -1);
          if (Math.abs(ball.vx) < 3 * U && Math.random() < .6) { dog.carry = true; dog.carryT = 2.5 + Math.random() * 2; ui.sfx('tap'); walkTo(span()); }
          else { ball.vx = dog.face * (18 + Math.random() * 14) * U; ball.vy = -26 * U; ui.sfx('tap'); if (Math.random() < .4) { P.happy = Math.min(4, P.happy + 1); save(); } bond('play', 1, 4); set('idle', .4); }
        } else if (dog.carry) { dropBall(); set('happy', 1.2); hearts(2); }
        else set('idle', 1.2);
      }
      if (dog.x < 16 * U || dog.x > W - 16 * U) { dog.x = Math.max(16 * U, Math.min(W - 16 * U, dog.x)); dog.target = null; face(-dog.dir); if (dog.carry) { dropBall(); set('happy', 1.2); hearts(2); } }
      if (dog.carry) { dog.carryT -= dt; if (dog.carryT <= 0) { dog.target = null; dropBall(); set('happy', 1.2); hearts(2); } }
    }
    if (s === 'eat' && bone) {
      bone.left = Math.max(0, 3 - Math.floor(dog.t / .8));
      if (Math.random() < dt * 5) if (!V2) fx.push({ k: 'crumb', x: bone.x + (Math.random() - .5) * 8, y: GROUND - 6, t: 0, life: .4 });
      if (bone.left === 0) { bone = null; P.hunger = Math.min(4, P.hunger + 1); P.at = Date.now(); save(); bond('feed', 3, 3); set('happy', 1.8); dog.face = -1; hearts(3); ui.say('eat'); ui.sfx('ok'); }
    }
    if (s === 'sleep' && Math.random() < dt * .8) fx.push({ k: 'z', x: dog.x + 14 * U, y: GROUND - 30 * U, t: 0, life: 2.4 });
    if (s === 'happy' && !V2 && Math.random() < dt * 3) fx.push({ k: 'spark', x: dog.x + (Math.random() < .5 ? -24 : 20), y: GROUND - 44, t: 0, life: .45 });
    if (dog.t > dog.until && dog.target == null && !dog.carry) think();
  }

  // ---------- drawing ----------
  const put = (x, y, v) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H && v) buf[y * W + x] = Math.max(buf[y * W + x], v); };
  const val = (f, j, i) => typeof f[j] === 'string' ? '.123'.indexOf(f[j][i]) : f[j][i];
  const blit = (f, x, y, flip = false, cut = 0) => { const h = f.length, w = f[0].length; for (let j = 0; j < h; j++) for (let i = cut; i < w; i++) put(x + (flip ? w - 1 - i : i), y + j, val(f, j, i)); };
  const text = (s, x, y, v = 3) => { for (const ch of s.toUpperCase()) { const g = F[ch] || F[' ']; for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === '1') put(x + i, y + j, v); x += 4; } };
  // the ball is solid: it overwrites whatever is behind it, so nothing shows through
  const own = (x, y, v) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) buf[y * W + x] = v; };
  function volleyball(cx, cy, a) {
    const R = 5.6, c = Math.cos(a), s = Math.sin(a);
    for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) {
      const d = Math.hypot(x, y); if (d > R) continue;
      if (d > R - 1.15) { own(cx + x, cy + y, 3); continue; }
      const u = x * c - y * s, v = x * s + y * c;
      const seam = Math.abs(u) < .5 || Math.abs(v - (u * u * .2 - 1.6)) < .55 || Math.abs(v + (u * u * .2 - 1.6)) < .55;
      own(cx + x, cy + y, seam ? 3 : (x - y > 4 ? 2 : 1));
    }
  }
  function draw() {
    buf.fill(0);
    if (page === 'status' && H < 76) {
      text('FOOD', 2, 3); for (let i = 0; i < 4; i++) blit(i < P.hunger ? SPR.heartS : SPR.heartSE, 22 + i * 6, 3);
      text('JOY', 2, 11); for (let i = 0; i < 4; i++) blit(i < P.happy ? SPR.heartS : SPR.heartSE, 22 + i * 6, 11);
      const L = dayLog();
      text('BONE ' + food() + '/' + earned(), 2, 20);
      text('BOND LV' + level(), 2, 29); const lv = level(), a = LV[lv - 1], b = LV[lv] || a + 1, f = Math.round(Math.min(1, ((P.bond || 0) - a) / (b - a)) * 40);
      for (let x = 0; x < 40; x++) { put(2 + x, 37, x < f ? 3 : 1); put(2 + x, 38, x < f ? 3 : 1); }
      text('WORD ' + (L.n + L.r), 2, 44);
    } else if (page === 'status') {
      text('MOJI', 4, 4); text(night() ? 'ZZZ' : P.hunger <= 1 ? 'HUNGRY' : 'HAPPY', 84, 4, 2);
      text('FOOD', 4, 17); for (let i = 0; i < 4; i++) blit(i < P.hunger ? SPR.heart : SPR.heartE, 30 + i * 10, 16);
      text('JOY', 4, 29); for (let i = 0; i < 4; i++) blit(i < P.happy ? SPR.heart : SPR.heartE, 30 + i * 10, 28);
      const L = dayLog();
      text('WORDS ' + (L.n + L.r), 4, 44); text('BONES ' + food(), 4, 54); text('BOND LV' + level(), 60, 44);
      text('5 WORDS 1 BONE', 4, 66, 2);
    } else {
      for (let x = 0; x < W; x += 2) put(x, GROUND + 1, 1);
      for (let i = 0; i < 4; i++) blit(i < P.hunger ? SPR.heartS : SPR.heartSE, 2 + i * 6, 2);
      blit(SPR.boneS, W - 18, 2); text(String(food()), W - 11, 1, 3);
      if (bone && !(V2 && dog.state === 'eat')) blit(BONE, Math.round(bone.x - BONE[0].length / 2), Math.round(bone.y - 2), false, V2 ? 0 : (3 - bone.left) * 4);   // v2 frames carry the bone in the mouth
      const n = frame(), f = sp[n];
      const bob = dog.state === 'happy' && !V2 ? Math.round(Math.abs(Math.sin(clock * 7)) * 3) : dog.state === 'held' && V2 ? 0 : dog.state === 'held' ? Math.round((Math.sin(clock * 6.4) + 1) * .6) : 0;
      const sway = dog.state === 'held' && !V2 ? Math.round(Math.sin(clock * 3.2) * 1.4) : 0;
      const flip = sideFrame(n) && dog.face > 0;
      const x0 = Math.round(dog.x - f[0].length / 2) + sway, y0 = Math.round(GROUND - f.length - dog.y) - bob;
      blit(f, x0, y0, flip);
      if (ball) {
        if (dog.carry) { ball.x = sideFrame(n) ? (flip ? x0 + f[0].length + 3 * U : x0 - 3 * U) : dog.x + 10 * U; ball.y = y0 + 22 * U; }
        if (BALL) { const b = BALL[((Math.floor(ball.a * 2) % 4) + 4) % 4]; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if (b[j][i]) own(Math.round(ball.x) - 4 + i, Math.round(ball.y) - 4 + j, b[j][i]); }
        else volleyball(Math.round(ball.x), Math.round(ball.y), ball.a);
      }
      fx = fx.filter(m => (m.t += 1 / 60) < m.life);
      for (const m of fx) {
        if (m.t < 0) continue;
        if (m.k === 'q') { text('?', m.x, m.y); continue; }
        const rise = m.k === 'z' ? m.t * 7 : m.k === 'heart' ? m.t * 10 : 0;
        blit(SPR[m.k], Math.round(m.x + (m.k === 'z' ? m.t * 3 : 0)), Math.round(m.y - rise));
      }
    }
    if (flash > 0) { flash -= 1 / 60; if (Math.floor(flash * 8) % 2) for (let i = 0; i < W * H; i++) buf[i] = buf[i] ? 0 : (Math.random() < .5 ? 1 : 0); }
    const r = cv.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const cell = cw / W, gap = Math.max(1, cell * .14);
    ctx.fillStyle = LCD.bg; ctx.fillRect(0, 0, cw, ch);
    for (let i = 0; i < W * H; i++) {
      ghost[i] = Math.max(buf[i], ghost[i] * .6);
      const g = ghost[i];
      if (g < .35) ctx.fillStyle = LCD.off;
      else { const lo = Math.floor(g), hi = Math.min(3, lo + 1); ctx.fillStyle = mix(LCD.ink[lo] || LCD.off, LCD.ink[hi] || LCD.off, g - lo); }
      ctx.fillRect((i % W) * cell + gap / 2, Math.floor(i / W) * cell + gap / 2, cell - gap, cell - gap);
    }
  }
  const cache = new Map();
  function mix(a, b, k) {
    k = Math.round(k * 4) / 4; const key = a + b + k; if (cache.has(key)) return cache.get(key);
    const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
    const c = `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * k)).join(',')})`; cache.set(key, c); return c;
  }

  let raf = 0, last = performance.now();
  const loop = now => { const dt = Math.min(.05, (now - last) / 1000); last = now; step(dt); draw(); raf = requestAnimationFrame(loop); };
  raf = requestAnimationFrame(loop);
  api.stop = () => cancelAnimationFrame(raf);
  return api;
}
