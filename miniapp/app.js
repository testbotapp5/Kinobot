'use strict';

/* ============================================================
   TELEGRAM WEB APP INIT
   Existing calls (ready/expand/setHeaderColor/setBackgroundColor)
   are kept exactly as-is. NEW: requestFullscreen (where supported),
   safe-area CSS var sync, theme param application, bottom bar color
   (Bot API 9.0+ setBottomBarColor), and a Home Screen shortcut prompt
   (Bot API 8.0+ addToHomeScreen/checkHomeScreenStatus) — all wrapped in
   the same defensive try/catch style already used here, so an older
   Telegram client that lacks a method simply no-ops instead of throwing.
   ============================================================ */
const tg = window.Telegram ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
  try { tg.setHeaderColor('#08080d'); } catch (_) {}
  try { tg.setBackgroundColor('#08080d'); } catch (_) {}
  // NEW: bottom bar color (Bot API 9.0+). Matches the header/background so
  // the whole chrome around the Mini App reads as one seamless surface
  // instead of Telegram's default light/white bottom bar bleeding through.
  try { if (typeof tg.setBottomBarColor === 'function') tg.setBottomBarColor('#08080d'); } catch (_) {}
  // NEW: full-screen mode (Bot API 8.0+ WebApp.requestFullscreen). Only
  // called if the client exposes it; does nothing on older clients.
  try { if (typeof tg.requestFullscreen === 'function') tg.requestFullscreen(); } catch (_) {}
  // NEW: keep CSS safe-area vars in sync with Telegram's own reported
  // insets (more accurate than the CSS env() fallback alone on some
  // Android clients). Falls back silently if contentSafeAreaInset is
  // unavailable on this client version.
  try {
    const applySafeArea = () => {
      const inset = tg.contentSafeAreaInset || tg.safeAreaInset;
      if (inset) {
        document.documentElement.style.setProperty('--safe-top', Math.max(inset.top || 0, 0) + 'px');
        document.documentElement.style.setProperty('--safe-bottom', Math.max(inset.bottom || 0, 0) + 'px');
      }
    };
    applySafeArea();
    if (typeof tg.onEvent === 'function') tg.onEvent('safeAreaChanged', applySafeArea);
  } catch (_) {}
}

/* ============================================================
   HOME SCREEN SHORTCUT (Bot API 8.0+)
   Prompts the user, once, to add the Mini App to their device's home
   screen — mirrors what large Mini Apps (games, shops) do on first
   launch. Only triggers when the platform actually supports it and the
   app isn't already added, and only after the user has been in the app
   a few seconds so the prompt doesn't compete with the initial loading
   screen. Never prompts twice in the same browser (tracked in
   localStorage, since checkHomeScreenStatus can return "unsupported" on
   some clients even when the shortcut already silently exists).
   ============================================================ */
function maybePromptHomeScreen() {
  if (!tg || typeof tg.addToHomeScreen !== 'function') return;
  try {
    if (localStorage.getItem('kino_home_screen_prompted') === '1') return;
  } catch (_) { /* localStorage unavailable — still safe to prompt once per session */ }

  const doPrompt = () => {
    try {
      tg.addToHomeScreen();
      localStorage.setItem('kino_home_screen_prompted', '1');
    } catch (_) {}
  };

  if (typeof tg.checkHomeScreenStatus === 'function') {
    try {
      tg.checkHomeScreenStatus((status) => {
        // status is one of: 'unsupported' | 'unknown' | 'added' | 'missed'
        if (status === 'missed' || status === 'unknown') doPrompt();
        else if (status === 'added') {
          try { localStorage.setItem('kino_home_screen_prompted', '1'); } catch (_) {}
        }
      });
    } catch (_) { /* older client signature — fall through without prompting blind */ }
  }
}

/* ============================================================
   GYROSCOPE / DEVICE MOTION (Bot API 8.0+ Gyroscope class)
   Subtle parallax tilt on the hero/detail poster art for a bit of depth,
   per the "sezilsa boldi" (just enough to notice) requirement — capped to
   a small rotation range so it never feels like a game controller.
   Starts only while a screen with a `.parallax-target` element is
   visible; stops automatically to save battery when there is none.
   ============================================================ */
const gyro = {
  active: false,
  x: 0,
  y: 0
};

function startGyroscope() {
  if (!tg || !tg.Gyroscope || gyro.active) return;
  try {
    tg.Gyroscope.start({ refresh_rate: 60 }, (started) => {
      if (!started) return;
      gyro.active = true;
      if (typeof tg.onEvent === 'function') {
        tg.onEvent('gyroscopeChanged', () => {
          // Clamp to a small range — this is meant to be barely noticeable,
          // not a full motion-control experience.
          gyro.x = Math.max(-1, Math.min(1, tg.Gyroscope.y || 0));
          gyro.y = Math.max(-1, Math.min(1, tg.Gyroscope.x || 0));
          applyParallax();
        });
      }
    });
  } catch (_) { /* Gyroscope unsupported on this client/device — no-op */ }
}

function stopGyroscope() {
  if (!tg || !tg.Gyroscope || !gyro.active) return;
  try { tg.Gyroscope.stop(); } catch (_) {}
  gyro.active = false;
  gyro.x = 0;
  gyro.y = 0;
}

function applyParallax() {
  const targets = document.querySelectorAll('.parallax-target');
  if (!targets.length) return;
  const rotateY = gyro.x * 4; // degrees, small on purpose
  const rotateX = -gyro.y * 4;
  targets.forEach((el) => {
    el.style.transform = `perspective(600px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg)`;
  });
}

/* ============================================================
   HAPTIC FEEDBACK — small central helper so every call site uses a
   consistent, intentional strength instead of ad-hoc 'light'/'medium'
   picks scattered around the file. Expanded per the 2026 spec to cover
   selection, success/warning/error notifications, and rigid/soft impacts
   everywhere a meaningful interaction happens (not just taps).
   ============================================================ */
const haptic = {
  light: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred('light'); } catch (_) {} },
  medium: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred('medium'); } catch (_) {} },
  heavy: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred('heavy'); } catch (_) {} },
  rigid: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred('rigid'); } catch (_) {} },
  soft: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred('soft'); } catch (_) {} },
  select: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.selectionChanged(); } catch (_) {} },
  success: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred('success'); } catch (_) {} },
  warning: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred('warning'); } catch (_) {} },
  error: () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred('error'); } catch (_) {} }
};

/* ============================================================
   NAV SOUND — short synthesized tones for the bottom-nav tabs
   ("navigatsiya tugmalari ... bosganda o'zgacha ovozlar chiqishi
   kerak"). Uses the Web Audio API to generate a tiny sine-wave blip per
   tap rather than shipping audio files — this keeps the bundle small and
   works instantly with no network fetch. Each nav tab gets a distinct
   pitch so switching tabs feels tactile and identifiable by ear, not
   just a single repeated beep.
   AudioContext is created lazily on first use (browsers block audio
   until a user gesture happens anyway) and reused afterward. Fails
   silently on any browser/webview that doesn't support the Web Audio
   API — sound is a nice-to-have, never a requirement for the tap to work.
   ============================================================ */
let audioCtx = null;
function getAudioCtx() {
  if (audioCtx) return audioCtx;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
    return audioCtx;
  } catch (_) {
    return null;
  }
}

function playTone(freq, durationMs = 70, volume = 0.05) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    // Exponential decay to silence — a hard stop would click/pop.
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
  } catch (_) { /* audio not available — silently skip, haptic still fires */ }
}

// One distinct pitch per bottom-nav tab, ordered low-to-high left-to-right
// to match their physical position (home ... profile), so the sound
// direction subtly reinforces which way the user navigated.
const NAV_TAB_TONES = Object.freeze({
  home: 523.25,      // C5
  search: 587.33,    // D5
  favorites: 659.25, // E5
  genres: 698.46,    // F5
  profile: 783.99    // G5
});

function playNavSound(tab) {
  playTone(NAV_TAB_TONES[tab] || 600, 65, 0.045);
}

/* ============================================================
   DEVICE STORAGE (Bot API 9.0+ WebApp.DeviceStorage)
   Persistent on-device key/value storage, used as the primary store for
   favorites/recent-views/settings with a transparent fallback to
   localStorage on older clients or desktop browsers where DeviceStorage
   isn't available — every call site below already goes through these
   two helpers, so the rest of the app never needs to know which backend
   is actually in use.
   ============================================================ */
function deviceStorageSet(key, value) {
  return new Promise((resolve) => {
    if (tg && tg.DeviceStorage && typeof tg.DeviceStorage.setItem === 'function') {
      try {
        tg.DeviceStorage.setItem(key, value, () => resolve(true));
        return;
      } catch (_) { /* fall through to localStorage */ }
    }
    try { localStorage.setItem(key, value); } catch (_) {}
    resolve(true);
  });
}

function deviceStorageGet(key) {
  return new Promise((resolve) => {
    if (tg && tg.DeviceStorage && typeof tg.DeviceStorage.getItem === 'function') {
      try {
        tg.DeviceStorage.getItem(key, (_err, value) => resolve(value || null));
        return;
      } catch (_) { /* fall through to localStorage */ }
    }
    try { resolve(localStorage.getItem(key)); } catch (_) { resolve(null); }
  });
}

/* ============================================================
   CONFIG / STATE
   ============================================================ */
const API_BASE = window.KINO_API_BASE || '';

const state = {
  allMovies: [],
  newMovies: [],
  popularMovies: [],
  favorites: loadFavoritesLocal(),
  favoritesSynced: false, // NEW: becomes true once server favorites load
  recentlyViewed: loadRecentlyViewed(), // NEW: "Davom ettirish" section source
  recentSearches: loadRecentSearches(), // NEW: for search suggestions
  activeTab: 'home',
  activeGenre: null,
  searchQuery: '',
  searchResults: null,
  favView: loadFavView(), // NEW: 'grid' | 'list'
  favSort: 'added', // NEW: 'added' | 'name' | 'year'
  loading: true,
  error: null
};

const els = {
  mainContent: document.getElementById('mainContent'),
  movieCountPill: document.getElementById('movieCountPill'),
  searchInput: document.getElementById('searchInput'),
  searchClear: document.getElementById('searchClear'),
  searchResultsCount: document.getElementById('searchResultsCount'),
  searchSuggest: document.getElementById('searchSuggest'),
  detailOverlay: document.getElementById('detailOverlay'),
  toast: document.getElementById('toast'),
  splashScreen: document.getElementById('splashScreen'),
  navItems: document.querySelectorAll('.nav-item')
};

