const CACHE_PREFIX = 'museum-web-game';
const RELEASE_VERSION = 'v162';
const SHELL_CACHE = `${CACHE_PREFIX}-shell-${RELEASE_VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}-runtime-${RELEASE_VERSION}`;

const SHELL_ASSETS = [
  './', 'index.html', 'manifest.json',
  'style.css?v=161', 'css/station-shared.css?v=151', 'css/station-fire.css?v=153',
  'css/station-tea.css?v=2', 'css/station-cradle.css?v=2', 'css/cake-station-game.css?v=152',
  'js/i18n/i18n.js?v=45', 'js/i18n/zh-Hant.js?v=161', 'js/i18n/zh-Hans.js?v=161',
  'js/core/Logger.js?v=114', 'js/core/ErrorReporter.js?v=114',
  'js/core/LoadingManager.js?v=116', 'js/core/AudioManager.js?v=114', 'js/core/HomeMusic.js?v=160', 'js/core/StartupUpdate.js?v=161', 'js/core/SceneManager.js?v=114',
  'js/data/stationCombinedStory.js?v=55', 'js/data/station34CombinedStory.js?v=56',
  'js/data/cakePatterns.js?v=48', 'js/data/combinedStoryPacing.js?v=44',
  'js/minigames/StationIntroGuide.js?v=151', 'js/minigames/EndingScreen.js?v=155',
  'js/minigames/CradleStationGame.js?v=58', 'js/minigames/CakeStationGame.js?v=159',
  'js/minigames/Station34CombinedGame.js?v=154', 'js/minigames/FireStationGame.js?v=153',
  'js/minigames/TeaStationGame.js?v=151', 'js/minigames/StationGame.js?v=147', 'js/main.js?v=161',
  'assets/icons/icon-16.png', 'assets/icons/icon-32.png', 'assets/icons/icon-64.png',
  'assets/icons/icon-128.png', 'assets/icons/icon-256.png', 'assets/images/title/cover-20260909.webp',
  'assets/images/title/title-20260904.webp', 'assets/images/title/title-20260904-simplified.webp',
  'assets/images/intro/tulou-20260907.webp', 'assets/images/intro/courtyard-welcome-20260907.webp',
  'assets/images/credits/hakka-affairs-council.webp',
  'assets/images/credits/museum-logo.jpg',
  'assets/images/title/entry-background.webp', 'assets/images/characters/grandma.webp',
  'assets/images/characters/grandpa.webp', 'assets/sounds/click.mp3', 'assets/sounds/wrong.mp3',
  'assets/sounds/sfx-blipmale.wav', 'assets/sounds/sfx-blipfemale.wav'
];

// 配樂下載失敗不影響 app-shell 安裝；成功時可供離線首頁使用。
const OPTIONAL_SHELL_ASSETS = ['assets/sounds/home-chinese-lantern-08-55.mp3'];
const toAppUrl = (asset) => new URL(asset, self.registration.scope).href;
const SHELL_URLS = new Set([...SHELL_ASSETS, ...OPTIONAL_SHELL_ASSETS].map(toAppUrl));
const SHELL_INDEX_URL = toAppUrl('index.html');
// AR 示範是獨立頁面，不可被導覽快取換成遊戲首頁。
const AR_DEMO_PATH = new URL('ar-demo', self.registration.scope).pathname;

function isCacheable(response) {
  return response && response.ok && response.status === 200 && response.type !== 'opaque';
}

function isRuntimeAssetRequest(request) {
  return ['image', 'font', 'audio', 'video'].includes(request.destination)
    && !request.headers.has('range');
}

async function cacheFirst(cacheName, request, event) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheable(response)) event.waitUntil(cache.put(request, response.clone()));
  return response;
}

async function networkWithCacheFallback(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    throw error;
  }
}

async function navigationResponse(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cachedIndex = await cache.match(SHELL_INDEX_URL);
  if (cachedIndex) return cachedIndex;

  try {
    return await fetch(request);
  } catch (error) {
    return new Response('目前無法連線，請在有網路時先開啟遊戲一次。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => {
    const requests = SHELL_ASSETS.map((asset) => new Request(toAppUrl(asset), { cache: 'reload' }));
    return Promise.all([
      cache.addAll(requests),
      ...OPTIONAL_SHELL_ASSETS.map((asset) => cache.add(new Request(toAppUrl(asset), { cache: 'reload' }))
        .catch(() => {}))
    ]);
  }));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'APPLY_STARTUP_UPDATE') {
    event.waitUntil((async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const appWindows = windows.filter((client) => client.url.startsWith(self.registration.scope));
      const allowed = appWindows.length === 1 && appWindows[0].id === event.source?.id;
      event.ports[0]?.postMessage({ allowed });
      if (allowed) await self.skipWaiting();
    })());
  }
  // 保留 v160 以前的手動提示，供第一次遷移使用。
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((cacheNames) => Promise.all(cacheNames
      .filter((cacheName) => cacheName.startsWith(`${CACHE_PREFIX}-`)
        && cacheName !== SHELL_CACHE && cacheName !== RUNTIME_CACHE)
      .map((cacheName) => caches.delete(cacheName))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === AR_DEMO_PATH || url.pathname.startsWith(`${AR_DEMO_PATH}/`)) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigationResponse(request));
  } else if (SHELL_URLS.has(url.href)) {
    event.respondWith(cacheFirst(SHELL_CACHE, request, event));
  } else if (isRuntimeAssetRequest(request)) {
    event.respondWith(cacheFirst(RUNTIME_CACHE, request, event));
  } else {
    event.respondWith(networkWithCacheFallback(request));
  }
});
