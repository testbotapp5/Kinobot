'use strict';

/**
 * NEW MODULE — resolves a Telegram `file_id` (as stored in movie.poster_id)
 * into actual downloadable bytes for the Mini App's browser-based UI.
 *
 * WHY THIS IS NEEDED (bug fix, not a new feature exactly, but required for
 * prompt 2's premium poster cards to work at all): a Telegram `file_id` is
 * an opaque bot-API token, not an HTTP URL — it cannot be used as an <img
 * src> in a browser. The Mini App frontend has always expected a
 * `poster_url` field (see miniapp/app.js posterOrPlaceholder()), but no
 * endpoint ever produced one, so poster images silently never rendered in
 * the Mini App. This module and its endpoint are what makes that field
 * real, without changing how posters are stored or displayed anywhere in
 * the chat-side bot (movieView.js, uploadWizard, editWizard are untouched).
 *
 * Uses only standard, long-stable Bot API methods:
 *   - getFile: https://core.telegram.org/bots/api#getfile
 *   - File download via https://api.telegram.org/file/bot<token>/<file_path>
 * Both have been part of the Bot API since its first release and are
 * unaffected by any 2025/2026 change — included here because the Mini App
 * redesign (prompt 2) cannot show real posters without it.
 *
 * A small in-memory cache avoids calling getFile on every single Mini App
 * page load for the same movie; entries expire after 30 minutes, matching
 * Telegram's own file_path expiry window.
 */

const https = require('https');
const { Telegraf } = require('telegraf');
const { getConfig } = require('../config/botConfig');
const { logger } = require('./logger');

const CACHE_TTL_MS = 30 * 60 * 1000;
const fileUrlCache = new Map(); // file_id -> { url, expiresAt }

let telegramClient = null;
function getTelegramClient() {
  if (!telegramClient) {
    const { BOT_TOKEN } = getConfig();
    // A second lightweight Telegraf instance purely for its `.telegram`
    // HTTP client — it never calls launch()/uses polling, so it cannot
    // conflict with the bot's own long-polling connection in bot.js.
    telegramClient = new Telegraf(BOT_TOKEN).telegram;
  }
  return telegramClient;
}

async function resolveFileUrl(fileId) {
  const cached = fileUrlCache.get(fileId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const telegram = getTelegramClient();
  const link = await telegram.getFileLink(fileId); // returns a full https URL

  fileUrlCache.set(fileId, { url: link.href || String(link), expiresAt: Date.now() + CACHE_TTL_MS });
  return link.href || String(link);
}

/**
 * Streams the poster image bytes for a given file_id directly through to
 * an HTTP response, with basic content-type passthrough and caching
 * headers so repeat Mini App loads are served from the browser cache
 * rather than re-fetched from Telegram every time.
 */
async function streamPoster(fileId, res) {
  const fileUrl = await resolveFileUrl(fileId);

  https.get(fileUrl, (upstream) => {
    if (upstream.statusCode !== 200) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Poster olib bo\'lmadi');
      upstream.resume();
      return;
    }
    res.writeHead(200, {
      'Content-Type': upstream.headers['content-type'] || 'image/jpeg',
      'Cache-Control': 'public, max-age=1800'
    });
    upstream.pipe(res);
  }).on('error', (err) => {
    logger.warn('poster_proxy', 'Poster oqimida xato', { error: err.message, fileId });
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
    }
    res.end('Poster olib bo\'lmadi');
  });
}

module.exports = { streamPoster };
