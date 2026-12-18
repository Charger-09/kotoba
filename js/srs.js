// Spaced repetition: simple ease-based scheduler with daily caps and a triage pass for old words.
import { S, today, dayLog, save } from './store.js';

export const DB = { n2: [], slang: [], byKey: new Map(), order: [] };

export async function loadData() {
  const [n2, slang] = await Promise.all([
    fetch('data/n2.json').then(r => r.json()),
    fetch('data/slang.json').then(r => r.json()),
  ]);
  DB.n2 = n2; DB.slang = slang;
  for (const w of n2) DB.byKey.set('n2:' + w.id, { ...w, kind: 'n2' });
  for (const w of slang) DB.byKey.set('s:' + w.id, { ...w, kind: 'slang' });
  // stable shuffled learning order; affixes (～X / X～) go last
  const rnd = mulberry(20261216);
  const isAffix = w => /^[〜～]|[〜～]$/.test(w.w);
  const main = n2.filter(w => !isAffix(w)), aff = n2.filter(isAffix);
  for (let i = main.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [main[i], main[j]] = [main[j], main[i]]; }
  DB.order = [...main, ...aff].map(w => 'n2:' + w.id);
}

export function item(key) {
  if (key.startsWith('m:')) {
    const m = S.mine.find(x => 'm:' + x.id === key);
    return m && { kind: 'mine', w: m.ja, zh: m.note, id: m.id };
  }
  return DB.byKey.get(key);
}

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rint = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

// ---------- counts ----------
export function counts() {
  const d = today(), L = dayLog(), st = S.settings;
  let due = 0, seen = 0, mature = 0, flagged = 0;
  for (const c of Object.values(S.cards)) {
    seen++;
    if (c.s === 'rev' && c.due <= d) due++;
    if (c.s === 'rev' && c.ivl >= 21) mature++;
    if (c.s === 'new') flagged++;
  }
  const untouched = DB.order.filter(k => !S.cards[k]).length;
  return {
    due, seen, mature, untouched,
    reviewLeft: Math.max(0, Math.min(due, st.reviewMax - L.r)),
    newLeft: Math.max(0, Math.min(st.newPerDay - L.n, flagged + untouched)),
    triageLeft: Math.max(0, Math.min(st.triagePerDay - L.t, untouched)),
    overflow: Math.max(0, due - (st.reviewMax - L.r)),
  };
}

// ---------- today's queue ----------
export function buildToday() {
  const d = today(), c = counts();
  const reviews = Object.entries(S.cards)
    .filter(([, v]) => v.s === 'rev' && v.due <= d)
    .sort((a, b) => a[1].due - b[1].due || a[1].ivl - b[1].ivl)
    .slice(0, c.reviewLeft).map(([k]) => k);
  // new: words flagged in triage come first, then untouched words in learning order
  const flagged = Object.entries(S.cards).filter(([, v]) => v.s === 'new').sort((a, b) => (a[1].pri || 0) - (b[1].pri || 0)).map(([k]) => k);
  const fresh = DB.order.filter(k => !S.cards[k]);
  const news = [...flagged, ...fresh].slice(0, c.newLeft);
  // interleave: one new card after every 3 reviews
  const q = []; let ni = 0;
  reviews.forEach((k, i) => { q.push(k); if (i % 3 === 2 && ni < news.length) q.push(news[ni++]); });
  while (ni < news.length) q.push(news[ni++]);
  return q.map(k => ({ key: k, isNew: !S.cards[k] || S.cards[k].s === 'new', fails: 0 }));
}

export function buildTriage() {
  const c = counts();
  return DB.order.filter(k => !S.cards[k]).slice(0, c.triageLeft);
}

// ---------- grading ----------
// g: 1 forgot, 2 fuzzy, 3 knew. rt: reaction time ms (front shown -> reveal).
// returns {again: boolean, ivl}
export function grade(entry, g, rt) {
  const d = today(), L = dayLog();
  const k = entry.key;
  let c = S.cards[k];
  const wasNew = !c || c.s === 'new';
  if (!c) c = S.cards[k] = { s: 'new', due: d, ivl: 0, ease: 2.5, reps: 0, lapses: 0 };
  c.rt = rt; c.at = Date.now();

  if (g === 1) {
    c.miss = (c.miss || 0) + 1;          // every forget counts toward auto-tricky
    if (!wasNew) { c.lapses++; c.ease = Math.max(1.3, c.ease - 0.2); }
    entry.fails++;
    c.s = wasNew ? 'new' : 'rev'; c.ivl = 0; c.due = d;
    save(); return { again: true, ivl: 0 };
  }
  if (entry.fails > 0 || wasNew) {
    // first success after learning or a lapse
    c.ivl = g === 3 && entry.fails === 0 && rt < 2500 ? 2 : 1;
  } else if (g === 2) {
    c.ease = Math.max(1.3, c.ease - 0.15);
    c.ivl = Math.max(c.ivl + 1, Math.round(c.ivl * 1.2));
  } else {
    const bonus = rt < 2500 ? 1.15 : rt > 8000 ? 0.85 : 1;
    c.ivl = Math.max(c.ivl + 1, Math.round(c.ivl * c.ease * bonus));
  }
  if (c.ivl > 4) c.ivl = Math.round(c.ivl * (0.95 + Math.random() * 0.1));
  c.ivl = Math.min(c.ivl, isTricky(k) ? 7 : 365);   // tricky words come back at least weekly
  c.s = 'rev'; c.due = d + c.ivl; c.reps++; delete c.pri;
  if (wasNew) L.n++; else L.r++;
  if (g === 3) L.ok++;
  save();
  return { again: false, ivl: c.ivl };
}