/* ============================================================
   FAVORITES
   Local mirror (window.name) is kept as an instant, offline-first
   cache exactly as before — nothing here removes it. NEW: it is now
   backed by the real server-side favorites store (usersRepo, the
   same one the chat-side ⭐️ Sevimlilar flow already uses) whenever
   Telegram initData is available, so favorites now genuinely persist
   and match what the bot itself shows. If initData/auth isn't
   available for any reason, behavior silently falls back to the
   original local-only mode — nothing breaks.

   FIX: favorites/recent data used to live in window.name (favorites) and
   plain localStorage (recent views/searches). window.name is wiped the
   moment the WebView navigates or is recreated, and neither survives an
   app reinstall or a second device — Telegram's DeviceStorage (Bot API
   9.0+) is genuinely persistent on-device storage designed exactly for
   this, so everything below now goes through deviceStorageGet/Set (with
   an automatic localStorage fallback for older clients, defined near the
   top of this file). Reads/writes are fire-and-forget from the caller's
   perspective — state.* is updated synchronously for instant UI, and the
   persistence call happens alongside it without blocking rendering.
   ============================================================ */
function loadFavoritesLocal() {
  // Synchronous localStorage read used ONLY for the very first paint
  // (before boot() can await the async DeviceStorage read below) — kept
  // deliberately simple since it's immediately overwritten by
  // hydratePersistedState() once real storage responds.
  try { return JSON.parse(localStorage.getItem('kino_favorites') || '[]'); } catch (_) { return []; }
}
function saveFavoritesLocal() {
  const json = JSON.stringify(state.favorites);
  try { localStorage.setItem('kino_favorites', json); } catch (_) {}
  deviceStorageSet('kino_favorites', json);
}
function isFavorite(code) { return state.favorites.includes(code); }

