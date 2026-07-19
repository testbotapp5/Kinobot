'use strict';

/**
 * NEW MODULE — validates Telegram Mini App `initData` per Telegram's
 * official algorithm, so the Mini App's REST API can safely learn *which*
 * Telegram user is calling it (needed for real, server-synced Favorites —
 * prompt 2's Favorites/Profile screens — instead of the existing
 * `window.name` local-only mirror in miniapp/app.js).
 *
 * Source (unchanged since Mini Apps launched, still the documented method
 * in 2026): https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 * Algorithm (exactly as specified):
 *   1. secret_key = HMAC_SHA256("WebAppData", bot_token)
 *   2. data_check_string = every field except "hash", sorted alphabetically,
 *      joined as "key=value" with "\n"
 *   3. computed_hash = HMAC_SHA256(data_check_string, secret_key), hex
 *   4. valid iff computed_hash === hash field, using constant-time compare
 *
 * This module performs NO writes and has no effect unless an endpoint
 * explicitly calls it, so adding it cannot alter any existing request path.
 */

const crypto = require('crypto');
const { getConfig } = require('../config/botConfig');

/**
 * Verifies a raw `initData` query string sent by the Mini App (via the
 * `Authorization` or a custom header — the caller decides the transport).
 * Returns the parsed, verified user object on success, or null if the
 * signature is invalid/missing/expired.
 *
 * @param {string} initData - raw initData string, e.g. "user=%7B...&auth_date=...&hash=..."
 * @param {number} maxAgeSeconds - reject data older than this (replay protection)
 */
function verifyInitData(initData, maxAgeSeconds = 86400) {
  if (!initData || typeof initData !== 'string') return null;

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');

  const pairs = [];
  for (const [key, value] of params.entries()) {
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const { BOT_TOKEN } = getConfig();
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const validSignature =
    computedHash.length === hash.length &&
    crypto.timingSafeEqual(Buffer.from(computedHash, 'utf8'), Buffer.from(hash, 'utf8'));
  if (!validSignature) return null;

  const authDate = parseInt(params.get('auth_date'), 10);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSeconds) return null;

  try {
    const user = JSON.parse(params.get('user') || 'null');
    if (!user || !user.id) return null;
    return user;
  } catch (_) {
    return null;
  }
}

module.exports = { verifyInitData };