// triage: y = recognised. Fast recognitions go far out; slow ones come back soon; misses become new words.
export function triage(key, known, rt) {
  const d = today(), L = dayLog();
  if (known) {
    const ivl = rt < 3000 ? rint(5, 20) : rint(2, 4);
    S.cards[key] = { s: 'rev', due: d + ivl, ivl, ease: 2.5, reps: 1, lapses: 0, rt, tri: 1, at: Date.now() };
  } else {
    S.cards[key] = { s: 'new', due: d, ivl: 0, ease: 2.5, reps: 0, lapses: 0, rt, pri: Date.now(), tri: 1 };
  }
  L.t++;
  save();
}

// Vocabulary progress 0–100: each N2 word counts by how settled it is.
// untouched / flagged 0 · learning 35% rising with the interval · interval ≥ 21 days 100%
export function vocabPct() {
  let sum = 0;
  for (const w of DB.n2) {
    const c = S.cards['n2:' + w.id];
    if (!c || c.s !== 'rev') continue;
    sum += c.ivl >= 21 ? 1 : 0.35 + 0.65 * c.ivl / 21;
  }
  return DB.n2.length ? sum / DB.n2.length * 100 : 0;
}

export function addToDeck(key) {
  if (S.cards[key]) return false;
  S.cards[key] = { s: 'new', due: today(), ivl: 0, ease: 2.5, reps: 0, lapses: 0, pri: Date.now() };
  save(); return true;
}

export function streak() {
  let n = 0, d = today();
  const active = x => { const l = S.log[x]; return l && (l.n + l.r + l.t) > 0; };
  if (!active(d)) d--;
  while (active(d)) { n++; d--; }
  return n;
}

// ---------- exam plan ----------
// JLPT is held on the first Sunday of July and of December.
export function examDates(from = new Date()) {
  const out = [];
  for (let y = from.getFullYear(); out.length < 4; y++) for (const m of [6, 11]) {
    const d = new Date(y, m, 1); while (d.getDay() !== 0) d.setDate(d.getDate() + 1);
    if (d > from) out.push(d);
  }
  return out.slice(0, 4);
}
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function examDate() {
  const s = S.settings.exam;
  const d = s ? new Date(s + 'T00:00:00') : null;
  return d && d > new Date() ? d : examDates()[0];
}
// days left by calendar date; the last 30 days are kept for review only
export function plan() {
  const ex = examDate(), now = new Date(); now.setHours(0, 0, 0, 0);
  const days = Math.round((ex - now) / 86400e3);
  const left = DB.n2.filter(w => { const c = S.cards['n2:' + w.id]; return !c || c.s === 'new'; }).length;
  const learnDays = Math.max(1, days - 30);
  const need = Math.ceil(left / learnDays);
  const per = S.settings.newPerDay;
  const finish = new Date(now); finish.setDate(finish.getDate() + Math.ceil(left / per));
  const spare = Math.round((ex - finish) / 86400e3);       // days between finishing and the exam
  return { exam: ymd(ex), days, left, need, per, finish: ymd(finish), toFinish: Math.ceil(left / per), spare, onTrack: spare >= 30 };
}

// ---------- tricky words: marked by hand, or picked automatically from mistakes ----------
// auto: forgotten 3+ times in total, or lapsed 2+ times after being learned. Unmarking an auto word keeps it off.
export function isAutoTricky(k) { const c = S.cards[k]; return !!c && ((c.miss || 0) >= 3 || (c.lapses || 0) >= 2); }
export function isTricky(k) { return !!S.marks[k] || (isAutoTricky(k) && !(S.trickyOff || {})[k]); }
export function trickyKeys() {
  const keys = new Set(Object.keys(S.marks));
  for (const k of Object.keys(S.cards)) if (isAutoTricky(k) && !(S.trickyOff || {})[k]) keys.add(k);
  return [...keys];
}

// ---------- "I know this already": a new word goes straight to a long interval, without using today's quota ----------
export function known(key) {
  const d = today(), ivl = 25 + Math.floor(Math.random() * 15);
  S.cards[key] = { s: 'rev', due: d + ivl, ivl, ease: 2.6, reps: 1, lapses: 0, known: 1, at: Date.now() };
  const L = dayLog(); L.k = (L.k || 0) + 1;
  save();
}
// next untouched word in learning order, not already in the given keys
export function nextFresh(skip) {
  return DB.order.find(k => !S.cards[k] && !skip.has(k)) || null;
}