// NEW: recently-viewed movies and recent searches — client-side UX
// polish (Mini App "Davom ettirish" rail and "Oxirgi qidiruvlar"), now
// backed by DeviceStorage the same way as favorites (see note above).
function loadRecentlyViewed() {
  try { return JSON.parse(localStorage.getItem('kino_recent') || '[]'); } catch (_) { return []; }
}
function saveRecentlyViewed(code) {
  state.recentlyViewed = [code, ...state.recentlyViewed.filter((c) => c !== code)].slice(0, 12);
  const json = JSON.stringify(state.recentlyViewed);
  try { localStorage.setItem('kino_recent', json); } catch (_) {}
  deviceStorageSet('kino_recent', json);
}
function loadRecentSearches() {
  try { return JSON.parse(localStorage.getItem('kino_recent_searches') || '[]'); } catch (_) { return []; }
}
function saveRecentSearch(q) {
  const trimmed = q.trim();
  if (!trimmed) return;
  state.recentSearches = [trimmed, ...state.recentSearches.filter((s) => s.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8);
  const json = JSON.stringify(state.recentSearches);
  try { localStorage.setItem('kino_recent_searches', json); } catch (_) {}
  deviceStorageSet('kino_recent_searches', json);
}

// NEW: async hydration from DeviceStorage, run once at boot. The
// synchronous localStorage reads above (loadFavoritesLocal etc.) already
// gave state.* a value for the very first paint; this call reconciles
// that with whatever DeviceStorage actually has — which is the real
// source of truth on any client that supports it — and re-renders the
// currently active tab if anything changed. Safe to call even when
// DeviceStorage is unavailable: deviceStorageGet() transparently falls
// back to localStorage, so this just re-confirms the same values.
async function hydratePersistedState() {
  const [favJson, recentJson, searchesJson] = await Promise.all([
    deviceStorageGet('kino_favorites'),
    deviceStorageGet('kino_recent'),
    deviceStorageGet('kino_recent_searches')
  ]);
  try { if (favJson) state.favorites = JSON.parse(favJson); } catch (_) {}
  try { if (recentJson) state.recentlyViewed = JSON.parse(recentJson); } catch (_) {}
  try { if (searchesJson) state.recentSearches = JSON.parse(searchesJson); } catch (_) {}
}
function loadFavView() {
  try { return localStorage.getItem('kino_fav_view') || 'grid'; } catch (_) { return 'grid'; }
}
function saveFavView(v) {
  try { localStorage.setItem('kino_fav_view', v); } catch (_) {}
}

/* ============================================================
   AUTH — Telegram initData, used only to talk to the new
   /api/favorites endpoints. Read-only header attach; nothing here
   changes how any existing endpoint is called.
   ============================================================ */
function authHeaders() {
  const initData = tg && tg.initData;
  return initData ? { Authorization: 'tma ' + initData } : null;
}

async function toggleFavorite(code) {
  const wasFav = isFavorite(code);
  // Optimistic local update first (instant UI feedback, exactly like
  // the original local-only implementation).
  if (wasFav) {
    state.favorites = state.favorites.filter((c) => c !== code);
  } else {
    state.favorites.push(code);
  }
  saveFavoritesLocal();

  // NEW: mirror the change to the server so it's visible to the bot's
  // own ⭐️ Sevimlilar flow too. Best-effort — if it fails (no auth,
  // offline), the local state above already reflects the user's action.
  const headers = authHeaders();
  if (!headers) return;
  try {
    if (wasFav) {
      await fetch(API_BASE + '/api/favorites/' + encodeURIComponent(code), { method: 'DELETE', headers });
    } else {
      await fetch(API_BASE + '/api/favorites', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
    }
  } catch (_) { /* local state already updated; sync will retry next load */ }
}

async function syncFavoritesFromServer() {
  const headers = authHeaders();
  if (!headers) return;
  try {
    const res = await fetch(API_BASE + '/api/favorites', { headers });
    if (!res.ok) return;
    const data = await res.json();
    state.favorites = (data.movies || []).map((m) => m.code);
    state.favoritesSynced = true;
    saveFavoritesLocal();
  } catch (_) { /* keep local mirror as-is */ }
}

/* ============================================================
   API
   All original endpoints/functions are kept with identical
   signatures (apiGet, fetchHome, fetchSearch, fetchMovie) so
   nothing that already depends on their shape breaks.

   FIX: apiGet previously sent no Authorization header at all, so the
   backend's mandatory-subscription check (added in src/api/server.js)
   could never identify the calling user and silently let every request
   through unauthenticated. Every read now carries the same `tma
   <initData>` header used by the favorites endpoints, so subscription
   enforcement actually applies to movie browsing too.
   ============================================================ */
async function apiGet(path) {
  const headers = authHeaders() || undefined;
  const res = await fetch(API_BASE + path, { headers });
  if (res.status === 403) {
    const body = await res.json().catch(() => ({}));
    if (body.error === 'subscription_required') {
      renderSubscriptionRequired(body.channels || []);
      throw new Error('subscription_required');
    }
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `So'rov xatosi (${res.status})`);
  }
  return res.json();
}

async function fetchHome() {
  const [allRes, newRes, popularRes] = await Promise.all([
    apiGet('/api/movies?limit=200'),
    apiGet('/api/movies?sort=newest&limit=20'),
    apiGet('/api/movies?sort=popular&limit=20')
  ]);
  state.allMovies = allRes.movies;
  state.newMovies = newRes.movies;
  state.popularMovies = popularRes.movies;
}

async function fetchSearch(query) {
  const res = await apiGet('/api/movies/search?q=' + encodeURIComponent(query));
  return res.movies;
}

async function fetchMovie(code) {
  const res = await apiGet('/api/movies/' + encodeURIComponent(code));
  return res.movie;
}

/* ============================================================
   RENDER HELPERS
   ============================================================ */
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Wraps a leading emoji glyph (optionally followed by more emoji, e.g. a
 * flag+arrow combo) in <span class="emoji-premium">, so the CSS glow
 * defined for that class (see :root --emoji-glow in style.css) applies
 * ONLY to the icon and never bleeds onto the surrounding label text.
 * Used throughout section headers / badges / tags per the requirement
 * "barcha oddiy emojilarni premium emojilarga oxshatib beza". Safe to
 * call on a string with no leading emoji — it's returned unchanged.
 */
const LEADING_EMOJI_RE = /^(\p{Extended_Pictographic}(?:\u200d\p{Extended_Pictographic}|\uFE0F)*\s*)+/u;
function premiumEmoji(text) {
  const str = String(text || '');
  const match = str.match(LEADING_EMOJI_RE);
  if (!match) return escapeHtml(str);
  const emojiPart = match[0];
  const rest = str.slice(emojiPart.length);
  return `<span class="emoji-premium">${emojiPart}</span>${escapeHtml(rest)}`;
}

function fmtList(value) {
  if (!value) return '';
  return Array.isArray(value) ? value.join(', ') : String(value);
}

function fmtViews(n) {
  const v = n || 0;
  if (v >= 1000000) return (v / 1000000).toFixed(1) + 'M';
  if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
  return String(v);
}

// NEW: relative "is this movie new" check, reusing the existing
// uploaded_at field the API already returns — no backend change.
function isRecentlyAdded(movie) {
  if (!movie.uploaded_at) return false;
  const days = (Date.now() - new Date(movie.uploaded_at).getTime()) / 86400000;
  return days >= 0 && days <= 7;
}

function posterOrPlaceholder(movie, size) {
  if (movie.poster_url) {
    return `<img src="${escapeHtml(movie.poster_url)}" alt="" loading="lazy">`;
  }
  return `<div class="${size === 'lg' ? 'no-poster-lg' : 'no-poster'}">🎬</div>`;
}

function cardHtml(movie, staggerIndex) {
  const yearMeta = movie.year ? `<span>${movie.year}</span>` : '';
  const qualityBadge = movie.quality ? `<div class="card-quality">${escapeHtml(movie.quality)}</div>` : '';
  const newBadge = isRecentlyAdded(movie) ? `<div class="card-new-badge">YANGI</div>` : '';
  const favMark = isFavorite(movie.code) ? `<div class="card-fav-mark">★</div>` : '';
  const styleAttr = staggerIndex !== undefined ? ` style="--stagger-index:${staggerIndex}"` : '';
  return `
    <div class="card stagger-item" data-code="${escapeHtml(movie.code)}"${styleAttr}>
      <div class="card-poster">
        ${posterOrPlaceholder(movie)}
        ${qualityBadge}
        ${newBadge}
        ${favMark}
        <div class="card-views">👁 ${fmtViews(movie.views)}</div>
      </div>
      <div class="card-body">
        <div class="card-title">${escapeHtml(movie.name)}</div>
        <div class="card-meta">${yearMeta}<span class="dot">•</span><span>${escapeHtml(movie.code)}</span></div>
      </div>
    </div>`;
}

/**
 * Renders a rail that auto-scrolls right-to-left continuously and loops
 * seamlessly, per the requirement: "trenddagi kinolar va yangi
 * qo'shilganlar bo'limidagi kinolar o'ngdan chapga qarab uzluksiz
 * harakatlanib, aylanib turishi kerak" with a faint neon glow traveling
 * around the rail's edge.
 *
 * SEAMLESS LOOP TECHNIQUE: the card list is duplicated once into a single
 * "track" div. The CSS animation (.marquee-track, see style.css) slides
 * the whole track left by exactly -50% of its own width — since the
 * content is duplicated, -50% lands precisely where the second (identical)
 * copy begins, so the animation can jump back to 0% with no visible seam.
 * This only works because both halves are pixel-identical, which is why
 * cardHtml() is called with the same movies array twice rather than
 * trying to clone DOM nodes at runtime.
 *
 * The rail always keeps auto-scrolling (no pause-on-touch — see the FIX
 * note on .rail-marquee-frame in style.css for why that caused the
 * animation to get permanently stuck on mobile). Tapping a card to open
 * it works regardless, since bindCardClicks binds independently of the
 * animation.
 *
 * @param {object} [opts]
 * @param {'trending'|'new'} [opts.speed] - selects the animation speed
 *   variant. 'new' runs 1.15x faster than 'trending' (see
 *   .marquee-track--fast in style.css), per the requirement that New
 *   Movies visibly move quicker than Trending.
 */
let marqueeIdCounter = 0;
function marqueeRailHtml(movies, opts = {}) {
  const cardsHtml = movies.map((m, i) => cardHtml(m, i)).join('');
  // "o'rtacha tezlikda" (average speed): 30px/sec for Trending. New
  // Movies runs 1.15x faster per the explicit requirement.
  const speedPxPerSec = opts.speed === 'new' ? 34.5 : 30;
  const trackId = `marquee-${++marqueeIdCounter}`;
  // marquee-track--fast is only consumed by the CSS fallback animation
  // (see .marquee-track-css-fallback.marquee-track--fast in style.css) —
  // the JS-driven path reads data-speed instead. Both are set here so
  // whichever mechanism ends up actually running gets the right relative
  // speed for New Movies vs Trending.
  const fastClass = opts.speed === 'new' ? ' marquee-track--fast' : '';
  return `
    <div class="rail-marquee-frame">
      <div class="rail rail-marquee">
        <div class="marquee-track${fastClass}" id="${trackId}" data-speed="${speedPxPerSec}">${cardsHtml}${cardsHtml}</div>
      </div>
    </div>`;
}

/**
 * Drives every .marquee-track on screen via requestAnimationFrame instead
 * of a CSS @keyframes animation.
 *
 * FIX: the CSS-only version ("marqueeScroll" keyframes, translateX(0) ->
 * translateX(-50%)) reportedly never visibly moved at all in the actual
 * Telegram WebView, despite being correct CSS. rAF-driven transforms sidestep
 * whatever engine-specific quirk caused that (likely something in how the
 * WebView engine's compositor was handling an infinite CSS animation
 * combined with the containing card's own `.stagger-item` entrance
 * animation) — this is now 100% imperative JS with no dependency on CSS
 * animation timing/compositing at all, which is the most reliable
 * approach when a specific engine won't cooperate.
 *
 * Speed is expressed in px/second (data-speed) so it plays back the same
 * regardless of frame rate — each frame advances by
 * speed * (deltaTime / 1000), not a fixed pixel amount.
 *
 * Looping: each track's content is duplicated (see marqueeRailHtml), so
 * once the scroll position passes half of the track's total scrollWidth,
 * it wraps back by subtracting that half — since both halves are
 * pixel-identical, the wrap is invisible.
 */
const activeMarquees = new Map(); // trackId -> { el, x, speed, halfWidth }
let marqueeRafId = null;

function initMarquees() {
  stopMarquees();

  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const tracks = Array.from(document.querySelectorAll('.marquee-track[data-speed]'));
  if (tracks.length === 0) return;

  // FIX: reading el.scrollWidth synchronously right after innerHTML is
  // assigned can return 0 (or a stale/collapsed value) in some WebView
  // engines, because the browser hasn't necessarily run layout yet at
  // that exact point — innerHTML assignment schedules a layout, it
  // doesn't force one everywhere. That made initMarquees() silently
  // register zero tracks (halfWidth of 0 was treated as "not laid out
  // yet, skip"), so the whole animation loop below never started at all
  // — exactly the reported "umuman harakatlanmayapti" (not animating at
  // all) bug. Measuring inside a requestAnimationFrame callback
  // guarantees a layout pass has already happened by the time we read
  // scrollWidth, since rAF always runs after the browser's next paint.
  // A short retry loop covers the rare case a single frame still isn't
  // enough (e.g. web fonts still swapping in and reflowing text width).
  requestAnimationFrame(() => attemptMeasure(tracks, 0));
}

function attemptMeasure(tracks, retryCount) {
  const measured = [];
  for (const el of tracks) {
    if (!el.isConnected) continue;
    const halfWidth = el.scrollWidth / 2;
    if (halfWidth > 0 && isFinite(halfWidth)) {
      measured.push({ el, halfWidth });
    }
  }

  if (measured.length === 0 && retryCount < 10) {
    // Still not laid out — try again next frame. 10 frames is ~160ms at
    // 60fps, comfortably covering any reasonable layout/font-swap delay
    // without risking an infinite retry loop if something is genuinely
    // wrong (e.g. the track has display:none for some unrelated reason).
    requestAnimationFrame(() => attemptMeasure(tracks, retryCount + 1));
    return;
  }

  if (measured.length === 0) {
    console.warn('[marquee] Could not measure any track after 10 frames — falling back to CSS animation.', tracks.length, 'tracks found');
    // Second, independent animation mechanism: plain CSS @keyframes
    // instead of a JS transform loop. See .marquee-track-css-fallback in
    // style.css. This never depends on scrollWidth/layout timing at all,
    // so it's a genuinely different failure mode than what just happened.
    tracks.forEach((el) => el.classList.add('marquee-track-css-fallback'));
    return;
  }

  for (const { el, halfWidth } of measured) {
    activeMarquees.set(el.id, {
      el,
      x: 0,
      speed: parseFloat(el.dataset.speed) || 30,
      halfWidth
    });
  }

  startMarqueeLoop();
}

function startMarqueeLoop() {
  if (activeMarquees.size === 0 || marqueeRafId !== null) return;

  // Watchdog: snapshot each track's starting x position, then check back
  // in 1.5s whether it actually moved. Covers a different failure mode
  // than the scrollWidth-measurement retries above — this catches cases
  // where measurement succeeded but the animation loop itself somehow
  // never advanced (e.g. requestAnimationFrame being throttled/paused by
  // the WebView in some circumstance). Falls back to the independent
  // CSS @keyframes animation if so, same as the measurement-failure path.
  const watchdogSnapshot = new Map();
  activeMarquees.forEach((m, id) => watchdogSnapshot.set(id, m.x));
  setTimeout(() => {
    let anyMoved = false;
    activeMarquees.forEach((m, id) => {
      if (watchdogSnapshot.has(id) && m.x !== watchdogSnapshot.get(id)) anyMoved = true;
    });
    if (!anyMoved && activeMarquees.size > 0) {
      console.warn('[marquee] JS animation loop did not advance after 1.5s — falling back to CSS animation.');
      activeMarquees.forEach((m) => {
        m.el.style.transform = '';
        m.el.classList.add('marquee-track-css-fallback');
      });
      stopMarquees();
    }
  }, 1500);

  let lastTs = null;
  const tick = (ts) => {
    if (lastTs === null) lastTs = ts;
    const deltaSec = Math.min((ts - lastTs) / 1000, 0.1); // clamp so a dropped/backgrounded frame doesn't jump
    lastTs = ts;

    activeMarquees.forEach((m) => {
      // Element may have been removed from the DOM by a re-render since
      // the last frame (tab switch, genre change, etc.) — drop it instead
      // of animating a detached node forever.
      if (!m.el.isConnected) {
        activeMarquees.delete(m.el.id);
        return;
      }
      m.x -= m.speed * deltaSec;
      if (m.x <= -m.halfWidth) m.x += m.halfWidth;
      m.el.style.transform = `translateX(${m.x}px)`;
    });

    if (activeMarquees.size > 0) {
      marqueeRafId = requestAnimationFrame(tick);
    } else {
      marqueeRafId = null;
    }
  };
  marqueeRafId = requestAnimationFrame(tick);
}

function stopMarquees() {
  if (marqueeRafId !== null) {
    cancelAnimationFrame(marqueeRafId);
    marqueeRafId = null;
  }
  activeMarquees.clear();
}

function skeletonRail(count) {
  return Array.from({ length: count }).map(() => `
    <div class="skel-card">
      <div class="skeleton skel-poster"></div>
      <div class="skeleton skel-line" style="width:90%"></div>
      <div class="skeleton skel-line" style="width:50%"></div>
    </div>`).join('');
}

function extractGenres(movies) {
  const set = new Set();
  for (const m of movies) {
    const list = Array.isArray(m.genres) ? m.genres : (m.genres ? [m.genres] : []);
    list.forEach((g) => set.add(g));
  }
  return Array.from(set).slice(0, 10);
}

// NEW: icon per genre for the premium genre-card grid. Falls back to a
// generic clapper icon for anything unlisted, so any genre string coming
// from the existing data still renders correctly.
const GENRE_ICONS = {
  'Jangari': '🔥', 'Aksiya': '🔥', 'Komediya': '😂', 'Drama': '🎭',
  'Fantastika': '🚀', 'Fantaziya': '🪄', 'Dahshat': '👻', 'Qo\'rqinchli': '👻',
  'Romantik': '❤️', 'Sarguzasht': '🗺️', 'Jinoyat': '🕵️', 'Trller': '😱',
  'Triller': '😱', 'Multfilm': '🎨', 'Animatsiya': '🎨', 'Tarixiy': '📜',
  'Musiqiy': '🎵', 'Hujjatli': '📷', 'Oilaviy': '👨‍👩‍👧'
};
function genreIcon(g) { return GENRE_ICONS[g] || '🎬'; }

/* ============================================================
   SCREENS
   ============================================================ */
function renderLoading() {
  els.mainContent.innerHTML = `
    <div class="hero skeleton" style="min-height:210px;"></div>
    <div class="section">
      <div class="section-header"><div class="section-title"><span class="accent-bar"></span>Yuklanmoqda</div></div>
      <div class="rail">${skeletonRail(4)}</div>
    </div>
    <div class="section">
      <div class="section-header"><div class="section-title"><span class="accent-bar"></span>Yuklanmoqda</div></div>
      <div class="rail">${skeletonRail(4)}</div>
    </div>`;
}

function renderError(message, onRetry) {
  els.mainContent.innerHTML = `
    <div class="state-panel fade-in">
      <div class="state-icon">⚠️</div>
      <div class="state-title">Ulanishda xatolik</div>
      <div class="state-sub">${escapeHtml(message || "Ma'lumotlarni yuklab bo'lmadi. Internetni tekshiring.")}</div>
      <button class="btn-retry" id="retryBtn">↻ Qayta urinish</button>
    </div>`;
  document.getElementById('retryBtn').addEventListener('click', () => { haptic.medium(); onRetry(); });
}

function renderOffline() {
  els.mainContent.innerHTML = `
    <div class="state-panel fade-in">
      <div class="state-icon">📡</div>
      <div class="state-title">Internet aloqasi yo'q</div>
      <div class="state-sub">Ulanish tiklanganda avtomatik yangilanadi.</div>
      <button class="btn-retry" id="retryBtn">↻ Qayta urinish</button>
    </div>`;
  document.getElementById('retryBtn').addEventListener('click', () => { haptic.medium(); boot(); });
}

function renderEmpty(title, sub) {
  return `
    <div class="state-panel fade-in">
      <div class="state-icon">🗂</div>
      <div class="state-title">${escapeHtml(title)}</div>
      <div class="state-sub">${escapeHtml(sub)}</div>
    </div>`;
}

// NEW: mandatory-subscription gate for the Mini App itself. Rendered
// whenever the backend answers a data request with 403
// {error:'subscription_required'} (see apiGet above) — mirrors the bot's
// own subscriptionGuard screen so the requirement is enforced consistently
// whether the user is in the chat or inside the Mini App.
function renderSubscriptionRequired(channels) {
  haptic.warning();
  const TYPE_ICONS = { public: '🌐', private: '🔒', join_request: '🙋', group: '👥' };
  els.mainContent.innerHTML = `
    <div class="state-panel fade-in">
      <div class="state-icon">📢</div>
      <div class="state-title">Majburiy obuna</div>
      <div class="state-sub">Botdan foydalanish uchun quyidagi kanal/guruhlarga a'zo bo'ling, so'ng "Tekshirish" tugmasini bosing.</div>
      <div class="sub-channel-list">
        ${channels.map((c) => `
          <a class="sub-channel-item" href="${escapeHtml(c.url)}" target="_blank" rel="noopener">
            <span class="sub-channel-icon">${TYPE_ICONS[c.type] || '📢'}</span>
            <span class="sub-channel-title">${escapeHtml(c.title)}</span>
            <span class="sub-channel-arrow">→</span>
          </a>`).join('')}
      </div>
      <button class="btn-retry" id="subRecheckBtn" style="margin-top:16px;">✅ Tekshirish</button>
    </div>`;

  const btn = document.getElementById('subRecheckBtn');
  if (btn) {
    btn.addEventListener('click', async () => {
      haptic.medium();
      btn.textContent = 'Tekshirilmoqda...';
      btn.disabled = true;
      try {
        const status = await apiGet('/api/subscription');
        if (status.subscribed) {
          haptic.success();
          await boot();
        } else {
          renderSubscriptionRequired(status.channels || channels);
        }
      } catch (_) {
        btn.textContent = '✅ Tekshirish';
        btn.disabled = false;
      }
    });
  }
}

// NEW: featured hero using a real movie backdrop (the most-viewed movie),
// with working "Tomosha qilish" / "Sevimlilar" buttons per prompt 2. Falls
// back to the original ambient hero (unchanged copy/markup) whenever there
// is no movie to feature yet, e.g. an empty catalog or still loading.
function heroHtml() {
  const featured = state.popularMovies[0] || state.allMovies[0];
  const total = state.allMovies.length;

  if (!featured) {
    return `
      <div class="hero scanline-wrap fade-in">
        <div class="hero-content">
          <div class="hero-eyebrow">● ONLINE — BAZA FAOL</div>
          <div class="hero-title">Minglab kino,<br>bitta terminal.</div>
          <div class="hero-sub">${total} ta film mavjud. Kod yoki nom bo'yicha qidiring, sevimlilarga qo'shing.</div>
        </div>
      </div>`;
  }

  const fav = isFavorite(featured.code);
  const backdrop = featured.poster_url ? `<img class="hero-backdrop" src="${escapeHtml(featured.poster_url)}" alt="" loading="lazy">` : '';
  return `
    <div class="hero hero-featured fade-in" data-hero-code="${escapeHtml(featured.code)}">
      ${backdrop}
      <div class="hero-content">
        <div class="hero-badge-row">
          ${featured.quality ? `<div class="hero-badge">${escapeHtml(featured.quality)}</div>` : ''}
          ${featured.year ? `<div class="hero-badge">${escapeHtml(featured.year)}</div>` : ''}
          <div class="hero-badge rating">👁 ${fmtViews(featured.views)}</div>
        </div>
        <div class="hero-eyebrow">🔥 BUGUNGI TANLOV</div>
        <div class="hero-title">${escapeHtml(featured.name)}</div>
        <div class="hero-sub">${escapeHtml((featured.description || `${total} ta film mavjud. Kod yoki nom bo'yicha qidiring.`).slice(0, 110))}</div>
        <div class="hero-actions">
          <button class="btn-primary hero-btn-play" id="heroPlayBtn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            Tomosha qilish
          </button>
          <button class="hero-btn-fav ${fav ? 'is-fav' : ''}" id="heroFavBtn">${fav ? '★' : '☆'}</button>
        </div>
      </div>
    </div>`;
}

function bindHeroEvents() {
  const heroEl = document.querySelector('[data-hero-code]');
  if (!heroEl) return;
  const code = heroEl.dataset.heroCode;

  const playBtn = document.getElementById('heroPlayBtn');
  // FIX: this used to call sendMovieAction('send_movie', code) directly,
  // which skipped straight to delivering the raw video file with no
  // poster/cast/description card shown first — inconsistent with every
  // other "open a movie" path in the app (search results, genre grid,
  // favorites, etc. all open the info card first). Changed to
  // 'open_movie' so the hero's play button behaves exactly like tapping
  // any other movie card: show the card, and the user taps "Yuklab olish"
  // on it if they actually want the video file.
  if (playBtn) playBtn.addEventListener('click', () => sendMovieAction('open_movie', code));

  const favBtn = document.getElementById('heroFavBtn');
  if (favBtn) favBtn.addEventListener('click', (e) => {
    haptic.medium();
    // FIX: previously `await toggleFavorite(code)` ran BEFORE the button's
    // own visual state changed, so on a slow/stalled network the tap
    // appeared to do nothing until the fetch resolved (or silently failed
    // and never visibly updated at all — "bosilgandan song botni
    // yangilamasa bosilgani korinmayabdi"). toggleFavorite() already
    // updates state.favorites synchronously before it ever touches the
    // network (see its "optimistic local update first" comment), so the
    // button can and should reflect that instantly; the network call
    // underneath is fire-and-forget from the UI's perspective.
    const btn = e.currentTarget;
    toggleFavorite(code); // not awaited — state.favorites is already updated by the time this line returns control
    const nowFav = isFavorite(code);
    btn.classList.toggle('is-fav', nowFav);
    btn.textContent = nowFav ? '★' : '☆';
    btn.classList.remove('fav-pop'); // restart animation even on rapid re-taps
    void btn.offsetWidth; // force reflow so the removed class re-triggers
    btn.classList.add('fav-pop');
    showToast(nowFav ? "⭐ Sevimlilarga qo'shildi" : '💔 Sevimlilardan olib tashlandi');
  });
}

/**
 * Re-renders the home screen with a smooth cross-fade instead of the
 * instant DOM replacement renderHome() does on its own — fixes "u janrdan
 * bu janrga otganda ekran pirpirab ketmoqda" (switching genres flashed/
 * flickered because innerHTML was replaced in a single synchronous step
 * with zero transition). Fades mainContent out, swaps the content while
 * invisible, then fades back in. Only used for genre-triggered
 * re-renders — the very first paint on boot() still calls renderHome()
 * directly for an instant initial display (a fade-in there would only
 * add unnecessary delay to first load).
 */
/**
 * "Fade Through" transition: fades #mainContent out, swaps its content
 * (via the given render function) while invisible, then fades back in.
 * This is the general-purpose version of what was previously
 * renderHomeSmooth() — now used for ANY mainContent screen swap, not just
 * genre switching, per "Pastki menyu (Bottom Navigation): Fade Through"
 * and the broader requirement that screen changes never show a raw
 * instant flash/flicker.
 *
 * @param {() => void} renderFn - synchronously replaces mainContent's
 *   innerHTML and rebinds its event listeners (e.g. renderHome,
 *   renderFavoritesScreen, renderProfile, etc.)
 */
let fadeThroughGeneration = 0;
function fadeThroughContent(renderFn) {
  const myGeneration = ++fadeThroughGeneration;
  els.mainContent.classList.add('content-fade-out');
  setTimeout(() => {
    // A newer transition was requested while this one was mid-flight
    // (e.g. the user tapped a second genre chip before the first tap's
    // fade-out finished) — bail out entirely rather than render stale
    // content and fight the newer transition for control of the DOM/
    // opacity classes. This is what fixed "janrlarga qo'shgan
    // animatsiyang botni battar buzib qo'ygan": rapid taps used to queue
    // up multiple renders that all fired in sequence, each one yanking
    // the screen back to a different genre and re-triggering the fade,
    // which read as the screen flashing repeatedly instead of smoothly
    // landing on the genre actually tapped last.
    if (myGeneration !== fadeThroughGeneration) return;

    renderFn();
    els.mainContent.classList.remove('content-fade-out');
    els.mainContent.classList.add('content-fade-in');
    setTimeout(() => {
      if (myGeneration === fadeThroughGeneration) {
        els.mainContent.classList.remove('content-fade-in');
      }
    }, 220);
  }, 140);
}

function renderHomeSmooth() {
  fadeThroughContent(renderHome);
}

function renderHome() {
  const genres = extractGenres(state.allMovies);
  const total = state.allMovies.length;

  const chipsHtml = genres.length ? `
    <div class="chip-row">
      <div class="chip ${!state.activeGenre ? 'active' : ''}" data-genre="">Hammasi</div>
      ${genres.map((g) => `<div class="chip ${state.activeGenre === g ? 'active' : ''}" data-genre="${escapeHtml(g)}">${escapeHtml(g)}</div>`).join('')}
    </div>` : '';

  let filteredGrid = state.allMovies;
  if (state.activeGenre) {
    filteredGrid = state.allMovies.filter((m) => {
      const list = Array.isArray(m.genres) ? m.genres : (m.genres ? [m.genres] : []);
      return list.includes(state.activeGenre);
    });
  }

  // NEW: "Siz uchun tavsiya" — a lightweight, purely client-side
  // recommendation: movies sharing a genre with the user's favorites,
  // excluding favorites themselves. No backend change; degrades to
  // nothing (section omitted) if there isn't enough signal.
  const recommended = buildRecommendations().slice(0, 10);

  // FIX: previously the Trending/New/Recommended rails always showed
  // ALL movies regardless of the selected genre chip — only the bottom
  // "Barcha kinolar" grid actually respected state.activeGenre. That
  // made genre filtering look completely broken: a user would tap
  // "Drama" and still see action movies in the rails above. When a
  // genre is active, those unrelated rails are hidden entirely and only
  // the filtered grid is shown, so the whole screen reflects the filter.
  const isFiltering = Boolean(state.activeGenre);

  els.mainContent.innerHTML = `
    ${heroHtml()}

    ${chipsHtml}

    ${(!isFiltering && state.popularMovies.length) ? `
    <div class="section">
      <div class="section-header">
        <div class="section-title"><span class="accent-bar"></span>${premiumEmoji('🔥 Trenddagi kinolar')}</div>
        <div class="section-count">${state.popularMovies.length} FILM</div>
      </div>
      ${marqueeRailHtml(state.popularMovies)}
    </div>` : ''}

    ${(!isFiltering && state.newMovies.length) ? `
    <div class="section">
      <div class="section-header">
        <div class="section-title"><span class="accent-bar"></span>${premiumEmoji("🆕 Yangi qo'shilganlar")}</div>
        <div class="section-count">${state.newMovies.length} FILM</div>
      </div>
      ${marqueeRailHtml(state.newMovies, { speed: 'new' })}
    </div>` : ''}

    ${(!isFiltering && recommended.length) ? `
    <div class="section">
      <div class="section-header">
        <div class="section-title"><span class="accent-bar"></span>${premiumEmoji('❤️ Siz uchun tavsiya')}</div>
        <div class="section-count">${recommended.length} FILM</div>
      </div>
      <div class="rail">${recommended.map((m, i) => cardHtml(m, i)).join('')}</div>
    </div>` : ''}

    <div class="section">
      <div class="section-header">
        <div class="section-title"><span class="accent-bar"></span>${state.activeGenre ? escapeHtml(state.activeGenre) : 'Barcha kinolar'}</div>
        <div class="section-count">${filteredGrid.length} FILM</div>
      </div>
      ${filteredGrid.length
        ? `<div class="grid">${filteredGrid.map((m, i) => cardHtml(m, i % 12)).join('')}</div>`
        : renderEmpty('Kinolar topilmadi', "Bu janrda hozircha kino yo'q.")}
    </div>`;

  bindCardClicks();
  bindHeroEvents();
  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      haptic.select();
      state.activeGenre = chip.dataset.genre || null;
      renderHomeSmooth();
    });
  });

  // Start (or restart) the JS-driven marquee animation now that the rails
  // are in the DOM. requestAnimationFrame inside initMarquees() naturally
  // waits for the browser's next paint, by which point layout has already
  // run and scrollWidth reflects the real card sizes (card width is fixed
  // via CSS, not dependent on image load, so no further delay is needed).
  initMarquees();
}

function buildRecommendations() {
  if (!state.favorites.length) return [];
  const favMovies = state.allMovies.filter((m) => state.favorites.includes(m.code));
  const favGenres = new Set();
  favMovies.forEach((m) => (Array.isArray(m.genres) ? m.genres : (m.genres ? [m.genres] : [])).forEach((g) => favGenres.add(g)));
  if (!favGenres.size) return [];

  // FIX: previously ranked purely by "shares at least one genre with any
  // favorite", with no further ordering — if the catalog is small or
  // many movies share a common genre (e.g. most things are tagged
  // "Drama"), that made "Tavsiya etiladigan" look indistinguishable from
  // "every movie in the catalog", which is what was reported. Now scores
  // each candidate by how many of the user's favorite-genres it actually
  // shares (a movie matching 3 of the user's favorite genres is a much
  // stronger recommendation than one matching only 1) and sorts
  // strongest matches first, so the top of the list is genuinely the
  // best-fit content rather than an arbitrary catalog-order slice.
  const scored = state.allMovies
    .filter((m) => !state.favorites.includes(m.code))
    .map((m) => {
      const list = Array.isArray(m.genres) ? m.genres : (m.genres ? [m.genres] : []);
      const matchCount = list.filter((g) => favGenres.has(g)).length;
      return { movie: m, matchCount };
    })
    .filter((entry) => entry.matchCount > 0)
    .sort((a, b) => b.matchCount - a.matchCount);

  return scored.map((entry) => entry.movie);
}

function renderTabSection(title, movies, emptyTitle, emptySub) {
  els.mainContent.innerHTML = `
    <div class="section" style="margin-top:18px;">
      <div class="section-header">
        <div class="section-title"><span class="accent-bar"></span>${premiumEmoji(title)}</div>
        <div class="section-count">${movies.length} FILM</div>
      </div>
      ${movies.length ? `<div class="grid">${movies.map((m, i) => cardHtml(m, i % 12)).join('')}</div>` : renderEmpty(emptyTitle, emptySub)}
    </div>`;
  bindCardClicks();
}

// NEW: dedicated premium Genres tab (prompt 2 "Janrlar" — was previously
// only a filter chip row; now also its own full-screen grid of genre
// cards, derived from the same existing movie genre data).
function renderGenres() {
  const genres = extractGenres(state.allMovies);
  const counts = {};
  state.allMovies.forEach((m) => {
    const list = Array.isArray(m.genres) ? m.genres : (m.genres ? [m.genres] : []);
    list.forEach((g) => { counts[g] = (counts[g] || 0) + 1; });
  });

  els.mainContent.innerHTML = `
    <div class="section" style="margin-top:18px;">
      <div class="section-header">
        <div class="section-title"><span class="accent-bar"></span>${premiumEmoji('🎭 Janrlar')}</div>
        <div class="section-count">${genres.length} TA</div>
      </div>
      ${genres.length ? `
      <div class="genre-grid">
        ${genres.map((g) => `
          <div class="genre-card stagger-item" data-genre="${escapeHtml(g)}">
            <div class="genre-card-icon">${genreIcon(g)}</div>
            <div class="genre-card-name">${escapeHtml(g)}</div>
            <div class="genre-card-count">${counts[g] || 0} ta kino</div>
          </div>`).join('')}
      </div>` : renderEmpty("Janrlar yo'q", 'Hozircha janr ma\'lumoti kiritilmagan.')}
    </div>`;

  document.querySelectorAll('.genre-card').forEach((card) => {
    card.addEventListener('click', () => {
      haptic.medium();
      state.activeGenre = card.dataset.genre;
      state.activeTab = 'home';
      els.navItems.forEach((item) => item.classList.toggle('active', item.dataset.tab === 'home'));
      renderHomeSmooth();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

// NEW: Favorites tab backed by real state.favorites (now server-synced),
// with grid/list toggle and sorting per prompt 2.
function renderFavorites() {
  let movies = state.allMovies.filter((m) => state.favorites.includes(m.code));

  if (state.favSort === 'name') {
    movies = [...movies].sort((a, b) => a.name.localeCompare(b.name));
  } else if (state.favSort === 'year') {
    movies = [...movies].sort((a, b) => (b.year || 0) - (a.year || 0));
  }
  // 'added' keeps state.favorites order (most-recently-added first is
  // already how toggleFavorite pushes new entries onto the array... but
  // we display newest-first, so reverse the filtered result for that case).
  if (state.favSort === 'added') {
    const order = state.favorites;
    movies = [...movies].sort((a, b) => order.indexOf(b.code) - order.indexOf(a.code));
  }

  const toolbar = `
    <div class="fav-toolbar">
      <div class="fav-toolbar-group">
        <div class="fav-toggle-btn ${state.favView === 'grid' ? 'active' : ''}" id="favViewGrid" title="Grid">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
        </div>
        <div class="fav-toggle-btn ${state.favView === 'list' ? 'active' : ''}" id="favViewList" title="List">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </div>
      </div>
      <select class="fav-sort-select" id="favSortSelect">
        <option value="added" ${state.favSort === 'added' ? 'selected' : ''}>Qo'shilgan (yangi)</option>
        <option value="name" ${state.favSort === 'name' ? 'selected' : ''}>Nomi bo'yicha</option>
        <option value="year" ${state.favSort === 'year' ? 'selected' : ''}>Yili bo'yicha</option>
      </select>
    </div>`;

  if (!movies.length) {
    els.mainContent.innerHTML = `
      <div class="section" style="margin-top:18px;">
        <div class="section-header"><div class="section-title"><span class="accent-bar"></span>${premiumEmoji('❤️ Sevimlilar')}</div></div>
        ${renderEmpty("Sevimlilar bo'sh", "Kino ustidagi ☆ tugmasini bosib, sevimlilarga qo'shing.")}
      </div>`;
    return;
  }

  const body = state.favView === 'list'
    ? movies.map((m) => listRowHtml(m)).join('')
    : `<div class="grid" style="padding-top:2px;">${movies.map((m, i) => cardHtml(m, i % 12)).join('')}</div>`;

  els.mainContent.innerHTML = `
    <div class="section" style="margin-top:18px;">
      <div class="section-header">
        <div class="section-title"><span class="accent-bar"></span>${premiumEmoji('❤️ Sevimlilar')}</div>
        <div class="section-count">${movies.length} FILM</div>
      </div>
      ${toolbar}
      ${body}
    </div>`;

  document.getElementById('favViewGrid').addEventListener('click', () => { haptic.select(); state.favView = 'grid'; saveFavView('grid'); renderFavorites(); });
  document.getElementById('favViewList').addEventListener('click', () => { haptic.select(); state.favView = 'list'; saveFavView('list'); renderFavorites(); });
  document.getElementById('favSortSelect').addEventListener('change', (e) => { haptic.select(); state.favSort = e.target.value; renderFavorites(); });

  if (state.favView === 'list') {
    document.querySelectorAll('.list-row').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.list-row-remove')) return;
        haptic.medium();
        openDetail(row.dataset.code);
      });
    });
    document.querySelectorAll('.list-row-remove').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const row = e.currentTarget.closest('.list-row');
        const code = row.dataset.code;
        row.classList.add('removing');
        haptic.medium();
        await toggleFavorite(code);
        setTimeout(() => renderFavorites(), 300);
      });
    });
  } else {
    bindCardClicks();
  }
}

function listRowHtml(movie) {
  return `
    <div class="list-row" data-code="${escapeHtml(movie.code)}">
      <div class="list-poster">${posterOrPlaceholder(movie)}</div>
      <div class="list-row-body">
        <div class="list-row-title">${escapeHtml(movie.name)}</div>
        <div class="list-row-meta">${movie.year || ''} ${movie.year ? '•' : ''} ${escapeHtml(movie.code)} • 👁 ${fmtViews(movie.views)}</div>
      </div>
      <div class="list-row-remove">✕</div>
    </div>`;
}

// NEW: Profile tab (prompt 2). Reads the Telegram user's own name/photo
// from the server-verified /api/profile endpoint instead of trusting
// Telegram.WebApp.initDataUnsafe.user directly.
//
// FIX: initDataUnsafe can legitimately be empty or missing photo_url on
// some Telegram client builds and reload paths — that was the cause of
// the Profile tab always showing "Mehmon" (Guest) even for real,
// logged-in users. /api/profile re-parses the *signed* initData string
// server-side (same verifyInitData() used for subscription enforcement)
// and returns the authoritative user payload, so the name/photo shown
// here always matches what Telegram actually sent, not a client-side
// snapshot that may be stale or absent.
state.profile = state.profile || null;

async function fetchProfile() {
  if (state.profile) return state.profile; // cached for the session
  const headers = authHeaders();
  if (!headers) return null;
  try {
    const res = await fetch(API_BASE + '/api/profile', { headers });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.authenticated) return null;
    state.profile = data;
    return data;
  } catch (_) {
    return null;
  }
}

function renderProfile() {
  // Render an immediate skeleton using whatever we have synchronously
  // (initDataUnsafe as a best-effort first paint, or "Mehmon" if truly
  // nothing is available yet), then replace it with the verified profile
  // as soon as /api/profile responds.
  renderProfileWith((tg && tg.initDataUnsafe && tg.initDataUnsafe.user) || null);
  fetchProfile().then((verified) => {
    if (verified && state.activeTab === 'profile') {
      renderProfileWith({
        first_name: verified.first_name,
        last_name: verified.last_name,
        photo_url: verified.photo_url,
        is_premium: verified.is_premium
      });
    }
  });
}

function renderProfileWith(user) {
  const name = user ? [user.first_name, user.last_name].filter(Boolean).join(' ').trim() : '';
  const displayName = name || 'Mehmon';
  const initials = name.split(' ').map((p) => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '🎬';
  const avatarHtml = user && user.photo_url
    ? `<img src="${escapeHtml(user.photo_url)}" alt="">`
    : initials;

  const historyMovies = state.recentlyViewed
    .map((code) => state.allMovies.find((m) => m.code === code))
    .filter(Boolean)
    .slice(0, 10);

  els.mainContent.innerHTML = `
    <div class="profile-header fade-in">
      <div class="profile-avatar">${avatarHtml}</div>
      <div>
        <div class="profile-name">${escapeHtml(displayName)}</div>
        ${user && user.is_premium ? `<div class="profile-premium-badge">⭐ Telegram Premium</div>` : ''}
      </div>
    </div>
    <div class="profile-stats fade-in">
      <div class="profile-stat">
        <div class="profile-stat-value">${state.recentlyViewed.length}</div>
        <div class="profile-stat-label">Ko'rilgan</div>
      </div>
      <div class="profile-stat">
        <div class="profile-stat-value">${state.favorites.length}</div>
        <div class="profile-stat-label">Sevimli</div>
      </div>
      <div class="profile-stat">
        <div class="profile-stat-value">${state.allMovies.length}</div>
        <div class="profile-stat-label">Bazada</div>
      </div>
    </div>
    <div class="section">
      <div class="section-header">
        <div class="section-title"><span class="accent-bar"></span>Oxirgi ko'rilgan kinolar</div>
      </div>
      ${historyMovies.length
        ? `<div class="rail">${historyMovies.map((m, i) => cardHtml(m, i)).join('')}</div>`
        : renderEmpty("Tarix bo'sh", "Siz hali hech qanday kino ko'rmadingiz.")}
    </div>`;

  bindCardClicks();
}

function renderSearchResults() {
  const results = state.searchResults || [];
  els.searchResultsCount.style.display = 'block';
  els.searchResultsCount.textContent = `${results.length} TA NATIJA — "${state.searchQuery}"`;

  els.mainContent.innerHTML = results.length
    ? `<div class="grid" style="margin-top:14px;">${results.map((m, i) => cardHtml(m, i % 12)).join('')}</div>`
    : renderEmpty('Hech narsa topilmadi', `"${state.searchQuery}" bo'yicha kino topilmadi. Boshqa so'z bilan urinib ko'ring.`);

  bindCardClicks();
}

function bindCardClicks() {
  document.querySelectorAll('.card[data-code]').forEach((card) => {
    card.addEventListener('click', () => {
      haptic.medium();
      openDetail(card.dataset.code, card);
    });
  });
}

/* ============================================================
   MOVIE DETAIL OVERLAY
   ============================================================ */
/**
 * NEW: Shared Element Transition for the poster, using the View
 * Transitions API (document.startViewTransition) — supported in Android
 * WebView 111+ / Chrome 111+, which covers the actual runtime Telegram
 * Mini Apps run in. The browser morphs the poster's exact size/position
 * from the tapped card directly into the detail overlay's hero poster,
 * instead of a plain cut.
 *
 * PROGRESSIVE ENHANCEMENT: if `document.startViewTransition` doesn't
 * exist (older WebView), this silently falls back to running the same
 * DOM update with no transition wrapper — the existing Fade+Scale CSS on
 * .detail-overlay (see style.css) still applies, so the result is a
 * clean fade+scale instead of a broken/missing animation, never an error.
 *
 * WHY ONLY THE TAPPED CARD: the same movie can appear twice in a
 * marquee's duplicated track (see marqueeRailHtml), and
 * `view-transition-name` must be unique across the whole document at any
 * given moment — assigning it to every matching card would throw. Only
 * the specific DOM node the user actually tapped gets tagged.
 */
function withPosterTransition(cardEl, updateFn) {
  const posterImg = cardEl && cardEl.querySelector('.card-poster img');
  const supportsViewTransitions = typeof document.startViewTransition === 'function';

  if (!posterImg || !supportsViewTransitions) {
    updateFn();
    return;
  }

  posterImg.style.viewTransitionName = 'shared-poster';
  const transition = document.startViewTransition(() => {
    updateFn();
  });
  transition.finished.finally(() => {
    // Always clean up the name afterward — a stale view-transition-name
    // left on a card would block the next tap's transition (still unique
    // check) and isn't needed once the animation has completed.
    posterImg.style.viewTransitionName = '';
  });
}
async function openDetail(code, cardEl) {
  haptic.medium();

  // NEW: seed the hero with the SAME poster image the tapped card was
  // already showing, immediately and synchronously — this is what makes
  // the Shared Element Transition (see withPosterTransition above)
  // actually morph image-to-image instead of card-poster-to-loading-
  // skeleton. The full movie card (cast, description, etc.) still loads
  // asynchronously afterward and replaces this once fetchMovie resolves.
  const posterSrc = cardEl && cardEl.querySelector('.card-poster img')
    ? cardEl.querySelector('.card-poster img').src
    : null;

  const paintOpen = () => {
    els.detailOverlay.innerHTML = `
      <div class="detail-hero">
        <div class="parallax-target">
          ${posterSrc ? `<img src="${posterSrc}" alt="">` : '<div class="no-poster-lg">🎬</div>'}
        </div>
        <div class="detail-hero-fade"></div>
      </div>
      <div class="detail-loading">
        <div class="skeleton" style="width:64px;height:64px;border-radius:16px;"></div>
        <div style="font-family:var(--font-mono);color:var(--text-tertiary);font-size:12px;">YUKLANMOQDA...</div>
      </div>`;
    els.detailOverlay.classList.add('open');
  };

  if (cardEl) {
    withPosterTransition(cardEl, paintOpen);
  } else {
    paintOpen();
  }

  // NEW: native Telegram BackButton support while the detail overlay is
  // open — pressing Telegram's own hardware/back UI closes the overlay,
  // same as tapping the in-app back arrow already does.
  if (tg && tg.BackButton) {
    try {
      tg.BackButton.show();
      tg.BackButton.offClick(handleTelegramBack);
      tg.BackButton.onClick(handleTelegramBack);
    } catch (_) {}
  }

  try {
    const movie = await fetchMovie(code);
    saveRecentlyViewed(code); // NEW: track for "Davom ettirish" / Profile history
    renderDetail(movie);
  } catch (err) {
    els.detailOverlay.innerHTML = `
      <div class="detail-error">
        <div class="state-icon">❌</div>
        <div class="state-title">Kino topilmadi</div>
        <div class="state-sub">${escapeHtml(err.message)}</div>
        <button class="btn-retry" id="detailCloseBtn">← Ortga qaytish</button>
      </div>`;
    document.getElementById('detailCloseBtn').addEventListener('click', closeDetail);
  }
}

function handleTelegramBack() { closeDetail(true); }

/**
 * Closes the detail overlay. `viaBack` distinguishes the two animation
 * types the spec calls for:
 *   - true  (user tapped the in-content "←" back arrow, or Telegram's
 *     hardware back button): "Orqaga qaytish: Slide" — slides the sheet
 *     down and out, reinforcing "going back" as a directional motion.
 *   - false/omitted (any other close path): "Modal oynalar: Fade + Scale"
 *     — the overlay's default CSS transition (see .detail-overlay in
 *     style.css) already does this.
 */
function closeDetail(viaBack) {
  haptic.medium();
  if (viaBack) {
    els.detailOverlay.classList.add('closing-slide');
    // Let the slide-out play before actually removing 'open' (which
    // triggers the default fade+scale) — without this, both transitions
    // would fight and the slide would never be seen.
    setTimeout(() => {
      els.detailOverlay.classList.remove('open', 'closing-slide');
    }, 260);
  } else {
    els.detailOverlay.classList.remove('open');
  }
  if (tg && tg.BackButton) {
    try { tg.BackButton.hide(); } catch (_) {}
  }
}

// FIX: Telegram.WebApp.sendData() only works when the Mini App was opened
// from a reply-keyboard (bottom) web_app button. This bot opens the Mini
// App from an INLINE button (per the "barcha tugmalar inline bo'lishi
// kerak" requirement), so sendData() silently did nothing — the bot never
// received a web_app_data update. Delivery now goes through the
// authenticated /api/deliver REST endpoint instead, which works
// regardless of how the Mini App was opened.
async function sendMovieAction(action, code) {
  if (!tg) {
    showToast('Bu tugma faqat Telegram ichida ishlaydi');
    return;
  }
  haptic.medium();
  const headers = Object.assign({ 'Content-Type': 'application/json' }, authHeaders() || {});
  try {
    const res = await fetch(API_BASE + '/api/deliver', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, code })
    });
    if (res.status === 403) {
      const body = await res.json().catch(() => ({}));
      if (body.error === 'subscription_required') {
        renderSubscriptionRequired(body.channels || []);
        return;
      }
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      haptic.error();
      showToast(body.message || "❌ Yuborilmadi, qayta urinib ko'ring");
      return;
    }
    haptic.success();
    tg.close();
  } catch (_) {
    haptic.error();
    showToast("❌ Tarmoq xatosi, qayta urinib ko'ring");
  }
}

