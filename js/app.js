import { S, save, today, dayLog, exportData, importData } from './store.js';
import { mountPet, petRecord, activeSpecies, SPECIES } from './pet.js';
import { AiView } from './ai.js';
import { DB, loadData, item, counts, buildToday, buildTriage, grade, triage, addToDeck, streak, vocabPct, plan, examDates, isTricky, isAutoTricky, trickyKeys, known, nextFresh } from './srs.js';
import { on, trigger, type, decode, printIn, toast, feedback, click, haptic, play, loadSfx, sfxChoice, SFX_DEFAULT } from './fx.js';

const VERSION = 'v0.7.0';   // set by tools/deploy.ps1 on every release
const $screen = document.getElementById('screen');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n, w = 2) => String(n).padStart(w, '0');
// Chinese gloss after an English label: run today [今日任务]
const Z = t => ` <span class="g zh zt">[${t}]</span>`;
function applyZh() { document.documentElement.classList.toggle('nozh', !S.settings.showZh); }
const clean = w => String(w).replace(/[（(][^)）]*[)）]/g, '').replace(/[〜～\s]/g, '').split(/[;；・\/]/)[0];

// font size so a word fits on one line: full-width chars are ~1em wide
function fit(w, max = 52, min = 22) {
  const room = Math.min(window.innerWidth, 520) - 2 * 18 - 12;
  const len = [...String(w)].reduce((n, ch) => n + (ch.charCodeAt(0) < 0x2000 ? 0.55 : 1), 0);
  return Math.max(min, Math.min(max, Math.floor(room / (Math.max(len, 1) * 1.04))));
}

let keys = {};          // current screen's keyboard map
let cleanup = null;     // current screen's teardown

function render(html, keymap = {}, after) {
  if (cleanup) { cleanup(); cleanup = null; }
  $screen.innerHTML = html;
  printIn($screen);
  keys = keymap;
  $screen.querySelectorAll('[data-a]').forEach(el => {
    const fn = keymap[el.dataset.a];
    if (fn) on(el, fn);
  });
  after && after();
  window.scrollTo(0, 0);
}
function el(a) { return $screen.querySelector(`[data-a="${a}"]`); }

document.addEventListener('keydown', e => {
  if (e.target.matches && e.target.matches('textarea,input')) { if (e.key === 'Escape') e.target.blur(); return; }
  const k = e.key === ' ' ? 'space' : e.key === 'Enter' ? 'enter' : e.key === 'Escape' ? 'esc' : e.key === 'ArrowLeft' ? 'left' : e.key === 'ArrowRight' ? 'right' : e.key.toLowerCase();
  const target = $screen.querySelector(`[data-key~="${k}"]`);
  if (target) { e.preventDefault(); trigger(target); }
});

