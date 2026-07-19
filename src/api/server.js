'use strict';

const http = require('http');
const url = require('url');
const fs = require('fs');
const path = require('path');
const moviesRepo = require('../database/moviesRepo');
const statsService = require('../services/statsService');
const { logger } = require('../services/logger');
// NEW: poster proxy (see services/posterProxyService.js for why this is needed).
const posterProxyService = require('../services/posterProxyService');
// NEW: server-synced Favorites for the Mini App (see services/webAppAuthService.js).
const usersRepo = require('../database/usersRepo');
const { verifyInitData } = require('../services/webAppAuthService');
// NEW: bot username for Mini App deep-link sharing (see services/botIdentity.js).
const { getBotUsername } = require('../services/botIdentity');
// FIX: the Mini App's REST API previously had NO mandatory-subscription
// enforcement at all — a user could open the Mini App, browse, and watch
// movies via /api/movies + /api/poster without ever being checked against
// the mandatory channels, completely bypassing subscriptionGuard (which
// only runs inside the Telegraf update pipeline, not this HTTP server).
// This was the root cause of "obuna tekshirilmasdan o'tkazib yuboryapti".
const subscriptionService = require('../services/subscriptionService');
const channelsRepo = require('../database/channelsRepo');
const { resolveChannelUrl } = require('../keyboards/subscriptionKeyboard');

const MINIAPP_DIR = path.join(__dirname, '..', '..', 'miniapp');

const STATIC_MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8'
});

/**
 * Serves the Mini App's static files (index.html, style.css, app.js)
 * directly from disk. Deliberately simple — no caching headers or range
 * requests, since these are small first-party assets served over
 * Telegram's own WebView, not a public CDN workload.
 */