// NEW: native share sheet for a movie (Bot API switchInlineQuery / Mini
// App shareURL flow), used by the detail page's 📤 Ulashish button.
// Builds a deep link (see deepLinkService.js on the backend) so whoever
// receives it lands directly on this movie via /start movie_<code>.
// Shares a movie to any chat/group/channel the user picks. Uses
// switchInlineQuery — the correct Bot API method for "let the user pick a
// destination chat and send something from here" without any extra
// server-side setup. (WebApp.shareMessage() looks similar but actually
// requires the bot to first call the savePreparedInlineMessage Bot API
// method to get a msg_id — it can't take a raw URL/string, so it isn't a
// drop-in replacement here.)
function shareMovie(movie) {
  haptic.medium();
  const botUsername = window.KINO_BOT_USERNAME || '';
  const link = botUsername
    ? `https://t.me/${botUsername}?start=movie_${encodeURIComponent(movie.code)}`
    : '';

  if (tg && typeof tg.switchInlineQuery === 'function') {
    try {
      // Opens Telegram's native chat picker; whatever chat the user picks,
      // the bot's inline handler (answerInlineQuery) is responsible for
      // returning a nice result for `movie.code` — see the bot's inline
      // query handler if that isn't wired up yet.
      tg.switchInlineQuery(movie.code, ['users', 'groups', 'channels']);
      return;
    } catch (_) { /* fall through */ }
  }
  if (link && navigator.share) {
    navigator.share({ title: movie.name, url: link }).catch(() => {});
    return;
  }
  if (link && navigator.clipboard) {
    navigator.clipboard.writeText(link).then(() => showToast('🔗 Havola nusxalandi')).catch(() => {});
  } else {
    showToast(`Kino kodi: ${movie.code}`);
  }
}

