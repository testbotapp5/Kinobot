'use strict';

const moviesRepo = require('../../database/moviesRepo');
const usersRepo = require('../../database/usersRepo');
const { sanitizeUserHtml } = require('../../messages/templateEngine');
const { getMovieCardKeyboard } = require('../../keyboards/movieKeyboards');
const movieService = require('../../services/movieService');
const { safeHandler } = require('../../utils/asyncWrapper');
const { replyT } = require('../../utils/replyHelpers');

/**
 * Renders a single "Label: value" line for the movie card, but ONLY if
 * the admin actually provided a value for that field — otherwise returns
 * an empty string so the line (label included) is fully omitted.
 *
 * FIX: the movie card used to be one big fixed template with every field
 * hard-coded as "🌍 Davlat: {country}" etc; a skipped field still
 * rendered as "🌍 Davlat: —" via orDash(), which reads as broken/missing
 * data rather than "the administrator chose not to fill this in". Per
 * the requirement, a skipped field must not show its label at all —
 * "aynan shu joy botda --- bolib emas umuman ko'rinmasligi kerak masalan
 * Aktyorlar degan yozuv ham bolmasligu kera". Building the card line-by-
 * line like this (instead of one big template string) is what makes
 * "omit the whole line" possible — a template-substitution approach
 * can't conditionally remove its own label text.
 *
 * `value` goes through sanitizeUserHtml (not plain escaping) because
 * administrators can legitimately paste Premium Custom Emoji
 * <tg-emoji> tags into genre/country/actors/etc. during upload.
 */
function fieldLine(icon, label, value) {
  if (value === null || value === undefined) return '';
  const str = Array.isArray(value) ? value.join(', ') : String(value);
  if (str.trim() === '') return '';
  return `${icon} ${label}: ${sanitizeUserHtml(str)}\n`;
}

function buildMovieCardText(movie) {
  const lines = [];

  lines.push(`🎬 <b>${sanitizeUserHtml(movie.name)}</b>\n`);
  if (movie.original_name) {
    lines.push(`🎞 Original nomi: ${sanitizeUserHtml(movie.original_name)}\n`);
  }
  lines.push('\n');

  lines.push(fieldLine('🗓', 'Yil', movie.year));
  lines.push(fieldLine('🌍', 'Davlat', movie.country));
  lines.push(fieldLine('🗣', 'Til', movie.language));
  lines.push(fieldLine('🎭', 'Janr', movie.genres));
  lines.push(fieldLine('⏱', 'Davomiyligi', movie.duration));

  // Quality + resolution intentionally share one line like the original
  // template did, but only include whichever of the two is actually set.
  const qualityParts = [movie.quality, movie.resolution].filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
  if (qualityParts.length > 0) {
    lines.push(`📀 Sifat: ${qualityParts.map((v) => sanitizeUserHtml(v)).join(' ')}\n`);
  }

  if (movie.dub_type) {
    lines.push(`🎙 ${sanitizeUserHtml(movie.dub_type)}\n`);
  }

  if (movie.description) {
    lines.push(`\n📝 ${sanitizeUserHtml(movie.description)}\n`);
  }

  const actorsDirectorLines = [
    fieldLine('👥', 'Aktyorlar', movie.actors),
    fieldLine('🎬', 'Rejissyor', movie.director)
  ].filter(Boolean);
  if (actorsDirectorLines.length > 0) {
    lines.push('\n' + actorsDirectorLines.join(''));
  }

  lines.push(`\n👁 Ko'rishlar: ${movie.views || 0}\n`);
  lines.push(`🔑 Kod: <code>${movie.code}</code>`);

  return lines.join('');
}

/**
 * Renders the full movie information card (poster + every admin-entered
 * field) as required by prompts 2/3/5: users must ALWAYS see this card
 * before the video file itself is sent.
 *
 * Accepts either a Telegraf `ctx` (chat-side buttons) or a plain
 * `{ telegram, userId }` pair (Mini App delivery via the REST API, which
 * has no ctx — see api/server.js handleDeliverMovie). Both paths produce
 * byte-identical output; only how the message is actually sent differs.
 */
async function sendMovieCard(ctxOrTarget, movie) {
  const { telegram, userId } = normalizeTarget(ctxOrTarget);

  const favorites = await usersRepo.getFavorites(userId);
  const isFavorite = favorites.includes(movie.code);

  const text = buildMovieCardText(movie);
  const keyboard = getMovieCardKeyboard(movie, isFavorite);

  // NEW: protect_content (Bot API) disables forwarding/saving for this
  // message on every client — "botda nusxa olish va uzatish taqiqlansin"
  // requirement. This does not affect the bot's own share flow, since
  // that works via Telegram.WebApp.switchInlineQuery on the Mini App
  // side, which asks Telegram to compose a brand-new message from the
  // bot in the destination chat — it never forwards this protected
  // message, so it is unaffected by protect_content.
  if (movie.poster_id) {
    await telegram.sendPhoto(userId, movie.poster_id, {
      caption: text,
      parse_mode: 'HTML',
      protect_content: true,
      ...keyboard
    });
  } else {
    await telegram.sendMessage(userId, text, { parse_mode: 'HTML', protect_content: true, ...keyboard });
  }
}

/**
 * Sends the actual video file + registers a view. Same dual-input
 * shape as sendMovieCard() above, for the same reason (Mini App delivery
 * has no Telegraf ctx to call ctx.replyWithVideo on).
 */
async function deliverMovieFile(ctxOrTarget, movie) {
  const { telegram, userId } = normalizeTarget(ctxOrTarget);
  const yearSuffix = movie.year ? ` (${movie.year})` : '';
  await telegram.sendVideo(userId, movie.file_id, {
    caption: `🎬 ${sanitizeUserHtml(movie.name)}${yearSuffix} — <code>${movie.code}</code>`,
    parse_mode: 'HTML',
    protect_content: true
  });
  await movieService.registerView(movie.code);
}

function normalizeTarget(ctxOrTarget) {
  if (ctxOrTarget && ctxOrTarget.telegram && ctxOrTarget.userId) {
    // Already a { telegram, userId } pair (Mini App delivery path).
    return ctxOrTarget;
  }
  // Telegraf ctx (chat-side button path).
  return { telegram: ctxOrTarget.telegram, userId: ctxOrTarget.from.id };
}

/**
 * Handles the "🎥 Kinoni yuborish" button on a movie card: sends the
 * actual video file and records a view. Kept as a separate, explicit
 * step (rather than auto-sending with the card) so the information card
 * is always shown first, exactly as required.
 */
async function handleSendMovie(ctx) {
  const code = ctx.callbackQuery.data.split(':')[2];
  const movie = await moviesRepo.getByCode(code);

  await ctx.answerCbQuery();

  if (!movie) {
    return replyT(ctx, 'movie_not_found', { code });
  }

  await deliverMovieFile(ctx, movie);
}

async function handleViewMovie(ctx) {
  const code = ctx.callbackQuery.data.split(':')[2];
  const movie = await moviesRepo.getByCode(code);

  await ctx.answerCbQuery();

  if (!movie) {
    return replyT(ctx, 'movie_not_found', { code });
  }

  await sendMovieCard(ctx, movie);
}

module.exports = {
  sendMovieCard,
  deliverMovieFile,
  handleSendMovie: safeHandler('movie_view', handleSendMovie),
  handleViewMovie: safeHandler('movie_view', handleViewMovie)
};