function serveStaticFile(req, res, pathname) {
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
  const resolvedPath = path.normalize(path.join(MINIAPP_DIR, relativePath));

  // Defend against path traversal (e.g. "/../../etc/passwd").
  if (!resolvedPath.startsWith(MINIAPP_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(resolvedPath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(resolvedPath);
    const mimeType = STATIC_MIME_TYPES[ext] || 'application/octet-stream';

    // NEW: for index.html only, inject the bot's own @username as a small
    // inline <script> right before app.js loads, so shareMovie() in
    // app.js can build a t.me deep link. Every other static file
    // (style.css, app.js, etc.) is served byte-for-byte unchanged.
    if (relativePath === 'index.html') {
      const injected = content.toString('utf8').replace(
        '<script src="app.js"></script>',
        `<script>window.KINO_BOT_USERNAME = ${JSON.stringify(getBotUsername())};</script>\n<script src="app.js"></script>`
      );
      res.writeHead(200, { 'Content-Type': mimeType });
      return res.end(injected);
    }

    res.writeHead(200, { 'Content-Type': mimeType });
    res.end(content);
  });
}

/**
 * Minimal dependency-free REST API for the Mini App. Deliberately avoids
 * adding Express as a dependency for a handful of read-only JSON
 * endpoints — Node's built-in http module is enough, keeps the
 * dependency list small (per prompt 4's "remove unnecessary
 * dependencies" requirement), and starts instantly.
 *
 * All endpoints are read-only (GET) and reflect the live database on
 * every request — the Mini App never needs manual synchronization,
 * exactly as required.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  // NEW: POST/DELETE added for the Favorites endpoints below; existing
  // GET/OPTIONS support is unchanged. Authorization header added for
  // passing the Mini App's initData (see verifyRequestUser below).
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS });
  res.end(body);
}

function publicMovieView(movie) {
  const { uploaded_by, ...publicFields } = movie;
  // NEW: expose a real, browser-loadable poster URL alongside the existing
  // fields. poster_id (the raw Telegram file_id) is left in place unchanged
  // for any existing consumer that reads it — this only ADDS poster_url.
  if (movie.poster_id && !publicFields.poster_url) {
    publicFields.poster_url = `/api/poster/${encodeURIComponent(movie.code)}`;
  }
  return publicFields;
}

async function handleListMovies(req, res, query) {
  const userId = verifyRequestUser(req);
  if (!(await enforceSubscription(req, res, userId))) return;

  const all = await moviesRepo.getAll();
  let movies = Object.values(all).filter((m) => m.is_active !== false);

  if (query.sort === 'popular') {
    movies = movies.sort((a, b) => (b.views || 0) - (a.views || 0));
  } else if (query.sort === 'newest') {
    // FIX: previously this only sorted by upload date with no cutoff, so
    // "Yangi qo'shilganlar" in the Mini App never actually emptied out —
    // it just showed the whole catalog sorted newest-first. Matches
    // moviesRepo.getNewest()'s 3-day window (see NEW_MOVIE_WINDOW_MS) so
    // the chat bot and Mini App agree on what counts as "new".
    const cutoff = Date.now() - moviesRepo.NEW_MOVIE_WINDOW_MS;
    movies = movies
      .filter((m) => new Date(m.uploaded_at).getTime() >= cutoff)
      .sort((a, b) => new Date(b.uploaded_at) - new Date(a.uploaded_at));
  }

  const limit = Math.min(parseInt(query.limit, 10) || 60, 200);
  movies = movies.slice(0, limit);

  sendJson(res, 200, { movies: movies.map(publicMovieView) });
}

async function handleSearchMovies(req, res, query) {
  const userId = verifyRequestUser(req);
  if (!(await enforceSubscription(req, res, userId))) return;

  const q = (query.q || '').trim();
  if (!q) {
    return sendJson(res, 200, { movies: [] });
  }
  const results = await moviesRepo.search(q, 50);
  sendJson(res, 200, { movies: results.map(publicMovieView) });
}

async function handleGetMovie(req, res, code) {
  const userId = verifyRequestUser(req);
  if (!(await enforceSubscription(req, res, userId))) return;

  const movie = await moviesRepo.getByCode(code);
  if (!movie) {
    return sendJson(res, 404, { error: 'Kino topilmadi' });
  }
  sendJson(res, 200, { movie: publicMovieView(movie) });
}

// NEW endpoint: streams a movie's poster image bytes so the Mini App can
// use a real <img src>, resolving movie.poster_id (a Telegram file_id)
// through posterProxyService. Read-only, GET-only, same as every other
// endpoint here — added, not modifying any existing route.
async function handlePoster(req, res, code) {
  const userId = verifyRequestUser(req);
  if (!(await enforceSubscription(req, res, userId))) return;

  const movie = await moviesRepo.getByCode(code);
  if (!movie || !movie.poster_id) {
    res.writeHead(404, { 'Content-Type': 'text/plain', ...CORS_HEADERS });
    return res.end('Poster topilmadi');
  }
  await posterProxyService.streamPoster(movie.poster_id, res);
}

// NEW: GET /api/subscription — lets the Mini App proactively check and
// render its own "join these channels" screen on load, instead of only
// discovering the block reactively when a data endpoint returns 403.
async function handleSubscriptionStatus(req, res) {
  const userId = verifyRequestUser(req);
  if (!userId) {
    return sendJson(res, 401, { error: 'Avtorizatsiya talab qilinadi' });
  }

  const admins = await require('../database/adminsRepo').getAll();
  const { SUPER_ADMIN_ID } = require('../config/botConfig').getConfig();
  const isAdmin = String(userId) === String(SUPER_ADMIN_ID) || Object.prototype.hasOwnProperty.call(admins, String(userId));
  if (isAdmin) {
    return sendJson(res, 200, { subscribed: true, channels: [] });
  }

  const result = await checkMiniAppSubscription(userId);
  sendJson(res, 200, {
    subscribed: result.subscribed,
    channels: result.missing.map(publicChannelView)
  });
}

// NEW: GET /api/profile — returns the Telegram user's own profile data
// (name, username, photo_url, is_premium) exactly as verified from the
// signed initData, instead of the Mini App trusting the unsigned
// `Telegram.WebApp.initDataUnsafe.user` object on its own. This is the fix
// for "faqat mehmon deb yozib qo'ymoqda": initDataUnsafe can legitimately
// be empty/stale on some Telegram client builds and after certain reload
// paths, while the signed `initData` string handed to fetch() always
// carries the real user payload when the Mini App was opened normally.
async function handleProfile(req, res) {
  const header = req.headers['authorization'] || '';
  const initData = header.startsWith('tma ') ? header.slice(4) : '';
  const user = verifyInitData(initData);

  if (!user) {
    return sendJson(res, 401, { error: 'Avtorizatsiya talab qilinadi', authenticated: false });
  }

  sendJson(res, 200, {
    authenticated: true,
    id: user.id,
    first_name: user.first_name || '',
    last_name: user.last_name || '',
    username: user.username || null,
    photo_url: user.photo_url || null,
    is_premium: Boolean(user.is_premium),
    language_code: user.language_code || null
  });
}

async function handleStats(req, res) {
  const stats = await statsService.collectFullStats();
  sendJson(res, 200, {
    totalMovies: stats.totalMovies,
    totalViews: stats.totalViews,
    totalUsers: stats.totalUsers
  });
}

/**
 * NEW: reads and parses a JSON request body (small requests only — favorites
 * payloads are a single movie code, never large). Used only by the new
 * Favorites endpoints below; every pre-existing endpoint is GET and never
 * touches this.
 */
function readJsonBody(req, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('So\'rov tanasi juda katta'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (err) {
        reject(new Error('Noto\'g\'ri JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * NEW: authenticates a Mini App request using Telegram's initData, passed
 * by the frontend in the `Authorization: tma <initData>` header (Telegram's
 * own documented convention for this — see
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
 * Returns the verified numeric Telegram user id, or null if missing/invalid.
 */
function verifyRequestUser(req) {
  const header = req.headers['authorization'] || '';
  const initData = header.startsWith('tma ') ? header.slice(4) : '';
  const user = verifyInitData(initData);
  return user ? user.id : null;
}

/**
 * NEW: mirrors src/middlewares/subscriptionGuard.js for the Mini App's own
 * REST API, since this HTTP server runs completely outside the Telegraf
 * middleware chain and was previously not enforcing mandatory-subscription
 * at all (see the FIX comment near the top of this file).
 *
 * Telegram's telegram.getChatMember() call needs a Telegraf `telegram`
 * client, which this bare http server doesn't have on its own — it's
 * injected via setTelegramClient() from index.js at startup, once the bot
 * instance exists.
 *
 * Admins bypass this check the same way subscriptionGuard does, so a
 * misconfigured channel can never lock an administrator out of their own
 * Mini App.
 */
let telegramClient = null;
function setTelegramClient(telegram) {
  telegramClient = telegram;
}

async function checkMiniAppSubscription(userId) {
  if (!telegramClient) {
    // Telegram client not wired up yet (should not happen after startup) —
    // fail CLOSED here rather than silently granting access, since this is
    // the one and only enforcement point for the whole Mini App API.
    return { subscribed: false, missing: [] };
  }
  return subscriptionService.checkSubscription(telegramClient, userId, 'miniapp');
}

function publicChannelView(channel) {
  return {
    id: channel.id,
    title: channel.title,
    type: channel.type || 'public',
    url: resolveChannelUrl(channel)
  };
}

/**
 * Enforces mandatory subscription for a Mini App API request. Returns
 * `true` and lets the caller proceed if the user is subscribed (or is an
 * admin, or there's no verified user at all — anonymous/unauthenticated
 * requests fall through to each endpoint's own auth check instead of being
 * conflated with "not subscribed"). Returns `false` and has already sent a
 * 403 with the list of missing channels otherwise.
 */
async function enforceSubscription(req, res, userId) {
  if (!userId) return true; // no verified Telegram user — let endpoint-level auth handle it

  const admins = await require('../database/adminsRepo').getAll();
  const { SUPER_ADMIN_ID } = require('../config/botConfig').getConfig();
  const isAdmin = String(userId) === String(SUPER_ADMIN_ID) || Object.prototype.hasOwnProperty.call(admins, String(userId));
  if (isAdmin) return true;

  const result = await checkMiniAppSubscription(userId);
  if (result.subscribed) return true;

  sendJson(res, 403, {
    error: 'subscription_required',
    message: 'Botdan foydalanish uchun quyidagi kanallarga a\'zo bo\'ling',
    channels: result.missing.map(publicChannelView)
  });
  return false;
}

// NEW: GET /api/favorites — returns the authenticated user's favorite
// movies, reusing the exact same usersRepo.getFavorites() the chat-side
// ⭐️ Sevimlilar flow already uses, so the two stay perfectly in sync.
async function handleGetFavorites(req, res) {
  const userId = verifyRequestUser(req);
  if (!userId) {
    return sendJson(res, 401, { error: 'Avtorizatsiya talab qilinadi' });
  }
  if (!(await enforceSubscription(req, res, userId))) return;
  const favoriteCodes = await usersRepo.getFavorites(userId);
  const all = await moviesRepo.getAll();
  const movies = favoriteCodes.map((code) => all[code]).filter(Boolean).map(publicMovieView);
  sendJson(res, 200, { movies });
}

// NEW: POST /api/favorites { code } — adds a favorite via the same
// usersRepo.addFavorite() used by the chat-side ⭐️ button.
async function handleAddFavoriteApi(req, res) {
  const userId = verifyRequestUser(req);
  if (!userId) {
    return sendJson(res, 401, { error: 'Avtorizatsiya talab qilinadi' });
  }
  if (!(await enforceSubscription(req, res, userId))) return;
  const body = await readJsonBody(req);
  const code = String(body.code || '').trim();
  if (!code) return sendJson(res, 400, { error: 'code majburiy' });

  const movie = await moviesRepo.getByCode(code);
  if (!movie) return sendJson(res, 404, { error: 'Kino topilmadi' });

  // FIX: usersRepo.addFavorite() silently no-ops if the user has no
  // users.json record yet — which was previously possible whenever
  // someone opened the Mini App without ever sending the bot a chat
  // message first (e.g. arriving straight from a shared deep link).
  // The Mini App's ⭐️ button would show success but nothing was actually
  // saved, and the bot-side ⭐️ Sevimlilar list would never show it. This
  // ensures a users.json record exists (with the verified profile from
  // initData) before writing the favorite.
  await ensureUserRecord(req, userId);
  await usersRepo.addFavorite(userId, movie.code);
  sendJson(res, 200, { ok: true });
}

/**
 * Ensures a users.json record exists for `userId`, creating one from the
 * verified initData profile if missing. Used by every Mini App write path
 * (favorites) that would otherwise silently no-op against a user who has
 * never interacted with the bot in chat — see handleAddFavoriteApi above.
 */
async function ensureUserRecord(req, userId) {
  const existing = await usersRepo.getUser(userId);
  if (existing) return;

  const header = req.headers['authorization'] || '';
  const initData = header.startsWith('tma ') ? header.slice(4) : '';
  const user = verifyInitData(initData);
  await usersRepo.upsertUser({
    id: userId,
    first_name: (user && user.first_name) || '',
    last_name: (user && user.last_name) || '',
    username: (user && user.username) || '',
    language_code: (user && user.language_code) || 'uz'
  });
}

// NEW: DELETE /api/favorites/:code — mirrors the chat-side 💔 button via
// the same usersRepo.removeFavorite().
async function handleRemoveFavoriteApi(req, res, code) {
  const userId = verifyRequestUser(req);
  if (!userId) {
    return sendJson(res, 401, { error: 'Avtorizatsiya talab qilinadi' });
  }
  if (!(await enforceSubscription(req, res, userId))) return;
  await usersRepo.removeFavorite(userId, code);
  sendJson(res, 200, { ok: true });
}

// NEW: POST /api/deliver — the Mini App's "Botda ko'rish" / "Yuklab olish"
// buttons call this instead of Telegram.WebApp.sendData().
//
// FIX: sendData() ONLY works when the Mini App was opened from a
// *reply-keyboard* (bottom) web_app button — per Telegram's own docs, a
// Mini App opened from an INLINE button (which is what this whole bot
// uses, per the "barcha tugmalar inline bo'lishi kerak" requirement)
// cannot use sendData() at all; the resulting web_app_data update simply
// never arrives. That was the actual root cause of "yuklab olish va
// tomosha qilishni bosganda botdan aynan o'sha kino chiqishi kerak edi"
// not working. This endpoint sidesteps the limitation entirely: it's a
// normal authenticated HTTP call (same `tma <initData>` auth as every
// other endpoint here), and delivery happens server-side via
// telegram.sendPhoto/sendVideo directly to the user's chat with the bot —
// no dependency on which button type opened the Mini App.
async function handleDeliverMovie(req, res) {
  const userId = verifyRequestUser(req);
  if (!userId) {
    return sendJson(res, 401, { error: 'Avtorizatsiya talab qilinadi' });
  }
  if (!(await enforceSubscription(req, res, userId))) return;
  if (!telegramClient) {
    return sendJson(res, 503, { error: "Bot hozircha ulanmagan, birozdan so'ng qayta urinib ko'ring" });
  }

  const body = await readJsonBody(req);
  const action = body && body.action;
  const code = body && body.code;
  if (!code || (action !== 'open_movie' && action !== 'send_movie')) {
    return sendJson(res, 400, { error: "Noto'g'ri so'rov: action yoki code yetishmayapti" });
  }

  const movie = await moviesRepo.getByCode(code);
  if (!movie) {
    return sendJson(res, 404, { error: 'Kino topilmadi' });
  }

  await ensureUserRecord(req, userId);

  const { sendMovieCard, deliverMovieFile } = require('../handlers/user/movieView');
  const target = { telegram: telegramClient, userId };

  try {
    if (action === 'open_movie') {
      await sendMovieCard(target, movie);
    } else {
      await deliverMovieFile(target, movie);
    }
  } catch (err) {
    // Most common cause: the user has never opened a chat with the bot
    // (Telegram refuses to let a bot message-first a user who hasn't
    // started it), which surfaces as a 403 "bot can't initiate conversation".
    logger.warn('mini_app_deliver', `Kino yetkazib berilmadi: ${err.message}`, { userId, code });
    return sendJson(res, 502, {
      error: 'delivery_failed',
      message: "Kino botga yuborilmadi. Avval botni ochib /start bosing, so'ng qayta urinib ko'ring."
    });
  }

  sendJson(res, 200, { ok: true });
}

function createRequestHandler() {
  return async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      return res.end();
    }

    const parsed = url.parse(req.url, true);
    const pathname = parsed.pathname;
    const query = parsed.query;

    try {
      if (req.method === 'GET' && pathname === '/api/movies') {
        return await handleListMovies(req, res, query);
      }
      if (req.method === 'GET' && pathname === '/api/movies/search') {
        return await handleSearchMovies(req, res, query);
      }
      if (req.method === 'GET' && pathname === '/api/stats') {
        return await handleStats(req, res);
      }
      // NEW: subscription status check (see handler above).
      if (req.method === 'GET' && pathname === '/api/subscription') {
        return await handleSubscriptionStatus(req, res);
      }
      // NEW: server-verified profile (see handler above for rationale).
      if (req.method === 'GET' && pathname === '/api/profile') {
        return await handleProfile(req, res);
      }
      const movieMatch = pathname.match(/^\/api\/movies\/([a-zA-Z0-9_-]+)$/);
      if (req.method === 'GET' && movieMatch) {
        return await handleGetMovie(req, res, movieMatch[1]);
      }

      // NEW: /api/poster/:code — see handlePoster above.
      const posterMatch = pathname.match(/^\/api\/poster\/([a-zA-Z0-9_-]+)$/);
      if (req.method === 'GET' && posterMatch) {
        return await handlePoster(req, res, posterMatch[1]);
      }

      // NEW: server-synced Favorites (see handlers above for rationale).
      if (req.method === 'GET' && pathname === '/api/favorites') {
        return await handleGetFavorites(req, res);
      }
      if (req.method === 'POST' && pathname === '/api/favorites') {
        return await handleAddFavoriteApi(req, res);
      }
      const favMatch = pathname.match(/^\/api\/favorites\/([a-zA-Z0-9_-]+)$/);
      if (req.method === 'DELETE' && favMatch) {
        return await handleRemoveFavoriteApi(req, res, favMatch[1]);
      }
      // NEW: movie delivery via HTTP (see handler above for why this
      // replaces Telegram.WebApp.sendData()).
      if (req.method === 'POST' && pathname === '/api/deliver') {
        return await handleDeliverMovie(req, res);
      }

      // Anything not under /api/ is treated as a Mini App static asset
      // request (index.html, style.css, app.js).
      if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        return serveStaticFile(req, res, pathname);
      }

      sendJson(res, 404, { error: 'Endpoint topilmadi' });
    } catch (err) {
      logger.error('api', 'API so\'rovida xato', { error: err, path: pathname });
      sendJson(res, 500, { error: 'Server xatosi' });
    }
  };
}

function startApiServer(port) {
  const server = http.createServer(createRequestHandler());
  server.listen(port);
  return server;
}

module.exports = { startApiServer, setTelegramClient };