function renderDetail(movie) {
  const fav = isFavorite(movie.code);
  const genreTags = (Array.isArray(movie.genres) ? movie.genres : (movie.genres ? [movie.genres] : []))
    .map((g) => `<div class="detail-tag accent">${escapeHtml(g)}</div>`).join('');

  const specs = [
    ['Yil', movie.year],
    ['Davlat', movie.country],
    ['Til', movie.language],
    ['Sifat', movie.quality],
    ['Resolution', movie.resolution],
    ['Davomiyligi', movie.duration],
    ['Dublyaj', movie.dub_type],
    ['Yosh chegarasi', movie.age_rating]
  ].filter(([, v]) => v);

  // NEW: "O'xshash kinolar" / "Tavsiya etilgan kinolar" rails at the
  // bottom of the detail page, derived client-side from shared genres —
  // same technique as the Home "Siz uchun tavsiya" section, no backend
  // change needed.
  const movieGenres = new Set(Array.isArray(movie.genres) ? movie.genres : (movie.genres ? [movie.genres] : []));
  const similar = movieGenres.size
    ? state.allMovies.filter((m) => {
        if (m.code === movie.code) return false;
        const list = Array.isArray(m.genres) ? m.genres : (m.genres ? [m.genres] : []);
        return list.some((g) => movieGenres.has(g));
      }).slice(0, 10)
    : [];
  const recommended = state.popularMovies.filter((m) => m.code !== movie.code && !similar.some((s) => s.code === m.code)).slice(0, 10);

  els.detailOverlay.innerHTML = `
    <div class="detail-hero">
      <div class="parallax-target">${posterOrPlaceholder(movie, 'lg')}</div>
      <div class="detail-hero-fade"></div>
      <div class="detail-back" id="detailBackBtn">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4"><path d="m15 18-6-6 6-6"/></svg>
      </div>
      <div class="detail-code-badge">Kino kodi: ${escapeHtml(movie.code)}</div>
    </div>
    <div class="detail-body">
      <div class="detail-title">${escapeHtml(movie.name)}</div>
      ${movie.original_name ? `<div class="detail-original">${escapeHtml(movie.original_name)}</div>` : ''}
      <div class="detail-tags">${genreTags}</div>

      <div class="detail-actions">
        <button class="btn-primary" id="openBotBtn">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
          Tomosha qilish
        </button>
        <button class="btn-secondary ${fav ? 'is-fav' : ''}" id="favBtn">
          ${fav ? '★' : '☆'}
        </button>
        <!-- FIX: was a small fixed circle in the top-right corner of the
             hero, which on real devices sat directly under Telegram's own
             close/overflow-menu (⋮) control area — "mini appni yopishga 3
             nuqtani tagiga joylashib qolgan". Moved into the action row
             where it's unambiguously part of the app's own content, not
             overlapping any Telegram chrome. -->
        <button class="btn-secondary" id="detailShareBtn">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v14"/></svg>
        </button>
      </div>

      ${movie.description ? `
      <div class="detail-section-title">Tavsif</div>
      <div class="detail-desc">${escapeHtml(movie.description)}</div>` : ''}

      ${specs.length ? `
      <div class="detail-section-title">Ma'lumotlar</div>
      <div class="spec-grid">
        ${specs.map(([label, value]) => `
          <div class="spec-item">
            <div class="spec-label">${escapeHtml(label)}</div>
            <div class="spec-value">${escapeHtml(value)}</div>
          </div>`).join('')}
      </div>` : ''}

      ${movie.actors ? `
      <div class="detail-section-title">Aktyorlar</div>
      <div class="detail-desc">${escapeHtml(fmtList(movie.actors))}</div>` : ''}

      ${movie.director ? `
      <div class="detail-section-title">Rejissyor</div>
      <div class="detail-desc">${escapeHtml(movie.director)}</div>` : ''}

      <div class="detail-section-title">Statistika</div>
      <div class="spec-grid">
        <div class="spec-item"><div class="spec-label">Ko'rishlar</div><div class="spec-value">👁 ${fmtViews(movie.views)}</div></div>
        ${movie.trailer_url ? `<div class="spec-item"><div class="spec-label">Treyler</div><div class="spec-value"><a href="${escapeHtml(movie.trailer_url)}" target="_blank" style="color:var(--neon-blue);text-decoration:none;">▶ Ko'rish</a></div></div>` : ''}
      </div>

      ${similar.length ? `
      <div class="detail-related">
        <div class="detail-section-title">O'xshash kinolar</div>
        <div class="rail" style="padding-left:0;padding-right:0;">${similar.map((m, i) => cardHtml(m, i)).join('')}</div>
      </div>` : ''}

      ${recommended.length ? `
      <div class="detail-related">
        <div class="detail-section-title">Tavsiya etilgan kinolar</div>
        <div class="rail" style="padding-left:0;padding-right:0;">${recommended.map((m, i) => cardHtml(m, i)).join('')}</div>
      </div>` : ''}
    </div>

    <div class="detail-actions-sticky">
      <button class="btn-download" id="downloadBtn">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Yuklab olish
      </button>
    </div>`;

  document.getElementById('detailBackBtn').addEventListener('click', () => closeDetail(true));
  document.getElementById('detailShareBtn').addEventListener('click', () => shareMovie(movie));
  document.getElementById('favBtn').addEventListener('click', (e) => {
    haptic.medium();
    // See the identical fix + rationale on the hero favorite button above.
    const btn = e.currentTarget;
    toggleFavorite(movie.code); // not awaited — instant UI feedback regardless of network speed
    const nowFav = isFavorite(movie.code);
    btn.classList.toggle('is-fav', nowFav);
    btn.textContent = nowFav ? '★' : '☆';
    btn.classList.remove('fav-pop');
    void btn.offsetWidth;
    btn.classList.add('fav-pop');
    showToast(nowFav ? "⭐ Sevimlilarga qo'shildi" : '💔 Sevimlilardan olib tashlandi');
  });
  // "Tomosha qilish": opens the info card in-chat (existing 'open_movie'
  // action/payload — unchanged shape).
  document.getElementById('openBotBtn').addEventListener('click', () => sendMovieAction('open_movie', movie.code));
  // NEW: "⬇ Yuklab olish" sends the actual video file directly, via the
  // new 'send_movie' action handled by miniAppBridge.js on the backend.
  document.getElementById('downloadBtn').addEventListener('click', () => sendMovieAction('send_movie', movie.code));

  bindCardClicks();
}

/* ============================================================
   TOAST
   ============================================================ */
let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200);
}

/* ============================================================
   NAVIGATION
   Original tab values ('home','new','popular') are preserved as
   valid inputs to setActiveTab so nothing that dispatches them
   elsewhere breaks; two NEW tabs are added ('favorites','genres',
   'profile') alongside them, matching the updated bottom nav in
   index.html.
   ============================================================ */
function setActiveTab(tab) {
  state.activeTab = tab;
  els.navItems.forEach((item) => item.classList.toggle('active', item.dataset.tab === tab));

  // NEW: every bottom-nav-triggered screen change now cross-fades instead
  // of instantly replacing the DOM — "Pastki menyu (Bottom Navigation):
  // Fade Through" requirement. Each branch's render call is wrapped in
  // fadeThroughContent() (see that function's doc for the transition
  // mechanics) instead of being called directly.
  if (tab === 'home') return fadeThroughContent(renderHome);
  if (tab === 'new') return fadeThroughContent(() => renderTabSection("🆕 Yangi kinolar", state.newMovies, "Hozircha kinolar yo'q", 'Admin hali kino yuklamagan.'));
  if (tab === 'popular') return fadeThroughContent(() => renderTabSection('🔥 Mashhur kinolar', state.popularMovies, "Hozircha statistika yo'q", "Hech kim hali kino ko'rmagan."));
  if (tab === 'favorites') return fadeThroughContent(renderFavorites);
  if (tab === 'genres') return fadeThroughContent(renderGenres);
  if (tab === 'profile') return fadeThroughContent(renderProfile);
  // NEW: the bottom nav's "search" tab just focuses the search box rather
  // than rendering its own screen — searching already has a dedicated,
  // richer flow (live suggestions) below.
  if (tab === 'search') {
    fadeThroughContent(renderHome);
    setTimeout(() => els.searchInput.focus(), 220);
    return;
  }
}

els.navItems.forEach((item, itemIndex) => {
  item.addEventListener('click', () => {
    haptic.select();
    playNavSound(item.dataset.tab);
    clearSearch();

    // NEW: "Parallax + Slide" direction — figure out whether the tapped
    // tab sits to the right (+1) or left (-1) of the currently active
    // one, so the CSS slide (see .nav-item:active / .nav-slide-in in
    // style.css) moves the same direction the user's attention is
    // conceptually moving, not a fixed/arbitrary direction.
    const prevIndex = Array.from(els.navItems).findIndex((el) => el.classList.contains('active'));
    const dir = prevIndex === -1 || itemIndex === prevIndex ? 0 : (itemIndex > prevIndex ? 1 : -1);
    item.style.setProperty('--nav-slide-dir', dir);
    item.classList.remove('nav-slide-in');
    void item.offsetWidth; // force reflow so the animation restarts on repeated taps of the same tab
    item.classList.add('nav-slide-in');

    setActiveTab(item.dataset.tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
});

/* ============================================================
   SEARCH (debounced, instant-feel)
   Original debounce/clear behavior is unchanged. NEW: a live
   suggestions panel (trending searches + recent searches) shown
   while the box is focused and empty, per prompt 2 "Aqlli qidiruv".
   ============================================================ */
let searchDebounce = null;
els.searchInput.addEventListener('input', (e) => {
  const value = e.target.value;
  els.searchClear.classList.toggle('visible', value.length > 0);
  hideSuggestions();

  clearTimeout(searchDebounce);
  if (!value.trim()) {
    clearSearch();
    return;
  }
  searchDebounce = setTimeout(() => runSearch(value.trim()), 220);
});

// NEW: show suggestions on focus if the box is currently empty.
els.searchInput.addEventListener('focus', () => {
  if (!els.searchInput.value.trim()) showSuggestions();
});
els.searchInput.addEventListener('blur', () => {
  // Slight delay so a tap on a suggestion row registers before it hides.
  setTimeout(hideSuggestions, 150);
});

els.searchClear.addEventListener('click', () => {
  haptic.medium();
  els.searchInput.value = '';
  els.searchClear.classList.remove('visible');
  clearSearch();
});

function trendingQueries() {
  // Trending = today's most-viewed movie titles, a reasonable stand-in
  // for a dedicated trending-searches endpoint (none exists/needed).
  return state.popularMovies.slice(0, 5).map((m) => m.name);
}

function showSuggestions() {
  const trending = trendingQueries();
  const recent = state.recentSearches;

  if (!trending.length && !recent.length) {
    els.searchSuggest.innerHTML = `<div class="suggest-empty">Qidiruv tarixi bo'sh</div>`;
  } else {
    els.searchSuggest.innerHTML = `
      ${recent.length ? `
        <div class="suggest-label-row">
          <div class="suggest-label">Oxirgi qidiruvlar</div>
          <div class="suggest-clear" id="clearSearchHistoryBtn">Tozalash</div>
        </div>
        ${recent.map((q) => `
          <div class="suggest-row" data-query="${escapeHtml(q)}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>
            <span>${escapeHtml(q)}</span>
          </div>`).join('')}
      ` : ''}
      ${trending.length ? `
        <div class="suggest-label">🔥 Trend qidiruvlar</div>
        ${trending.map((q) => `
          <div class="suggest-row trending" data-query="${escapeHtml(q)}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 6l-9.5 9.5-5-5L1 18"/></svg>
            <span>${escapeHtml(q)}</span>
          </div>`).join('')}
      ` : ''}`;
  }

  els.searchSuggest.style.display = 'block';
  document.querySelectorAll('.suggest-row').forEach((row) => {
    row.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus so click fires before blur hides panel
    row.addEventListener('click', () => {
      haptic.medium();
      const q = row.dataset.query;
      els.searchInput.value = q;
      els.searchClear.classList.add('visible');
      hideSuggestions();
      runSearch(q);
    });
  });

  // NEW: "Qidiruv tarihini tozalash" — clears recentSearches from state
  // and persisted storage (DeviceStorage, with the usual localStorage
  // fallback — see saveRecentSearch/deviceStorageSet near the top of
  // this file), then immediately re-renders the suggestions panel so the
  // "Oxirgi qidiruvlar" section disappears without needing to reopen it.
  const clearBtn = document.getElementById('clearSearchHistoryBtn');
  if (clearBtn) {
    clearBtn.addEventListener('mousedown', (e) => e.preventDefault());
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      haptic.medium();
      state.recentSearches = [];
      try { localStorage.removeItem('kino_recent_searches'); } catch (_) {}
      deviceStorageSet('kino_recent_searches', JSON.stringify([]));
      showToast("🗑 Qidiruv tarixi tozalandi");
      showSuggestions();
    });
  }
}

