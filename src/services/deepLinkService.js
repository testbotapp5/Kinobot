'use strict';

/**
 * NEW MODULE — Telegram 2026 feature integration.
 *
 * Deep Linking has existed in the Bot API since the beginning (t.me/bot?start=PAYLOAD),
 * but this project's /start handler never read the payload — every deep link landed on
 * the plain welcome screen. This module adds ONLY the parsing/lookup logic as a separate,
 * self-contained service. It does not alter start.js's existing behavior for a bare
 * /start (no payload): that path is untouched and renders exactly as before.
 *
 * Source: Bot API core docs, "Deep linking" — https://core.telegram.org/bots/features#deep-linking
 * Payload rules unchanged since Bot API 2.0; still officially supported in 2026.
 *
 * Supported payload shapes (kept intentionally small and explicit):
 *   /start movie_CODE   -> open a specific movie card directly
 *   /start CODE         -> same, short form (movie codes are already unique/uppercase)
 *
 * This module has ZERO side effects on import and does not touch ctx.session shape
 * used elsewhere, so it cannot destabilize any existing flow.
 */

const moviesRepo = require('../database/moviesRepo');

/**
 * Extracts the raw deep-link payload Telegraf exposes on ctx.startPayload
 * (Telegraf's own convenience field, populated from the /start command's
 * text automatically — no new parsing of ctx.message required).
 */
function getStartPayload(ctx) {
  const payload = ctx.startPayload;
  return payload ? String(payload).trim() : '';
}

/**
 * Resolves a deep-link payload to a movie code, if the payload refers to one.
 * Returns null for an empty/unrelated payload so callers can fall through to
 * the normal welcome screen unchanged.
 */
async function resolveMovieFromPayload(payload) {
  if (!payload) return null;

  let code = payload;
  if (payload.startsWith('movie_')) {
    code = payload.slice('movie_'.length);
  }
  if (!code) return null;

  const movie = await moviesRepo.getByCode(code);
  return movie || null;
}

module.exports = { getStartPayload, resolveMovieFromPayload };
