// All progress lives in localStorage. Home-screen web apps on iOS keep it; export gives a backup file.
const KEY = 'kotoba.v1';

const DEFAULTS = {
  v: 1,
  cards: {},          // key -> {s:'new'|'rev', due, ivl, ease, reps, lapses, rt, pri}
  log: {},            // day -> {n: new learned, r: reviews, t: triaged, ok: correct}
  mine: [],
  marks: {},          // key -> time marked (hard / important words)
  prog: null,         // {d: day, base: vocab % at the start of the day}           // collected sentences {id, ja, note, t}
  trickyOff: {},      // auto-tricky words the user took off the list
  sess: null,         // {d, done, ok}: today's progress, so a session can continue where it stopped
  settings: { newPerDay: 15, reviewMax: 80, triagePerDay: 120, sound: true, haptic: true, showZh: true, homeOpen: false, exam: null, ui: 'classic' },
  created: Date.now(),
};

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const d = JSON.parse(raw);
    return { ...structuredClone(DEFAULTS), ...d, settings: { ...DEFAULTS.settings, ...d.settings } };
  } catch { return structuredClone(DEFAULTS); }
}

export const S = load();

let saveT = null;
export function save(now = false) {
  clearTimeout(saveT);
  const w = () => localStorage.setItem(KEY, JSON.stringify(S));
  if (now) w(); else saveT = setTimeout(w, 150);
}
addEventListener('pagehide', () => save(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) save(true); });

// day number, rolling over at 04:00 local time
export function today() {
  const d = new Date(Date.now() - 4 * 3600e3);
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60e3) / 86400e3);
}
export function dayLog(day = today()) {
  return S.log[day] || (S.log[day] = { n: 0, r: 0, t: 0, ok: 0 });
}

export function exportData() {
  return JSON.stringify({ app: 'kotoba', exported: new Date().toISOString(), data: S });
}
export function importData(text) {
  const o = JSON.parse(text);
  const d = o && o.app === 'kotoba' ? o.data : null;
  if (!d || typeof d.cards !== 'object') throw new Error('bad file');
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, structuredClone(DEFAULTS), d, { settings: { ...DEFAULTS.settings, ...d.settings } });
  save(true);
}

// ask the browser not to evict our storage
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