function hideSuggestions() {
  els.searchSuggest.style.display = 'none';
}

async function runSearch(query) {
  state.searchQuery = query;
  try {
    const results = await fetchSearch(query);
    if (els.searchInput.value.trim() !== query) return;
    state.searchResults = results;
    saveRecentSearch(query); // NEW
    renderSearchResults();
  } catch (err) {
    if (els.searchInput.value.trim() !== query) return;
    els.searchResultsCount.style.display = 'none';
    renderError(err.message, () => runSearch(query));
  }
}

function clearSearch() {
  state.searchQuery = '';
  state.searchResults = null;
  els.searchResultsCount.style.display = 'none';
  hideSuggestions();
  setActiveTab(state.activeTab === 'search' ? 'home' : state.activeTab);
}

/* ============================================================
   PULL TO REFRESH (prompt 2 "Pull Animation") — a light, dependency-
   free implementation: tracks a downward touch drag from the very
   top of the page and re-runs boot() past a threshold. Purely
   additive; does nothing on non-touch devices.
   ============================================================ */
(function setupPullToRefresh() {
  let startY = null;
  let pulling = false;
  const indicator = document.createElement('div');
  indicator.className = 'pull-indicator';
  indicator.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-3-6.7"/></svg>';
  document.body.insertBefore(indicator, document.body.firstChild);

  document.addEventListener('touchstart', (e) => {
    if (window.scrollY <= 0) startY = e.touches[0].clientY;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (startY === null) return;
    const dy = e.touches[0].clientY - startY;
    pulling = dy > 60 && window.scrollY <= 0;
    indicator.classList.toggle('visible', dy > 20 && window.scrollY <= 0);
  }, { passive: true });

  document.addEventListener('touchend', () => {
    if (pulling) {
      haptic.medium();
      boot();
    }
    indicator.classList.remove('visible');
    startY = null;
    pulling = false;
  });
})();

