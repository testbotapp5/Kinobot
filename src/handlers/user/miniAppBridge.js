'use strict';

/**
 * NEW MODULE — bridges Telegram.WebApp.sendData() calls from the Mini App
 * back into the bot's existing chat-side logic.
 *
 * Source: Bot API core docs, WebAppData / "web_app_data" update —
 * https://core.telegram.org/bots/api#webappdata (present since Bot API 6.0,
 * still the documented mechanism in 2026 for a Mini App to hand control
 * back to its bot).
 *
 * The Mini App (miniapp/app.js) already calls:
 *   tg.sendData(JSON.stringify({ action: 'open_movie', code: movie.code }))
 * when its own "Botda ko'rish" button is tapped — that call was previously
 * a no-op because nothing on the bot side listened for it. This module adds
 * ONLY that listener, reusing the exact same sendMovieCard()/handleSendMovie()
 * logic already used by the chat-side "🎥 Kinoni yuborish" button — no new
 * business logic, no changes to movieView.js, no new callback_data shapes.
 *
 * Registered in bot.js as: bot.on('web_app_data', miniAppBridge.handleWebAppData)
 * — a brand-new update type for this bot; it cannot collide with or shadow
 * any existing bot.on/bot.action registration.
 */

const moviesRepo = require('../../database/moviesRepo');
const { sendMovieCard, deliverMovieFile } = require('./movieView');
const { safeHandler } = require('../../utils/asyncWrapper');
const { replyT } = require('../../utils/replyHelpers');

async function handleWebAppData(ctx) {
  const raw = ctx.webAppData && typeof ctx.webAppData.data === 'function'
    ? ctx.webAppData.data()
    : (ctx.message && ctx.message.web_app_data && ctx.message.web_app_data.data);

  if (!raw) return;

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (_) {
    return; // Not JSON we understand — ignore rather than error out.
  }

  if (!payload || typeof payload !== 'object') return;

  // "open_movie": show the same information card the chat flow already
  // shows before ever sending the video file — mirrors handleViewMovie.
  if (payload.action === 'open_movie' && payload.code) {
    const movie = await moviesRepo.getByCode(payload.code);
    if (!movie) {
      return replyT(ctx, 'movie_not_found', { code: payload.code });
    }
    return sendMovieCard(ctx, movie);
  }

  // "send_movie": used by the Mini App's "⬇ Yuklab olish" button (prompt 2)
  // to request the actual video file, exactly like the existing
  // "🎥 Kinoni yuborish" inline button already does.
  if (payload.action === 'send_movie' && payload.code) {
    const movie = await moviesRepo.getByCode(payload.code);
    if (!movie) {
      return replyT(ctx, 'movie_not_found', { code: payload.code });
    }
    return deliverMovieFile(ctx, movie);
  }
}

module.exports = { handleWebAppData: safeHandler('mini_app_bridge', handleWebAppData) };