// ---------- speech ----------
let jaVoice = null;
function pickVoice() {
  const vs = speechSynthesis.getVoices().filter(v => v.lang && v.lang.startsWith('ja'));
  jaVoice = vs.find(v => /Kyoko|O-Ren|Otoya|Hattori/.test(v.name)) || vs[0] || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function say(text) {
  if (!('speechSynthesis' in window)) { toast('no tts [不支持语音]'); return; }
  if (!jaVoice) pickVoice();
  if (!jaVoice) { toast('no ja voice [这台设备没有日语语音]'); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP'; if (jaVoice) u.voice = jaVoice; u.rate = 0.95;
  speechSynthesis.speak(u);
}
const live = q => window.open('https://search.yahoo.co.jp/realtime/search?p=' + encodeURIComponent(q), '_blank');
const xsearch = q => window.open('https://x.com/search?f=live&q=' + encodeURIComponent(q), '_blank');

// ---------- home ----------
function heat() {
  const d = today(); let s = '';
  for (let i = 13; i >= 0; i--) {
    const l = S.log[d - i]; const v = l ? l.n + l.r + l.t : 0;
    const ch = v === 0 ? '·' : v < 20 ? '░' : v < 60 ? '▒' : '▓';
    s += i === 0 ? `<span class="${v ? 'a' : 'g'}">${ch}</span>` : v ? ch : `<span class="g">${ch}</span>`;
  }
  return s;
}
// labels: english first, then the chinese in dim brackets — "run today [今日任务]". [z] shows or hides the chinese.
const CLEAN = () => false;
function L(en, zh) { return `${en}${Z(zh)}`; }
function T(en, zh) { return `${en} [${zh}]`; }       // plain text (toasts strip the brackets when chinese is off)
// a chinese label in terminal brackets: [今日任务] — dim brackets, bright text (english stays bare, like a command)
function B(en, zh) { return L(en, zh); }

function lastWords() {
  return Object.entries(S.cards).filter(([k, c]) => c.s === 'rev' && k.startsWith('n2:'))
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 2)
    .map(([k]) => item(k)).filter(Boolean);
}
// ---------- home prompt: deletes itself now and then and types a small line ----------
const MOTD = [
  'one word at a time', 'you came back. nice.', 'coffee first, kanji later', 'small steps still count',
  'hello, future N2 holder', 'brain.exe is loading...', 'loading motivation... 99%', 'error 404: excuse not found',
  'sudo study --now', 'git commit -m "15 new words"', 'ping tokyo... 12ms', 'you look smart today',
  'drink some water :)', 'one more card? just one.', 'mistakes are just data', 'i believe in you',
  'your brain is a sponge', 'no rush. we have time.', 'the cat says: study.', 'tiny progress is progress',
  'today you, tomorrow N2', 'zzz... oh, you are here!', 'remember to breathe', 'kanji 1 : you 2',
  'slow is fine. stop is not.', 'you vs. yesterday you', 'forgot it? retry. no shame.', 'がんばって!',
  'hello world. こんにちは世界.', 'keep going, you are close', 'words are tiny keys', 'nice streak. keep it.',
  // dajare: short japanese puns
  'ふとんが ふっとんだ [被子飞走了]', 'アルミ缶の 上にある みかん [铝罐上的橘子]', 'イクラは いくら？ [鲑鱼子多少钱？]',
  '内容が ないよう [没有内容]', '電話に でんわ [不接电话]', 'カエルが かえる [青蛙回家]', 'パンダの パンだ [熊猫的面包]',
  'トイレに 行っといれ [快去厕所]', 'ダジャレを 言うのは 誰じゃ [谁在讲冷笑话]', 'コーディネートは こうでねえと [搭配就得这样]',
  '猫が 寝転んだ [猫躺下了]', 'レモンの いれもん [装柠檬的容器]',
];
function motdLines(status) {
  const h = new Date().getHours();
  const extra = h >= 5 && h < 10 ? ['good morning. ohayo!', 'early bird gets the kanji']
    : h >= 22 || h < 4 ? ['late night? sleep soon', 'night owl mode: on'] : h >= 11 && h < 14 ? ['lunch break study? nice'] : [];
  if (status === 'done for today') extra.push('all done. go have fun!', 'otsukare! well done.', 'see you tomorrow');
  return [...MOTD, ...extra];
}
function motd(status) {
  const el = document.getElementById('motd'), cur = document.getElementById('motd-cur');
  if (!el) return () => {};
  let stop = false, t = null, bag = [], round = 0;
  const wait = ms => new Promise(r => { t = setTimeout(r, ms); });
  const next = () => {
    if (++round % 4 === 0) return status;                 // come back to the real prompt now and then
    if (!bag.length) bag = motdLines(status).sort(() => Math.random() - 0.5);
    return bag.pop();
  };
  const KEYS = 'asdfghjklqwertyuiop';
  (async () => {
    await wait(5000 + Math.random() * 5000);
    while (!stop) {
      if (document.hidden) { await wait(1000); continue; }
      cur.classList.add('typing');
      // delete: a quick burst of backspaces
      while (!stop && el.textContent.length) { el.textContent = el.textContent.slice(0, -1); await wait(22 + Math.random() * 18); }
      await wait(260 + Math.random() * 240);
      // type, with an occasional typo that gets fixed
      const line = next();
      for (const ch of line) {
        if (stop) return;
        if (Math.random() < 0.04 && /[a-z]/.test(ch)) {
          el.textContent += KEYS[Math.floor(Math.random() * KEYS.length)]; await wait(120 + Math.random() * 80);
          el.textContent = el.textContent.slice(0, -1); await wait(90);
        }
        el.textContent += ch;
        await wait(ch === ' ' ? 90 + Math.random() * 60 : 45 + Math.random() * 70);
      }
      cur.classList.remove('typing');
      await wait(7000 + Math.random() * 8000);
    }
  })();
  return () => { stop = true; clearTimeout(t); };
}

function home() {
  const c = counts(), D = dayLog(), st = S.settings;
  const dt = new Date(); const date = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  const todayN = c.reviewLeft + c.newLeft;
  const last = lastWords();
  const pct = vocabPct();
  if (!S.prog || S.prog.d !== today()) { S.prog = { d: today(), base: pct }; save(); }
  const gain = pct - S.prog.base;
  const N = 24, f = Math.round(pct / 100 * N);
  const bar = `<span class="a">${'▓'.repeat(f)}</span><span class="g">${'░'.repeat(N - f)}</span>`;
  const P = plan();
  const zh = S.settings.showZh;
  const planLine = P.onTrack
    ? `<span class="a">✓</span> ${zh ? `<span class="zh">每天 ${P.per} 个，${P.finish.slice(5)} 学完，留 ${P.spare} 天复习</span>` : `on track · done ${P.finish.slice(5)} · ${P.spare}d to review`}`
    : `<span class="w">!</span> ${zh ? `<span class="zh">每天 ${P.per} 个来不及，至少要 ${P.need} 个</span>` : `behind · need ${P.need}/day`}`;
  const tk = trickyKeys().length;
  render(`
  <div class="top ln"><span>kotoba ${VERSION} · ${date.slice(5)}</span><span><span class="k" data-a="zh" data-key="z" data-sfx="toggle">[z] zh:${zh ? '<span class="a">on</span>' : 'off'}</span>&nbsp;&nbsp;<span class="k" data-a="cfg" data-key="o">[o] ${B('config', '设置')}</span></span></div>
  <div class="scroll">
    <div class="mt">
      <div class="ln"><span class="g">-</span> load n2.db <span class="g">....</span> ok${Z('载入词库')}</div>
      <div class="ln"><span class="g">-</span> words <span class="w">${DB.n2.length}</span>${Z('总词数')}</div>
      <div class="ln"><span class="g">-</span> seen <span class="w">${c.seen}</span>${Z('已学')} <span class="g">·</span> mature <span class="w">${c.mature}</span>${Z('熟练')}</div>
      <div class="ln"><span class="g">-</span> streak <span class="w">${streak()}d</span>${Z('连续天数')}</div>
      <div class="ln"><span class="g">-</span> n2 <span class="a">${P.days}</span> days left${Z(`N2 还有 ${P.days} 天`)}</div>
    </div>
    <div class="mt ln k fold-h" data-a="fold" data-key="i" data-sfx="toggle"><span class="g" id="fold-s">${S.settings.homeOpen ? '[-]' : '[+]'}</span> ${L('status', '状态')} <span class="g">·</span> n2 <span class="w">${pct.toFixed(1)}%</span> <span class="g">·</span> new <span class="w">${D.n}</span><span class="g">/${st.newPerDay}</span> <span class="g">·</span> rev <span class="w">${D.r}</span><span class="g">/${st.reviewMax}</span><span class="fold-tip" id="fold-a">${S.settings.homeOpen ? '▴' : '▾'}</span></div>
    <div class="fold${S.settings.homeOpen ? ' open' : ''}" id="fold">
    ${P.onTrack ? `
    <div class="ln">done in <span class="w">${P.toFinish}d</span> <span class="g">· ${P.finish.slice(5)}</span>${Z(`还要 ${P.toFinish} 天学完`)}</div>
    <div class="ln">then <span class="a">${P.spare}d</span> to review${Z(`之后 ${P.spare} 天用来复习`)}</div>` : `
    <div class="ln"><span class="w">${P.toFinish}d</span> at ${P.per}/day · too late${Z(`按每天 ${P.per} 个考前学不完`)}</div>
    <div class="ln">try <span class="a">${Math.ceil(P.need / 5) * 5}/day</span>${Z(`建议每天 ${Math.ceil(P.need / 5) * 5} 个`)}</div>`}
    </div>
    <div class="menu mt2">
      <div class="mi ln sel" data-a="run" data-key="enter space"><span class="car"></span><span>${B('run today', '今日任务')}</span><span class="badge ${todayN ? 'w' : 'g'}">${todayN}</span><span class="sp"></span><span class="key">[↵]</span></div>
      <div class="mi ln" data-a="slang" data-key="s"><span class="car"></span><span>${B('slang', '流行语')}</span><span class="badge g">${DB.slang.length}</span><span class="sp"></span><span class="key">[s]</span></div>
      <div class="mi ln" data-a="moji" data-key="j"><span class="car"></span><span>${B('moji', '宠物')}</span><span class="mp-track"><span class="mp" id="mp"><span class="mp-f"> (･ω･) </span><span class="mp-z">z</span></span></span><span class="key">[j]</span></div>
      <div class="mi ln" data-a="mk" data-key="m"><span class="car"></span><span>${B('tricky', '易错词')}</span><span class="badge ${tk ? 'w' : 'g'}">${tk}</span><span class="sp"></span><span class="key">[m]</span></div>
    </div>
  </div>
  <div class="ln motd"><span class="p">&gt;</span> <span id="motd">${todayN ? 'run today' : 'done for today'}</span><span class="cur" id="motd-cur"></span></div>
  `, {
    run: () => { const q = buildToday(); q.length ? todayScreen(q) : toast('今天的任务完成了'); },
    slang: () => slangScreen(),
    mk: () => markedScreen(),
    moji: () => mojiScreen(),
    cfg: () => configScreen(),
    log: () => logScreen(),
    zh: () => { S.settings.showZh = !S.settings.showZh; save(); applyZh(); home(); },
    fold: () => {
      S.settings.homeOpen = !S.settings.homeOpen; save();
      document.getElementById('fold').classList.toggle('open', S.settings.homeOpen);
      document.getElementById('fold-s').textContent = S.settings.homeOpen ? '[-]' : '[+]';
      document.getElementById('fold-a').textContent = S.settings.homeOpen ? '▴' : '▾';
    },
  }, () => { const a = motd(todayN ? 'run today' : 'done for today'), b = homePet(document.getElementById('mp')); cleanup = () => { a && a(); b(); }; });
}

// ---------- the little pet on the home menu: a kaomoji that lives in the moji row ----------
// Every face is drawn in one font (DotGothic) from the same parts: ( eye mouth eye ), so it never
// changes size. It sits in a fixed-width box, centred, and moves only by sliding that box.
// Most of the time it rests; now and then it strolls a short way, looks around or waves.
// every face = [left arm][ ( eye ω eye ) ][right arm], all half-width parts, so the brackets never move
const FACE = {
  rest: ' (･ω･) ', blink: ' (-ω-) ', happy: ' (^ω^) ', hungry: ' (;ω;) ', sleep: ' (-ω-) ',
  walkR: [' (･ω･)/', ' (･ω･) '], walkL: ['\\(･ω･) ', ' (･ω･) '],
  look: [' (･ω･)?', ' (･ω･) '], wave: [' (･ω･)ﾉ', ' (･ω･)/'],
};
function homePet(el) {
  if (!el) return () => {};
  const track = el.parentElement, face = el.firstElementChild, zz = el.lastElementChild, m = mood();
  const SPEED = 9;                                   // px per second: a stroll, not a dash
  let x = 0, st = 'rest', t = 0, until = 3, target = 0, blinkAt = 2.5, last = performance.now(), raf = 0, clock = 0;
  const maxX = () => Math.max(0, track.clientWidth - el.offsetWidth);
  x = 0;                                            // starts right after "moji [宠物]"
  function next() {
    t = 0;
    if (m.id === 'sleepy') { st = 'sleep'; until = 9; return; }
    const r = Math.random(), hungry = m.id === 'hungry';
    if (r < (hungry ? .55 : .35)) { st = 'rest'; until = 1.5 + Math.random() * 2; return; }
    if (r < (hungry ? .85 : .75)) {
      const span = maxX(), dist = span * (.2 + Math.random() * .25) * (Math.random() < .5 ? -1 : 1);
      target = Math.max(0, Math.min(span, x + (x + dist < 0 || x + dist > span ? -dist : dist)));
      st = 'walk'; until = 30; return;
    }
    if (r < .88) { st = 'look'; until = 2.1; return; }
    if (r < .96 || hungry) { st = 'wave'; until = 1.8; return; }
    st = 'happy'; until = 1.6;
  }
  function tick(now) {
    const dt = Math.min(.1, (now - last) / 1000); last = now; t += dt; clock += dt;
    let f = m.id === 'hungry' ? FACE.hungry : FACE.rest, y = 0;
    if (st === 'walk') {
      const d = target - x, stepPx = SPEED * dt;
      f = (d > 0 ? FACE.walkR : FACE.walkL)[Math.floor(clock * 2.5) % 2];
      if (Math.abs(d) <= stepPx) { x = target; next(); } else x += Math.sign(d) * stepPx;
      y = Math.floor(clock * 2.5) % 2 ? -1 : 0;          // a small step bob
    } else if (st === 'look') f = FACE.look[Math.floor(t / .7) % 2];
    else if (st === 'wave') f = FACE.wave[Math.floor(t / .35) % 2];
    else if (st === 'happy') { f = FACE.happy; y = -Math.round(Math.abs(Math.sin(t * 6)) * 2); }
    else if (st === 'sleep') f = FACE.sleep;
    else if (clock > blinkAt) { f = FACE.blink; if (clock > blinkAt + .15) blinkAt = clock + 3 + Math.random() * 3; }
    if (face.textContent !== f) face.textContent = f;
    zz.style.opacity = st === 'sleep' ? 1 : 0;
    el.style.transform = `translate(${Math.round(x)}px,${y}px)`;
    if (st !== 'walk' && t > until) next();
    raf = requestAnimationFrame(tick);
  }
  next(); if (st === 'rest') until = 1;             // the home screen is seen briefly: start doing something soon
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

// ---------- today: look over the list first, then study or test ----------
function todayScreen(q) {
  const clean = CLEAN();
  const news = () => q.filter(e => e.isNew).map(e => [e, item(e.key)]).filter(([, w]) => w);
  const revs = () => q.filter(e => !e.isNew).map(e => [e, item(e.key)]).filter(([, w]) => w);
  const sess = S.sess && S.sess.d === today() && S.sess.done ? S.sess : null;
  const row = (w, i) => {
    const read = w.r && w.r !== w.w ? `<span class="g">${esc(w.r)}</span>` : '';
    return `<div class="tl ln"><span class="tl-n g">${pad(i + 1)}</span><div class="tl-b">
      <div><span class="w tl-w">${esc(w.w)}</span> ${read}</div>
      <div class="tl-zh zh">${esc(w.zh || '')}</div>${w.en ? `<div class="tl-en">${esc(w.en)}</div>` : ''}</div></div>`;
  };
  let showRev = false;
  const draw = () => {
    const N = news(), R = revs();
    render(`
    <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('back', '返回')}</span><span class="${clean ? 'zh' : ''}">${clean ? '今天' : './today'}</span><span>${q.length}</span></div>
    <div class="scroll">
      ${clean ? '' : `<div class="mt ln"><span class="p">&gt;</span> ${L('ls ./today', '今天的单词')}</div>`}
      <div class="${clean ? 'mt zh ' : ''}ln g">${L('new', '新词')} <span class="w">${N.length}</span> · ${L('review', '复习')} <span class="w">${R.length}</span>${sess ? ` · <span class="a">${clean ? `<span class="zh">已完成 ${sess.done}，接着上次</span>` : `resume · ${sess.done} done`}</span>${Z(`接着上次，已完成 ${sess.done}`)}` : ''}</div>
      ${N.length ? `<div class="mt ln g">// ${L('new', '新词，先看一遍')}</div>${N.map(([, w], i) => row(w, i)).join('')}` : ''}
      ${R.length ? `<div class="mt ln k g" data-a="rev" data-key="r">// ${L('review', '复习词')} ${showRev ? '[-]' : '[+]'}</div>${showRev ? R.map(([, w], i) => row(w, i)).join('') : ''}` : ''}
      <div style="height:12px"></div>
    </div>
    <div class="btrow ${N.length ? 'c2' : ''} zh">
      ${N.length ? `<div class="bt" data-a="learn" data-key="l">[l] ${clean ? '<span>逐个学习</span>' : 'learn<span class="g">逐个学习</span>'}</div>` : ''}
      <div class="bt main" data-a="test" data-key="enter space">[↵] ${clean ? '<span>开始自测</span>' : `${sess ? 'resume' : 'test'}<span>${sess ? '继续自测' : '开始自测'}</span>`}</div>
    </div>
  `, { quit: home, rev: () => { showRev = !showRev; draw(); }, learn: () => learnScreen(q, 0), test: () => session(q) });
  };
  draw();
}

// learn: go through the new words one by one with everything shown, no grading
function learnScreen(q, i = 0) {
  const words = q.filter(e => e.isNew).map(e => [e, item(e.key)]).filter(([, w]) => w);
  const cur = words[i];
  if (!cur) return todayScreen(q);
  const [e, w] = cur, clean = CLEAN();
  const ex = (w.ex || []).slice(0, 2), last = i === words.length - 1;
  const skip = () => {                               // already know it: take it out, bring in the next fresh word
    known(e.key);
    const at = q.indexOf(e); q.splice(at, 1);
    const nk = nextFresh(new Set(q.map(x => x.key)));
    if (nk) q.push({ key: nk, isNew: true, fails: 0 });
    feedback('ok'); toast(T('known · skipped', '已掌握，换下一个'));
    learnScreen(q, Math.min(i, q.filter(x => x.isNew).length - 1));
  };
  render(`
    <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('list', '列表')}</span><span>${L('learn', '学习')}</span><span>${pad(i + 1, 3)}/${pad(words.length, 3)}</span></div>
    <div class="scroll">
      <div class="word mt" style="font-size:${fit(w.w, 40)}px">${esc(w.w)}</div>
      <div class="row"><span class="g read">${esc(w.r && w.r !== w.w ? w.r : '')}</span><span><span class="k cmd" data-a="known" data-key="k">[k] ${L('know it', '已会')}</span>&nbsp;&nbsp;<span class="k cmd" data-a="say" data-key="v">[▶ say]${Z('发音')}</span></span></div>
      <div class="zh w mt" style="font-size:18px">${esc(w.zh || '')}</div>
      ${w.en ? `<div class="tl-en">${esc(w.en)}</div>` : ''}
      ${ex.map(x => `
        <div class="mt ln">${clean ? '<span class="g zh">例句</span>' : `<span class="p">&gt;</span> ${L('cat ex.txt', '例句')}`}</div>
        <div class="ex ln sel-text">${esc(x.ja)}</div>
        <div class="g ln ${x.zh ? 'zh' : 'sm'}">${clean ? '' : '# '}${esc(x.zh || x.en)}</div>`).join('')}
      <div style="height:12px"></div>
    </div>
    <div class="btrow c2 zh">
      <div class="bt" data-a="prev" data-key="left h">[←] ${clean ? '<span>上一个</span>' : 'prev<span class="g">上一个</span>'}</div>
      <div class="bt main" data-a="next" data-key="right space enter">${last ? `[↵] ${clean ? '<span>开始自测</span>' : 'test<span>开始自测</span>'}` : `[→] ${clean ? '<span>下一个</span>' : 'next<span>下一个</span>'}`}</div>
    </div>
    <div class="bar"><i style="width:${Math.round((i + 1) / words.length * 100)}%"></i></div>
  `, { quit: () => todayScreen(q), say: () => say(w.r || w.w), known: skip, prev: () => learnScreen(q, Math.max(0, i - 1)), next: () => last ? session(q) : learnScreen(q, i + 1) });
}

// ---------- review session ----------
function session(queue, drill = false) {
  let total = queue.length, done = 0, ok = 0, t0 = 0, rt = 0;
  const started = Date.now();
  // continue today's numbering when a session is reopened (graded cards are already saved)
  const prev = !drill && S.sess && S.sess.d === today() ? S.sess : { d: today(), done: 0, ok: 0 };
  const base = prev.done, baseOk = prev.ok;
  const hist = [];                                   // snapshots for undo
  const keep = () => { if (!drill) { S.sess = { d: today(), done: base + done, ok: baseOk + ok }; save(); } };
  const snap = () => {
    const e = queue[0];
    hist.push({ key: e.key, card: S.cards[e.key] ? structuredClone(S.cards[e.key]) : null, log: structuredClone(dayLog()),
      queue: queue.map(x => ({ ...x })), done, ok, total, tricky: e.key in S.marks });
    if (hist.length > 30) hist.shift();
  };
  function undo() {
    const h = hist.pop(); if (!h) return;
    if (h.card) S.cards[h.key] = h.card; else delete S.cards[h.key];
    S.log[today()] = h.log;
    queue.length = 0; h.queue.forEach(x => queue.push(x));
    done = h.done; ok = h.ok; total = h.total; keep();
    toast(T('undo', '已撤销')); front();
  }
  function skipKnown() {
    const e = queue[0]; snap();
    known(e.key); queue.shift();
    const nk = nextFresh(new Set(queue.map(x => x.key)));   // keep today's count of new words: bring in the next one
    if (nk) queue.push({ key: nk, isNew: true, fails: 0 }); else total--;
    feedback('ok'); toast(T('known · skipped', '已掌握，换下一个'));
    front();
  }

  function bar() { const p = Math.round((base + done) / (base + total) * 100); return `<div class="bar"><i style="width:${p}%"></i></div>`; }
  const count = () => `${pad(base + done + 1, 3)}/${pad(base + total, 3)}`;

  function front() {
    if (!queue.length) return summary();
    const e = queue[0], w = item(e.key);
    if (!w) { queue.shift(); return front(); }
    e.dec = Math.random() < 0.12;   // now and then the answer is "decrypted" instead of typed
    const tag = drill ? L('drill', '练习') : e.isNew ? `<span class="a">${L('new', '新词')}</span>` : L('review', '复习');
    const meta = w.kind === 'n2' ? `#${pad(w.id, 4)} · n2` : w.kind === 'slang' ? 'slang' : 'mine';
    render(`
      <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('quit', '退出')}</span><span>${tag}</span><span>${count()}</span></div>
      <div class="stage k" data-a="flip" data-key="space enter" data-fx="load">
        <div class="g ln">${meta}${e.fails ? ` · <span class="w">${L('again', '再来一次')}</span>` : ''}</div>
        <div class="word ln" style="font-size:${fit(w.w)}px">${esc(w.w)}</div>
      </div>
      <div class="row sm"><span class="g" id="ld" data-label="${e.dec ? 'decrypt' : 'reveal'}">${L('tap to reveal', '点击翻面')}</span><span>${e.isNew && !drill ? `<span class="k cmd" data-a="known" data-key="k">[k] ${L('know it', '已会')}</span>` : ''}${hist.length ? `&nbsp;&nbsp;<span class="k cmd" data-a="undo" data-key="u">[u] ${L('undo', '撤销')}</span>` : ''}</span></div>
      ${bar()}
    `, { quit: home, flip: back, known: skipKnown, undo });
    t0 = performance.now();
  }

  function back() {
    rt = performance.now() - t0;
    const e = queue[0], w = item(e.key);
    const q = clean(w.w);
    const ex = (w.ex || []).slice(0, 2);
    render(`
      <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('quit', '退出')}</span><span>${(rt / 1000).toFixed(1)}s</span><span>${count()}</span></div>
      <div class="scroll">
        <div class="word mt" style="font-size:${fit(w.w, 34)}px">${esc(w.w)}</div>
        <div class="row"><span class="g read" id="read">${esc(w.r || '')}</span><span><span class="k cmd" data-a="mark" data-key="m" data-sfx="toggle">${markLabel(e.key)}</span>&nbsp;&nbsp;<span class="k cmd" data-a="say" data-key="v">[▶ say]${Z('发音')}</span></span></div>
        <div class="zh w mt" id="mean" style="font-size:18px"></div>
        ${w.note ? `<div class="g zh ln">${esc(w.note)}</div>` : ''}
        ${ex.map(x => `
          <div class="mt ln">${CLEAN() ? '<span class="g zh">例句</span>' : `<span class="p">&gt;</span> ${L('cat ex.txt', '例句')}`}</div>
          <div class="ex ln sel-text">${esc(x.ja)}</div>
          <div class="g ln ${x.zh ? 'zh' : 'sm'}">${CLEAN() ? '' : '# '}${esc(x.zh || x.en)}</div>`).join('')}
        ${w.src ? `<div class="mt ln g zh"># src [出处]: ${esc(w.src)}</div>` : ''}
        <div style="height:16px"></div>
      </div>
      <div class="btrow c3 zh">
        <div class="bt" data-a="g1" data-key="1" data-sfx="none">[1]<span class="g">忘了</span></div>
        <div class="bt" data-a="g2" data-key="2" data-sfx="none">[2]<span class="g">模糊</span></div>
        <div class="bt main" data-a="g3" data-key="3" data-sfx="none">[3]<span>记得</span></div>
      </div>
      ${bar()}
    `, {
      quit: home,
      say: () => say(w.kind === 'n2' && w.r && !/[～〜()]/.test(w.r) ? w.r : q),
      live: () => live(q), x: () => xsearch(q),
      mark: () => { toggleMark(e.key); el('mark').innerHTML = markLabel(e.key); },
      g1: () => answer(1), g2: () => answer(2), g3: () => answer(3),
    });
    if (e.dec) { decode(document.getElementById('mean'), w.zh || ''); if (w.r) decode(document.getElementById('read'), w.r, 380); }
    else type(document.getElementById('mean'), w.zh || '', 120);
  }

  function answer(g) {
    if (!drill) snap();
    const e = queue.shift();
    const r = drill ? { again: g === 1, ivl: 0 } : grade(e, g, rt);
    if (r.again) {
      queue.splice(Math.min(queue.length, 3 + Math.floor(Math.random() * 3)), 0, e);
      feedback('bad'); toast('again [稍后再来]');
    } else {
      done++; if (g === 3) ok++;
      feedback('ok'); toast(drill ? 'ok' : CLEAN() ? `${r.ivl} 天后复习` : `ok · +${r.ivl}d [${r.ivl} 天后复习]`);
    }
    keep(); front();
  }

  function summary() {
    const m = Math.round((Date.now() - started) / 60000);
    render(`
      <div class="top"><span>${L('session', '本轮')}</span><span>${L('exit 0', '结束')}</span></div>
      <div class="stage">
        <div class="ln"><span class="p">&gt;</span> ${L('summary', '总结')}</div>
        <div class="ln mt">cards&nbsp;&nbsp;<span class="w">${base + done}</span>${Z('张')}</div>
        <div class="ln">recall&nbsp;<span class="w">${base + done ? Math.round((baseOk + ok) / (base + done) * 100) : 0}%</span>${Z('记得率')}</div>
        <div class="ln">time&nbsp;&nbsp;&nbsp;<span class="w">${m}m</span>${Z('分钟')}</div>
        <div class="ln g mt zh"># 今天的任务完成了</div>
      </div>
      <div class="btrow"><div class="bt main" data-a="home" data-key="enter space esc"><span>[↵] ${L('home', '回首页')}</span></div></div>
    `, { home });
    feedback('done');
  }

  front();
}

// ---------- triage ----------
function triageScreen(queue) {
  const total = queue.length; let i = 0, okN = 0, missN = 0, t0 = 0, raf = 0;
  const hist = [];

  function prog() {
    const p = total ? i / total : 1, n = 10, f = Math.round(p * n);
    return `[<span class="w">${'#'.repeat(f)}</span><span class="g">${'-'.repeat(n - f)}</span>] ${Math.round(p * 100)}%`;
  }

  function show(flash = '') {
    cancelAnimationFrame(raf);
    if (i >= total) return end();
    const w = item(queue[i]);
    render(`
      <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('quit', '退出')}</span><span>${L('mode: triage', '筛查')}</span>${hist.length ? `<span class="k" data-a="undo" data-key="u z">[u] ${L('undo', '撤销')}</span>` : '<span></span>'}</div>
      <div class="mt">${prog()}</div>
      <div class="g sm">${i}/${total} · ok ${okN}<span class="zh zt">[认识]</span> · miss ${missN}<span class="zh zt">[不认识]</span></div>
      <div class="stage" id="sw">
        <div class="swipe" id="card" style="text-align:center">
          <div class="word" style="font-size:${fit(w.w, 56)}px">${esc(w.w)}</div>
          <div class="g" id="clock">0.0s</div>
        </div>
      </div>
      <div class="zh g sm" style="text-align:center;min-height:1.8em" id="flash">${flash}</div>
      <div class="btrow c2 zh">
        <div class="bt" data-a="n" data-key="n arrowleft 1" data-sfx="none">← n<span class="g">不认识</span></div>
        <div class="bt main" data-a="y" data-key="y arrowright 3" data-sfx="none">y →<span>秒认</span></div>
      </div>
    `, { quit: home, n: () => decide(false), y: () => decide(true), undo });
    t0 = performance.now();
    const clock = document.getElementById('clock');
    const tick = () => { const s = (performance.now() - t0) / 1000; clock.textContent = s.toFixed(1) + 's'; if (s > 3) clock.className = 'w'; raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    cleanup = () => cancelAnimationFrame(raf);
    swipe();
  }

  function swipe() {
    const area = document.getElementById('sw'), card = document.getElementById('card');
    const bn = el('n'), by = el('y');
    let x0 = null, dx = 0;
    area.addEventListener('pointerdown', e => { x0 = e.clientX; dx = 0; card.classList.add('drag'); });
    area.addEventListener('pointermove', e => {
      if (x0 === null) return;
      dx = e.clientX - x0;
      card.style.transform = `translateX(${Math.round(dx / 8) * 8}px)`; // snapped: feels like a character grid
      bn.classList.toggle('on', dx < -70); by.classList.toggle('on', dx > 70);
    });
    const up = () => {
      if (x0 === null) return; x0 = null; card.classList.remove('drag');
      bn.classList.remove('on'); by.classList.remove('on');
      if (dx > 70) trigger(by); else if (dx < -70) trigger(bn); else card.style.transform = '';
    };
    area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
  }

  function decide(known) {
    const rt = performance.now() - t0, key = queue[i], w = item(key);
    const prev = S.cards[key];
    triage(key, known, rt);
    hist.push({ key, prev, known });
    known ? okN++ : missN++;
    i++;
    const c = S.cards[key];
    feedback(known ? 'ok' : 'bad');
    show(`<span class="w">${esc(w.w)}</span> ${esc(w.r)} · ${esc(w.zh)} · ${known ? `+${c.ivl}d<span class="zt"> [${c.ivl} 天后复习]</span>` : '<span class="w">→ new<span class="zt"> [当新词学]</span></span>'}`);
  }

  function undo() {
    const h = hist.pop(); if (!h) return;
    if (h.prev) S.cards[h.key] = h.prev; else delete S.cards[h.key];
    dayLog().t--; h.known ? okN-- : missN--; i--; save();
    show('<span class="g">undo<span class="zt"> [已撤销]</span></span>');
  }

  function end() {
    render(`
      <div class="top"><span>${L('triage', '筛查')}</span><span>${L('exit 0', '结束')}</span></div>
      <div class="stage">
        <div class="ln"><span class="p">&gt;</span> ${L('triage --summary', '筛查总结')}</div>
        <div class="ln mt">checked <span class="w">${i}</span>${Z('已筛查')}</div>
        <div class="ln">ok&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span class="w">${okN}</span> <span class="g zh zt">→ 已排进以后的复习</span></div>
        <div class="ln">miss&nbsp;&nbsp;&nbsp;&nbsp;<span class="w">${missN}</span> <span class="g zh zt">→ 当新词重新学</span></div>
      </div>
      <div class="btrow c2"><div class="bt" data-a="run" data-key="r"><span>[r] run today</span><span class="g zh zt">[今日任务]</span></div><div class="bt main" data-a="home" data-key="enter space esc"><span>[↵] home</span><span class="g zh zt">[首页]</span></div></div>
    `, { home, run: () => { const q = buildToday(); q.length ? session(q) : toast('今天的任务完成了'); } });
  }

  show();
}

// ---------- slang ----------
function slangScreen() {
  const groups = [[2026, '2026'], [2025, '2025'], [0, 'sns']];
  let html = `<div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('back', '返回')}</span><span>${L('./slang', '流行语')}</span><span>${DB.slang.length}</span></div><div class="scroll">`;
  const map = {};
  let n = 0;
  for (const [y, label] of groups) {
    const list = DB.slang.filter(s => s.y === y);
    html += `<div class="mt ln"><span class="p">&gt;</span> ls ./slang/${label}</div><div class="rule"></div>`;
    for (const s of list) {
      n++;
      const inDeck = !!S.cards['s:' + s.id];
      html += `<div class="sl ln" id="sl-${s.id}">
        <div class="row k" data-a="t-${s.id}"><span><span class="g">${pad(n)}</span>&nbsp;&nbsp;<span class="w">${esc(s.w)}</span>${s.r ? ` <span class="g">${esc(s.r)}</span>` : ''}</span><span class="g">${inDeck ? '●' : '·'}</span></div>
        <div class="zh g" style="padding-left:2.6em">${esc(s.zh)}</div>
        <div class="d" style="padding-left:2.6em">
          ${s.note ? `<div class="zh">${esc(s.note)}</div>` : ''}
          <div class="g zh sm"># src [出处]: ${esc(s.src)}</div>
          <div class="mt" style="display:flex;flex-wrap:wrap;gap:4px 16px">
            <span class="k cmd" data-a="v-${s.id}">[▶ say]${Z('发音')}</span>
            <span class="k cmd" data-a="l-${s.id}"><span class="p">&gt;</span> ${L('grep --live', '实时搜索')} ↗</span>
            ${s.url ? `<span class="k cmd" data-a="u-${s.id}"><span class="p">&gt;</span> ${L('open src', '看出处')} ↗</span>` : ''}
            <span class="k cmd" data-a="a-${s.id}">${inDeck ? `<span class="g">[✓] ${L('in deck', '已加入复习')}</span>` : `[+] ${L('deck', '加入复习')}`}</span>
          </div>
        </div>
      </div>`;
      const q = clean(s.w);
      map['t-' + s.id] = () => document.getElementById('sl-' + s.id).classList.toggle('open');
      map['v-' + s.id] = () => say(s.r ? s.r.split('／')[0] : q);
      map['l-' + s.id] = () => live(q);
      map['u-' + s.id] = () => window.open(s.url, '_blank');
      map['a-' + s.id] = () => { if (addToDeck('s:' + s.id)) { toast('+ deck [已加入复习]'); slangScreen(); document.getElementById('sl-' + s.id)?.classList.add('open'); } };
    }
  }
  html += `<div class="mt g zh sm ln"># 释义和说明是自己写的；点 grep --live 看日本人现在怎么用</div><div style="height:20px"></div></div>`;
  render(html, { quit: home, ...map });
}

// ---------- study log: a terminal heatmap of the last 26 weeks ----------
// one character per day, darker = more cards: · none, ░ 1-19, ▒ 20-49, ▓ 50-99, █ 100+
function logScreen() {
  const clean = CLEAN(), d0 = today(), WEEKS = 26;
  const v = d => { const l = S.log[d]; return l ? l.n + l.r + (l.t || 0) : 0; };
  const ch = n => n === 0 ? '·' : n < 20 ? '░' : n < 50 ? '▒' : n < 100 ? '▓' : '█';
  // columns are weeks (oldest left), rows Monday..Sunday; day numbers count from 1970-01-01, a Thursday
  const dow = d => (d + 3) % 7;                    // 0 = Monday
  const end = d0 + (6 - dow(d0)), start = end - WEEKS * 7 + 1;
  const rows = [];
  for (let r = 0; r < 7; r++) {
    let line = '';
    for (let w = 0; w < WEEKS; w++) {
      const d = start + w * 7 + r, n = v(d);
      if (d > d0) { line += '<i class="hc"></i>'; continue; }
      const c = ch(n), cls = d === d0 ? 'hm-t' : n ? 'hm-' + (c === '░' ? 1 : c === '▒' ? 2 : c === '▓' ? 3 : 4) : 'hm-0';
      line += `<i class="hc ${cls}">${c}</i>`;
    }
    rows.push(line);
  }
  // month labels above the columns
  let months = '', lastM = -1;
  for (let w = 0; w < WEEKS; w++) {
    const m = new Date((start + w * 7) * 86400e3).getUTCMonth();
    months += `<i class="hc">${m !== lastM && w < WEEKS - 1 ? `<b>${m + 1}</b>` : ''}</i>`;
    lastM = m;
  }
  // stats
  const days = Object.keys(S.log).map(Number).filter(d => v(d) > 0).sort((a, b) => a - b);
  let best = 0, run = 0, prev = null;
  for (const d of days) { run = prev !== null && d === prev + 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  const tot = Object.values(S.log).reduce((a, l) => ({ n: a.n + (l.n || 0), r: a.r + (l.r || 0), ok: a.ok + (l.ok || 0) }), { n: 0, r: 0, ok: 0 });
  const acc = tot.n + tot.r ? Math.round(tot.ok / (tot.n + tot.r) * 100) : 0;
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const d = d0 - i, n = v(d), date = new Date(d * 86400e3), f = Math.min(16, Math.round(n / 8));
    week.push(`<div class="ln"><span class="g">${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}</span> <span class="${i ? '' : 'a'}">${'▓'.repeat(f)}</span><span class="g">${'░'.repeat(16 - f)}</span> <span class="w">${n}</span></div>`);
  }
  const lbl = ['M', ' ', 'W', ' ', 'F', ' ', 'S'];
  render(`
    <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('back', '返回')}</span><span class="${clean ? 'zh' : ''}">${clean ? '学习记录' : './log'}${clean ? '' : Z('学习记录')}</span><span>${days.length}d</span></div>
    <div class="scroll">
      ${clean ? '' : `<div class="mt ln"><span class="p">&gt;</span> cat ~/.history --heat</div>`}
      <div class="hm mt">
        <div class="hm-r hm-m g"><i class="hl"></i>${months}</div>
        ${rows.map((r, i) => `<div class="hm-r"><i class="hl g">${lbl[i]}</i>${r}</div>`).join('')}
      </div>
      <div class="ln g sm hm-r hm-key">${clean ? '少' : 'less'}&nbsp;<i class="hc hm-0">·</i><i class="hc hm-1">░</i><i class="hc hm-2">▒</i><i class="hc hm-3">▓</i><i class="hc hm-4">█</i>&nbsp;${clean ? '多' : 'more'}</div>
      <div class="mt2 ln g">// ${L('totals', '累计')}</div>
      <div class="ln">${L('active', '学习天数')} <span class="w">${days.length}</span>${clean ? ' 天' : 'd'} <span class="g">·</span> ${L('streak', '连续')} <span class="w">${streak()}</span> <span class="g">·</span> ${L('best', '最长')} <span class="w">${best}</span></div>
      <div class="ln">${L('new', '新词')} <span class="w">${tot.n}</span> <span class="g">·</span> ${L('reviews', '复习')} <span class="w">${tot.r}</span> <span class="g">·</span> ${L('recall', '记得率')} <span class="w">${acc}%</span></div>
      <div class="mt2 ln g">// ${L('last 7 days', '最近 7 天')}</div>
      ${week.join('')}
      <div style="height:20px"></div>
    </div>
  `, { quit: home });
}

// ---------- tricky words: picked automatically from mistakes, plus the ones marked by hand ----------
function markLabel(k) {
  const on = isTricky(k), auto = on && !S.marks[k];
  return on ? `<span class="a">[*]</span> ${L('tricky', auto ? '易错词·自动' : '易错词')}${auto && !CLEAN() ? '<span class="g"> auto</span>' : ''}` : `[ ] ${L('tricky', '加入易错词')}`;
}
function toggleMark(k) {
  if (!S.trickyOff) S.trickyOff = {};
  if (isTricky(k)) {
    delete S.marks[k];
    if (isAutoTricky(k)) S.trickyOff[k] = 1;          // keep an auto pick off once the user removes it
    toast(T('removed', '已移出易错词'));
  } else {
    S.marks[k] = Date.now(); delete S.trickyOff[k];
    const c = S.cards[k];
    if (c && c.s === 'rev' && c.ivl > 7) { c.ivl = 7; c.due = Math.min(c.due, today() + 7); }
    toast(T('tricky', '已加入易错词 · 至少每周出现'));
  }
  save();
}
function markedScreen() {
  const clean = CLEAN();
  const list = trickyKeys().map(k => [k, item(k), !S.marks[k], S.cards[k]]).filter(([, w]) => w)
    .sort((a, b) => (b[3] ? (b[3].miss || 0) + (b[3].lapses || 0) * 2 : 0) - (a[3] ? (a[3].miss || 0) + (a[3].lapses || 0) * 2 : 0));
  const autoN = list.filter(x => x[2]).length;
  const map = { quit: home };
  if (list.length) map.drill = () => session(list.map(([k]) => ({ key: k, isNew: false, fails: 0 })).sort(() => Math.random() - 0.5), true);
  render(`
    <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('back', '返回')}</span><span class="${clean ? 'zh' : ''}">${clean ? '易错词' : './tricky'}${clean ? '' : Z('易错词')}</span><span>${list.length}</span></div>
    <div class="scroll">
      ${list.length ? `<div class="mt ln"><span class="k cmd" data-a="drill" data-key="enter space">${clean ? '<span class="zh">全部过一遍（不影响复习计划）</span>' : `<span class="p">&gt;</span> ${L('drill --all', '全部过一遍 · 不影响复习计划')}`}</span></div>` : ''}
      <div class="mt ln g${clean ? ' zh' : ''}">${clean ? `自动 ${autoN} · 手动 ${list.length - autoN}` : `<span class="p">&gt;</span> ls ./tricky <span class="g">· auto ${autoN} · hand ${list.length - autoN}</span>`}</div><div class="rule"></div>
      ${list.length ? list.map(([k, w, auto, c]) => `
        <div class="sl ln">
          <div class="row"><span><span class="w">${esc(w.w || w.ja)}</span> <span class="g">${esc(w.r || '')}</span></span><span><span class="g sm${clean ? ' zh' : ''}">${auto ? (clean ? `忘过 ${c ? c.miss || 0 : 0} 次` : `auto · ×${c ? c.miss || 0 : 0}`) : (clean ? '手动' : 'hand')}</span>&nbsp;&nbsp;<span class="k cmd" data-a="u-${k}">[x]${clean ? '' : Z('移出')}</span></span></div>
          <div class="g zh">${esc(w.zh || w.note || '')}</div>
        </div>`).join('') : `<div class="g zh ln"># 还没有易错词。忘过 3 次以上的词会自动进来；背词时在背面点 [ ] tricky 也能手动加入。易错词至少每周出现一次。</div>`}
      <div style="height:20px"></div>
    </div>
  `, { ...map, ...Object.fromEntries(list.map(([k]) => ['u-' + k, () => { toggleMark(k); markedScreen(); }])) });
}

// ---------- collect ----------
function collectScreen(draft = { ja: '', note: '' }) {
  const list = [...S.mine].reverse();
  let armed = null;
  render(`
    <div class="top"><span class="k" data-a="quit" data-key="esc">[esc] ${L('back', '返回')}</span><span>${L('./mine', '收藏')}</span><span>${S.mine.length}</span></div>
    <div class="scroll">
      <div class="mt"><span class="p">&gt;</span> ${L('add', '添加句子')}</div>
      <textarea id="ja" rows="3" placeholder="粘贴看到的日语句子" class="mt">${esc(draft.ja)}</textarea>
      <input id="note" type="text" placeholder="备注：意思、出处（可空）" class="zh" style="margin-top:6px;font-size:16px" value="${esc(draft.note)}">
      <div class="btrow c2 mt zh">
        <div class="bt" data-a="paste">[p] 粘贴</div>
        <div class="bt main" data-a="save">[+] 保存并加入复习</div>
      </div>
      <div class="mt2"><span class="p">&gt;</span> ${L('ls ./mine', '已收藏')}</div><div class="rule"></div>
      ${list.length ? list.map(m => `
        <div class="sl">
          <div class="w sel-text" style="font-size:16px">${esc(m.ja)}</div>
          ${m.note ? `<div class="g zh"># ${esc(m.note)}</div>` : ''}
          <div class="row g sm"><span>${new Date(m.t).toLocaleDateString('ja-JP')}${S.cards['m:' + m.id] ? ` · ${L('in deck', '复习中')}` : ''}</span><span class="k cmd" data-a="d-${m.id}">[x] ${L('rm', '删除')}</span></div>
        </div>`).join('') : '<div class="g zh"># 还没有收藏。在 X 上看到好句子，复制后回来粘贴。</div>'}
      <div style="height:20px"></div>
    </div>
  `, {
    quit: home,
    paste: async () => {
      try { const t = await navigator.clipboard.readText(); document.getElementById('ja').value = t.trim(); }
      catch { toast('无法读取剪贴板，请长按输入框粘贴'); }
    },
    save: () => {
      const ja = document.getElementById('ja').value.trim(), note = document.getElementById('note').value.trim();
      if (!ja) { toast('先粘贴一句日语'); return; }
      const id = Date.now().toString(36);
      S.mine.push({ id, ja, note, t: Date.now() });
      addToDeck('m:' + id); save();
      toast('saved [已保存并加入复习]'); collectScreen();
    },
    ...Object.fromEntries(list.map(m => ['d-' + m.id, () => {
      const b = el('d-' + m.id);
      if (armed !== m.id) { armed = m.id; b.innerHTML = '<span class="inv">[x] 确认删除?</span>'; return; }
      S.mine = S.mine.filter(x => x.id !== m.id); delete S.cards['m:' + m.id]; save();
      const draft = { ja: document.getElementById('ja').value, note: document.getElementById('note').value };
      toast('removed [已删除]'); collectScreen(draft);
    }])),
  });
}

// ---------- config ----------
// scroll wheels: swipe sideways, the number under the cursor is selected
const WHEELS = {
  newPerDay: { get label() { return L('new/day', '每日新词'); }, values: range(5, 100, 5) },
  reviewMax: { get label() { return L('review.max', '每日复习上限'); }, values: range(20, 400, 10) },
  triagePerDay: { get label() { return L('triage/day', '每日筛查'); }, values: range(0, 400, 10) },
};
function range(a, b, step) { const r = []; for (let v = a; v <= b; v += step) r.push(v); return r; }
const ITEM = 52;

function wheels() {
  $screen.querySelectorAll('.wheel').forEach(wh => {
    const k = wh.dataset.w, vals = WHEELS[k].values, st = S.settings;
    const items = [...wh.querySelectorAll('.wv')];
    let cur = vals.indexOf(st[k]);
    if (cur < 0) cur = vals.reduce((bi, v, i) => Math.abs(v - st[k]) < Math.abs(vals[bi] - st[k]) ? i : bi, 0);
    const mark = i => { items.forEach((x, j) => x.classList.toggle('pick', j === i)); };
    mark(cur);
    wh.scrollLeft = cur * ITEM;
    let t = null, lastTick = 0;
    wh.addEventListener('scroll', () => {
      const i = Math.max(0, Math.min(vals.length - 1, Math.round(wh.scrollLeft / ITEM)));
      if (i !== cur) {
        cur = i; mark(i);
        const now = performance.now();
        if (now - lastTick > 35) { lastTick = now; click('tick'); haptic(); }
      }
      clearTimeout(t);
      t = setTimeout(() => { if (st[k] !== vals[cur]) { st[k] = vals[cur]; save(); } }, 140);
    }, { passive: true });
    items.forEach((x, j) => x.addEventListener('click', () => wh.scrollTo({ left: j * ITEM, behavior: 'smooth' })));
  });
}

function configScreen() {
  const st = S.settings, c = counts();
  const label = { sound: L('sound', '按键音'), haptic: L('haptic', '震动') };
  const wheel = k => `
    <div class="ln" style="padding:10px 0 4px">${WHEELS[k].label}</div>
    <div class="wheel ln" data-w="${k}"><div class="wt">${WHEELS[k].values.map(v => `<span class="wv">${v}</span>`).join('')}</div></div>`;
  const toggle = k => `<div class="row ln" style="padding:6px 0"><span>${label[k]}</span><span class="k cmd" data-a="t-${k}" data-sfx="toggle">${st[k] ? '[on]' : '<span class="g">[off]</span>'}</span></div>`;
  const used = new Blob([localStorage.getItem('kotoba.v1') || '']).size;
  const map = { quit: home };
  for (const k of ['sound', 'haptic']) map['t-' + k] = () => { st[k] = !st[k]; save(); configScreen(); };
  map.exp = () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob); a.download = `kotoba-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('exported [已导出]');
  };
  map.imp = () => document.getElementById('file').click();
  map.sfx = () => soundScreen();
  map.log = () => logScreen();
  const ex = examDates(), P = plan();
  ex.forEach((d, i) => { map['ex' + i] = () => { st.exam = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; save(); configScreen(); }; });
  let armed = false;
  map.reset = () => {
    if (!armed) { armed = true; el('reset').innerHTML = '<span class="inv">[!] 再点一次确认清空</span>'; return; }
    S.cards = {}; S.log = {}; S.marks = {}; S.prog = null; save(true);
    toast('reset [已清空学习记录]'); home();
  };
  render(`
    <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('back', '返回')}</span><span>${L('./config', '设置')}</span><span></span></div>
    <div class="scroll">
      <div class="mt ln g">// ${L('daily', '每日数量 · 左右滑动选择')}</div>
      ${wheel('newPerDay')}${wheel('reviewMax')}
      <div class="mt2 ln g">// ${L('exam', '考试日期 · JLPT 每年 7 月、12 月第一个周日')}</div>
      ${ex.map((d, i) => { const v = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; return `<div class="row ln" style="padding:4px 0"><span>${v === P.exam ? '<span class="a">&gt;</span>' : '&nbsp;'} N2 ${v}</span><span class="k cmd" data-a="ex${i}">${v === P.exam ? `<span class="a">[*]</span> ${P.days}d` : '[ ]'}</span></div>`; }).join('')}
      <div class="ln g sm">${P.onTrack ? `ok · ${P.finish} 学完，留 ${P.spare} 天复习` : `每天 ${st.newPerDay} 个来不及，至少需要 ${P.need} 个`}</div>
      <div class="mt2 ln g">// ${L('style', '界面风格 · 原版保留，可随时切换')}</div>
      <div class="row ln" style="padding:6px 0"><span>${st.ui === 'clean' ? 'clean · 简洁版' : 'classic · 原版'}</span><span class="k cmd" data-a="ui" data-sfx="toggle">[⇄] ${st.ui === 'clean' ? '换回原版' : '试试简洁版'}</span></div>
      <div class="mt2 ln g">// ${L('feel', '手感')}</div>
      ${toggle('sound')}${toggle('haptic')}
      <div class="row ln" style="padding:6px 0"><span>${L('sound.pick', '换音效')}</span><span class="k cmd" data-a="sfx">[→] open</span></div>
      <div class="mt ln g">// ${L('stats', '统计')}</div>
      <div class="ln">seen&nbsp;&nbsp;&nbsp;<span class="w">${c.seen}</span><span class="g"> / ${DB.n2.length + DB.slang.length + S.mine.length}</span>${Z('已学')}</div>
      <div class="ln">mature <span class="w">${c.mature}</span>${Z('熟练：间隔 ≥ 21 天')}</div>
      <div class="ln">due&nbsp;&nbsp;&nbsp;&nbsp;<span class="w">${c.due}</span>${Z('今天到期')}</div>
      <div class="ln"><span class="k cmd" data-a="log" data-key="g"><span class="p">&gt;</span> ${L('log --heat', '学习记录 · 热力图')} →</span></div>
      <div class="ln">data&nbsp;&nbsp;&nbsp;<span class="w">${(used / 1024).toFixed(1)}KB</span>${Z('学习记录大小')}</div>
      ${window.__insets ? `<div class="ln g sm">screen ${__insets.screen} · view ${__insets.view} · safe ${__insets.envTop}/${__insets.envBottom} · ${__insets.standalone ? 'app' : 'web'} · ${__insets.used}</div>` : ''}
      <div class="mt ln g">// ${L('backup', '备份')}</div>
      <div class="btrow c2 zh ln">
        <div class="bt" data-a="exp">[↓] 导出备份</div>
        <div class="bt" data-a="imp">[↑] 导入备份</div>
      </div>
      <input type="file" id="file" accept="application/json,.json" hidden>
      <div class="mt ln g">// ${L('reset', '重置')}</div>
      <div class="ln"><span class="k cmd" data-a="reset">[!] ${L('reset progress', '清空学习记录')}</span></div>
      <div class="g zh sm ln"># 清空背过的词、复习安排、筛查结果、标注和每日记录。设置和收藏的句子保留。</div>
      <div class="mt ln g">// ${L('credits', '数据与字体来源')}</div>
      <div class="g sm ln">words: open-anki-jlpt-decks (MIT), from tanos.co.uk by Jonathan Waller (CC BY)</div>
      <div class="g sm ln">examples: Tatoeba (CC BY 2.0 FR)</div>
      <div class="g sm ln">fonts: M PLUS 1 Code, BIZ UDGothic, Noto Sans SC (SIL OFL 1.1)</div>
      <div class="g sm ln">sounds: Interface Sounds by Kenney (CC0)</div>
      <div class="g sm ln">kotoba ${VERSION}</div>
      <div style="height:20px"></div>
    </div>
  `, map, () => {
    wheels();
    document.getElementById('file').addEventListener('change', async ev => {
      const f = ev.target.files[0]; if (!f) return;
      try { importData(await f.text()); toast('imported [已导入]'); home(); }
      catch { toast('文件格式不对'); }
    });
  });
}

// ---------- moji: the beagle in an LCD, and K.AI ----------
const MOJI_LINES = {
  idle: [['おかえり！', '欢迎回来'], ['いっしょに がんばろう', '一起加油吧'], ['きょうの ことば、まだ ある？', '今天的词还有吗？']],
  happy: [['やったね！', '做到了！'], ['きょうも おつかれさま', '今天也辛苦了'], ['ぜんぶ おわった！すごい', '全部完成了！好厉害']],
  hungry: [['おなか すいた…', '肚子饿了……'], ['ほねが ほしいな', '想要骨头'], ['すこしだけ、べんきょう しよう？', '稍微学一点吧？']],
  sleepy: [['zzz…', '呼……'], ['もう ねる じかん…', '该睡觉了……'], ['おやすみ…', '晚安……']],
  pet: [['わん！', '汪！'], ['しっぽ ふりふり', '摇尾巴'], ['もっと なでて', '再摸摸我']],
  wake: [['ん…？ おきたよ', '嗯……？醒了']],
  held: [['わっ、もちあげないで〜', '哇，别把我拎起来～'], ['ぶらーん…', '晃悠晃悠……'], ['たかい たかい！', '举高高！']],
  nofood: [['ほねが ない…', '没有骨头了……'], ['ことばを 5こ まなぶと ほねが 1こ', '每学 5 个词得 1 根骨头']],
  eat: [['もぐもぐ', '嚼嚼'], ['おいしい！', '好吃！']],
};
const AI_LINES = ['hi. still studying?', 'i read every word you learn.', 'one more card. i am watching.', 'nice pace today.', 'your memory is getting stronger.', 'tap anywhere. i am here.'];
function mood() {
  const h = new Date().getHours(), L = dayLog(), c = counts();
  const fed = L.n + L.r + L.t, P = petRecord(activeSpecies());
  if (h >= 23 || h < 6) return { id: 'sleepy', zh: '困了', face: '(-.-)zz' };
  if (fed > 0 && c.reviewLeft + c.newLeft === 0) return { id: 'happy', zh: '开心', face: '(^_^)' };
  if ((P && P.hunger <= 1) || (fed === 0 && h >= 12)) return { id: 'hungry', zh: '饿了', face: '(;_;)' };
  return { id: 'idle', zh: '平静', face: '(o_o)' };
}
function sayInto(el) {
  let t = null;
  return (ja, zh) => {
    clearTimeout(t); let i = 0; const chars = [...ja];
    const step = () => { el.innerHTML = `${esc(chars.slice(0, i).join(''))}${i < chars.length ? '<span class="cur"></span>' : (zh ? Z(zh) : '')}`; if (i++ < chars.length) t = setTimeout(step, 55); };
    step();
    return () => clearTimeout(t);
  };
}
// 7x6 pixel paw for the device label
const PAW = `<svg class="paw" viewBox="0 0 7 6" shape-rendering="crispEdges"><path fill="currentColor" d="M1 0h1v1H1zM5 0h1v1H5zM0 2h1v1H0zM3 0h1v1H3zM6 2h1v1H6zM2 3h3v1H2zM1 4h5v2H1z"/></svg>`;
function mojiScreen(mode = 'pet') { mode === 'pet' ? petScreen() : aiScreen(); }

// pixel icons printed on the device keys (drawn on a 9x9 grid)
const pxIcon = rows => `<svg viewBox="0 0 9 9" width="20" height="20" fill="currentColor" shape-rendering="crispEdges">${rows.map((r, y) => [...r].map((c, x) => c === '#' ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : '').join('')).join('')}</svg>`;
const KEY_ICON = {
  bone: pxIcon(['.........', '.........', '##.....##', '#########', '.#######.', '#########', '##.....##', '.........', '.........']),
  ball: pxIcon(['..#####..', '.##...##.', '##.#.#.##', '#...#...#', '#..###..#', '#...#...#', '##.#.#.##', '.##...##.', '..#####..']),
  heart: pxIcon(['.........', '.##...##.', '####.####', '#########', '#########', '.#######.', '..#####..', '...###...', '....#....']),
};
function petScreen() {
  const m = mood();
  let pet = null, log = null;
  const act = (k, fn) => () => { pet && fn(pet); };   // button presses are not echoed: the log is for what matters
  render(`
    <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('back', '返回')}</span><span class="k" data-a="dog" data-key="d" data-sfx="toggle">[d] ./${SPECIES.find(x => x[0] === activeSpecies())[1]}</span><span class="k" data-a="sw" data-key="f" data-sfx="toggle">[f] ai</span></div>
    <div class="pet-body">
    <div class="dev skin-base">
      <i class="screw s1"></i><i class="screw s2"></i><i class="screw s3"></i><i class="screw s4"></i>
      <div class="dev-top"><span class="engr"></span><span class="leds"><i class="led on"></i><i class="led"></i><i class="led"></i></span></div>
      <div class="lcd-wrap"><i class="glass"></i><canvas class="lcd" id="lcd"></canvas></div>
      <div class="dev-keys">
        <div class="dk" data-a="feed" data-key="a" aria-label="喂骨头"><i>${KEY_ICON.bone}</i></div>
        <div class="dk" data-a="play" data-key="b" aria-label="玩球"><i>${KEY_ICON.ball}</i></div>
        <div class="dk" data-a="stat" data-key="c" data-sfx="toggle" aria-label="状态"><i>${KEY_ICON.heart}</i></div>
      </div>
    </div>
    <div class="pet-log" id="plog"></div>
    </div>
  `, { quit: home, sw: () => mojiScreen('ai'), dog: () => { const i = SPECIES.findIndex(x => x[0] === activeSpecies()); S.petActive = SPECIES[(i + 1) % SPECIES.length][0]; save(); petScreen(); }, feed: act('feed', p => p.feed()), play: act('play', p => p.play()), stat: act('status', p => p.status()) }, () => {
    log = termLog(document.getElementById('plog'), SPECIES.find(x => x[0] === activeSpecies())[1]);
    const pick = a => a[Math.floor(Math.random() * a.length)];
    // it speaks when something happens, not on every touch: the same kind of line waits 15 s
    const lastSaid = {};
    const say = k => {
      const now = Date.now(), quiet = { pet: 15e3, held: 15e3, eat: 0, nofood: 8e3, wake: 15e3 }[k] ?? 15e3;
      if (lastSaid[k] && now - lastSaid[k] < quiet) return;
      lastSaid[k] = now;
      const [ja, zh] = pick(MOJI_LINES[k]); log.say(ja, zh);
    };
    setTimeout(() => say(m.id), 500);
    const STAGE_ZH = { puppy: '幼犬', young: '少年期', adult: '成年' };
    const GROW_LINE = { young: ['おおきく なったよ！', '我长大了！'], adult: ['もう いちにんまえ だね', '已经是大狗啦'] };
    const LVNAME = ['', '初次见面', '认识你了', '喜欢你', '好朋友', '形影不离', '最好的朋友', '家人', '心有灵犀', '一辈子', '传说中的搭档'];
    mountPet(document.getElementById('lcd'), { sfx: k => click(k), say, level: lv => { log.sys(`bond up · lv ${lv}`, `亲密度升级：${LVNAME[lv] || ''}`); click('done'); },
      grow: st => { log.sys(`grew up · ${st}`, `长大了：${STAGE_ZH[st]}`); log.say(...GROW_LINE[st]); } }, { set: 'v2' }).then(api => {
      pet = api;
      // one useful line on opening: only when there are bones to give
      if (api.food() > 0) setTimeout(() => log.sys(`${api.food()} bones today · feed with the bone key`, `今天有 ${api.food()} 根骨头，按骨头键喂它`), 1400);
    });
    cleanup = () => { pet && pet.stop(); log.stop(); };
  });
}

// terminal log: each new line types itself in at the bottom, older lines scroll up and dim
function termLog(el, who = 'moji') {
  let t = null; const q = [];
  const time = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const add = (html, text, tail) => {
    const row = document.createElement('div'); row.className = 'pl-row';
    el.append(row);
    while (el.children.length > 60) el.firstElementChild.remove();
    q.push({ row, html, text: [...text], tail, n: 0 });
    if (!t) tick();
  };
  const tick = () => {
    const it = q[0]; if (!it) { t = null; return; }
    it.n++;
    it.row.innerHTML = `${it.html}${esc(it.text.slice(0, it.n).join(''))}${it.n < it.text.length ? '<span class="cur"></span>' : it.tail}`;
    el.scrollTop = el.scrollHeight;
    if (it.n >= it.text.length) q.shift();
    t = setTimeout(tick, it.n >= it.text.length ? 120 : 32);
  };
  return {
    say: (ja, zh) => add(`<span class="g">${time()}</span> <span class="a">${who}</span> `, ja, zh ? Z(zh) : ''),
    sys: (txt, zh) => add(`<span class="g">${time()} sys</span> `, txt, zh ? Z(zh) : ''),
    cmd: k => add(`<span class="g">${time()}</span> <span class="a">&gt;</span> `, k, ''),
    stop: () => clearTimeout(t),
  };
}

function aiScreen() {
  render(`
    <div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('back', '返回')}</span><span>./k.ai</span><span class="k" data-a="sw" data-key="f" data-sfx="toggle">[f] pet</span></div>
    <div class="ai-wrap"><canvas class="ai-cv" id="ai"></canvas><div class="ai-word" id="word"><div class="w1" id="w1"></div><div class="w2" id="w2"></div></div></div>
    <div class="ai-log" id="log"></div>
  `, { quit: home, sw: () => mojiScreen('pet') }, () => {
    const cv = document.getElementById('ai'), logEl = document.getElementById('log');
    let av; try { av = new AiView(cv); } catch { av = null; }
    if (!av || !av.ok) { logEl.textContent = '> webgl not available'; return; }
    const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.floor(Math.random() * a.length)];
    const hex = () => '0x' + Math.floor(Math.random() * 65535).toString(16).padStart(4, '0');
    // system log: the newest line types itself, older lines dim
    const lines = [];
    let typing = null;
    const log = (txt, zh) => {
      lines.push({ txt, zh, n: 0 }); if (lines.length > 4) lines.shift();
      clearInterval(typing);
      typing = setInterval(() => { const l = lines[lines.length - 1]; l.n++; draw(); if (l.n >= [...l.txt].length) clearInterval(typing); }, 28);
    };
    const draw = () => { logEl.innerHTML = lines.map((l, i) => { const last = i === lines.length - 1; const t = last ? [...l.txt].slice(0, l.n).join('') : l.txt;
      return `<div class="${last ? 'w' : 'g'}" style="opacity:${.35 + .65 * (i + 1) / lines.length}"><span class="a">&gt;</span> ${esc(t)}${last && l.n < [...l.txt].length ? '<span class="cur"></span>' : (l.zh && (!last || l.n >= [...l.txt].length) ? Z(l.zh) : '')}</div>`; }).join(''); };
    // the decoded word: real text over the code, decrypting in, then fading out
    const wordEl = document.getElementById('word'), w1 = document.getElementById('w1'), w2 = document.getElementById('w2');
    let wordT = null;
    const showWord = w => {
      clearTimeout(wordT); wordEl.className = 'ai-word on'; w2.innerHTML = '';
      setTimeout(() => decode(w1, w.w, 900), 350);
      setTimeout(() => { w2.innerHTML = `${esc(w.r || '')}<span class="zh g"> ${esc(w.zh)}</span>`; log(`decoded: ${w.w}`, w.zh); click('decrypt'); }, 1400);
      wordT = setTimeout(() => { wordEl.className = 'ai-word'; }, 4300);
    };
    let clock = 0, next = 1.2, nextWord = 5;
    const C = () => av.cols, R = () => av.rows;
    const EVENTS = [
      t => { const x = Math.floor(rnd(4, C() - 4)), y = Math.floor(rnd(4, R() - 4)); av.event('ripple', x, y, t, 2.4, rnd(18, 30)); log(`signal at ${x},${y}`, '某处传来信号'); },
      t => { av.event('scan', 0, 0, t, 2.6); log(`scanning sector ${Math.floor(rnd(1, 9))}...`, '扫描中'); },
      t => { const w = Math.floor(rnd(6, 14)), h = Math.floor(rnd(3, 7)); av.event('block', Math.floor(rnd(0, C() - w)), Math.floor(rnd(0, R() - h)), t, rnd(.6, 1.1), w, h); log(`anomaly ${hex()} contained`, '异常已隔离'); },
      t => { const n = Math.floor(rnd(1, 4)); for (let i = 0; i < n; i++) av.event('packet', 0, Math.floor(rnd(2, R() - 2)), t + i * .15, rnd(1.2, 2), rnd(8, 16)); log(`packet ${hex()} → node ${Math.floor(rnd(10, 99))}`, '数据包传输中'); },
    ];
    cv.addEventListener('pointerup', e => {
      const r = cv.getBoundingClientRect();
      const x = Math.floor((e.clientX - r.left) / r.width * C()), y = Math.floor((1 - (e.clientY - r.top) / r.height) * R());
      av.event('ripple', x, y, clock, 2, 24); click('decrypt'); log(pick(['you touched the grid.', 'ping received.', 'hello, operator.']), pick(['你碰到了网格', '收到你的信号', '你好，操作员']));
    });
    log('k.ai online', 'K.AI 已上线');
    av.play(t => {
      clock = t;
      if (t > next) { pick(EVENTS)(t); next = t + rnd(1.4, 3.4); }
      if (t > nextWord && DB.n2.length) {
        const w = pick(DB.n2.filter(x => !/[～〜()（）]/.test(x.w) && [...x.w].length <= 5));
        av.showWord(w.w, t, 5); showWord(w);
        nextWord = t + rnd(11, 16);
      }
    });
    cleanup = () => { av.stop(); clearInterval(typing); clearTimeout(wordT); };
  });
}

// ---------- sound picker ----------
const SFX_GROUPS = [
  ['tap', '按键', '点任何按钮、菜单', ['click_002', 'click_003', 'click_004', 'click_001', 'tick_004', 'select_001', 'select_007', 'back_001']],
  ['flip', '翻面', '点卡片翻到背面', ['click_003', 'glitch_001', 'tick_004', 'select_001', 'back_002', 'drop_002']],
  ['ok', '记得 / 认识', '选 [3] 记得、[2] 模糊，筛查选认识', ['select_007', 'select_008', 'glass_002', 'glass_005', 'pluck_001', 'select_003']],
  ['bad', '忘了 / 不认识', '选 [1] 忘了，筛查选不认识', ['error_004', 'error_008', 'back_003', 'bong_001', 'error_001', 'drop_003']],
  ['tick', '滚轮', '设置里左右滑动数字，每过一格', ['tick_001', 'tick_002', 'click_003', 'glitch_003', 'select_008']],
  ['decrypt', '解码', '偶尔出现的解码效果', ['glitch_002', 'glitch_001', 'glitch_004', 'scratch_001', 'error_007']],
  ['toggle', '开关', '中文开关、折叠、标注、设置开关', ['select_002', 'back_002', 'glass_002', 'click_001', 'toggle_004', 'toggle_001']],
  ['done', '完成', '一轮背完出现总结时', ['confirmation_001', 'confirmation_003', 'confirmation_002', 'glass_003']],
];
function soundScreen() {
  const ch = sfxChoice();
  SFX_GROUPS.forEach(g => g[3].forEach(loadSfx));
  const map = { quit: configScreen, reset: () => { localStorage.removeItem('kotoba.sfx'); toast('default [已恢复默认]'); soundScreen(); } };
  let html = `<div class="top"><span class="k" data-a="quit" data-key="esc q">[q] ${L('back', '返回')}</span><span>${L('./sound', '音效')}</span><span></span></div>
    <div class="scroll"><div class="g zh sm ln mt"># 点一下就能试听，同时选中。选好后马上在整个 App 里生效。</div>`;
  for (const [kind, zh, desc, list] of SFX_GROUPS) {
    html += `<div class="mt ln"><span class="p">&gt;</span> ${L(kind, zh)}</div><div class="g zh sm ln"># ${desc}</div>`;
    for (const name of list) {
      const id = `s-${kind}-${name}`;
      html += `<div class="mi ln${ch[kind] === name ? ' pick' : ''}" data-a="${id}" data-sfx="none"><span>${ch[kind] === name ? '[●]' : '[ ]'}&nbsp;${name}</span><span class="sp"></span><span class="g">${SFX_DEFAULT[kind] === name ? 'default' : ''}</span></div>`;
      map[id] = () => {
        play(name);
        // store only what differs from the defaults, so better defaults can still arrive later
        let cur = {}; try { cur = JSON.parse(localStorage.getItem('kotoba.sfx') || '{}'); } catch {}
        if (name === SFX_DEFAULT[kind]) delete cur[kind]; else cur[kind] = name;
        localStorage.setItem('kotoba.sfx', JSON.stringify(cur));
        $screen.querySelectorAll(`[data-a^="s-${kind}-"]`).forEach(x => {
          const on = x.dataset.a === id;
          x.classList.toggle('pick', on);
          x.firstElementChild.innerHTML = `${on ? '[●]' : '[ ]'}&nbsp;${x.dataset.a.slice(kind.length + 3)}`;
        });
      };
    }
  }
  html += `<div class="mt2 ln"><span class="k cmd" data-a="reset" data-key="r">[r] ${L('reset', '恢复默认')}</span></div>
    <div class="g sm ln mt">sounds: Interface Sounds by Kenney · CC0</div><div style="height:24px"></div></div>`;
  render(html, map);
}

// ---------- boot ----------
(async function boot() {
  $screen.innerHTML = `<div class="ln"><span class="g">-</span> boot kotoba ${VERSION}<span class="cur"></span></div>`;
  try { await loadData(); }
  catch (e) { $screen.innerHTML = `<div><span class="w">err</span> load failed: ${esc(e.message)}</div>`; return; }
  applyZh();
  if (document.fonts) await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]);
  home();
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