/* ============================================================
   BOOT
   ============================================================ */
async function boot() {
  const splashShownAt = Date.now();

  if (!navigator.onLine) {
    renderOffline();
    hideSplash(splashShownAt);
    return;
  }

  state.loading = true;
  renderLoading();

  try {
    // hydratePersistedState() reconciles recentlyViewed/recentSearches
    // from DeviceStorage; favorites are intentionally left to
    // syncFavoritesFromServer() below, which is the real source of truth
    // whenever the user is authenticated (matches what the bot itself
    // shows in ⭐️ Sevimlilar) — hydrating favorites here first would just
    // get immediately overwritten by that sync in the normal case.
    await hydratePersistedState();
    await Promise.all([fetchHome(), syncFavoritesFromServer()]);
    els.movieCountPill.textContent = `${state.allMovies.length} FILM`;
    state.loading = false;
    setActiveTab(state.activeTab === 'search' ? 'home' : state.activeTab);
    // Only start these once real content is on screen: prompting for a
    // home-screen shortcut or spinning up the gyroscope during the loading
    // skeleton would be premature and slightly wasteful on battery.
    startGyroscope();
    setTimeout(maybePromptHomeScreen, 4000);
    hideSplash(splashShownAt);
  } catch (err) {
    state.loading = false;
    // renderSubscriptionRequired() has already replaced mainContent with
    // the "join channels" screen (see apiGet) — don't stomp on it with a
    // generic error screen and its own Qayta urinish button.
    if (err.message === 'subscription_required') { hideSplash(splashShownAt); return; }
    renderError(err.message, boot);
    hideSplash(splashShownAt);
  }
}

