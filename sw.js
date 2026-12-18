// Offline cache. Bump VERSION whenever any file changes so phones pick up the update.
const VERSION = 'kotoba-0.7.1';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/fx.js', 'js/srs.js', 'js/store.js', 'js/pet.js', 'js/ai.js',
  'data/n2.json', 'data/slang.json', 'data/beagle.json', 'data/beagle-puppy.json', 'data/beagle-young.json', 'data/beagle-adult.json', 'data/jrt-puppy.json', 'data/jrt-young.json', 'data/jrt-adult.json',
  'fonts/term.woff2', 'fonts/jp.woff2', 'fonts/sc.woff2',
  'fonts/pix-square.woff2', 'fonts/pix-grid.woff2', 'fonts/pixj.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
// sound clips (Kenney Interface Sounds, CC0)
const SFX = ["back_001", "back_002", "back_003", "bong_001", "click_001", "click_002", "click_003", "click_004", "confirmation_001", "confirmation_002", "confirmation_003", "drop_001", "drop_002", "drop_003", "error_001", "error_004", "error_007", "error_008", "glass_002", "glass_003", "glass_005", "glass_006", "glitch_001", "glitch_002", "glitch_003", "glitch_004", "pluck_001", "scratch_001", "select_001", "select_002", "select_003", "select_007", "select_008", "switch_002", "switch_007", "tick_001", "tick_002", "tick_004", "toggle_001", "toggle_002", "toggle_004"];
FILES.push(...SFX.map(n => `sfx/${n}.wav`));

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));   // 'reload' bypasses the HTTP cache so an update never stores stale files
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