// Fades and removes the launch splash (see .splash-screen in style.css).
// Enforces a minimum 1-second display so the launch icon is always
// noticeable even on a fast connection or warm cache — a splash that
// flashes for 80ms doesn't register as a splash at all. Called exactly
// once per boot() run (success, error, or offline path) so it never
// lingers indefinitely if a request hangs.
// Matches the .splash-icon reveal animation's 2s duration (see style.css
// splashIconReveal) — showing the splash for less time than its own
// animation takes would cut the reveal off mid-motion.
const SPLASH_MIN_MS = 2000;
function hideSplash(shownAt) {
  if (!els.splashScreen) return;
  const elapsed = Date.now() - (shownAt || 0);
  const remaining = Math.max(0, SPLASH_MIN_MS - elapsed);
  setTimeout(() => {
    if (!els.splashScreen) return;
    els.splashScreen.classList.add('splash-hidden');
    setTimeout(() => { if (els.splashScreen) els.splashScreen.remove(); }, 550);
  }, remaining);
}

window.addEventListener('online', () => { if (state.error) boot(); });
window.addEventListener('offline', renderOffline);

// NEW: re-sync favorites and refresh main-button state when the Mini
// App regains foreground visibility (e.g. user returns from the chat
// after using the "Tomosha qilish"/"Yuklab olish" bridge).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !state.loading) {
    syncFavoritesFromServer().then(() => {
      if (state.activeTab === 'favorites') renderFavorites();
    });
  }
});

boot();
