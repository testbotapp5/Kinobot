'use strict';

const { t } = require('../messages/messageStore');

/**
 * Sends a centralized message template by key, always with parse_mode:
 * 'HTML'. This exists because every message template can contain HTML
 * (bold/italic, and especially <tg-emoji> Premium Custom Emoji tags), and
 * a plain ctx.reply(await t(...)) without parse_mode renders those tags
 * as literal text instead of formatting them — a mistake that had crept
 * into many handlers. Handlers should use this instead of calling
 * ctx.reply(await t(...)) directly.
 */
async function replyT(ctx, key, data, extra) {
  const text = await t(key, data || {});
  return ctx.reply(text, { parse_mode: 'HTML', ...(extra || {}) });
}

/**
 * Same as replyT but for editing an existing message, with the same
 * automatic HTML parse_mode guarantee.
 */
async function editMessageT(ctx, key, data, extra) {
  const text = await t(key, data || {});
  return ctx.editMessageText(text, { parse_mode: 'HTML', ...(extra || {}) });
}

/**
 * Replaces the message the current callback query came from with new
 * content, always leaving at most one "current screen" message behind
 * instead of stacking a new one on top of the old.
 *
 * FIX: this is the general fix for "bot keraksiz 'muddati o'tgan'
 * xabarlarni avtomatik ochirsin ... admin paneldan bosh menyuga
 * qaytganda eski oldingi admin panel oynasi hamon korinib turibdi" — many
 * callback handlers throughout the bot called ctx.reply(...) to show a
 * new screen, which sends a brand new message and leaves whatever screen
 * was on screen before it completely untouched, cluttering the chat with
 * stale "dead" screens (an admin panel the user navigated away from, a
 * movie list after they picked an item, etc).
 *
 * Strategy:
 *   1. If this is a callback query (there IS a previous message to
 *      replace), try ctx.editMessageText() first — this is the cleanest
 *      outcome, Telegram shows no visual jump at all.
 *   2. If editing fails (Telegram rejects editing across content types —
 *      e.g. the old message had a photo attached and can't become a
 *      plain text message — or the message is otherwise not editable),
 *      fall back to deleting the old message and sending a fresh one.
 *      Deletion is best-effort: Telegram only allows deleting messages
 *      within 48 hours, and only certain message types; if delete also
 *      fails, we still send the new message rather than leaving the user
 *      stuck with no response at all — an orphaned old screen is a much
 *      smaller problem than the bot appearing to do nothing.
 *   3. If this ISN'T a callback query (e.g. a fresh /command with no
 *      "previous screen" to replace), this is equivalent to a plain
 *      ctx.reply().
 */
async function replaceScreen(ctx, text, extra) {
  const fullExtra = { parse_mode: 'HTML', ...(extra || {}) };

  if (!ctx.callbackQuery) {
    return ctx.reply(text, fullExtra);
  }

  try {
    return await ctx.editMessageText(text, fullExtra);
  } catch (_) {
    // Editing wasn't possible (different content type, message too old,
    // or already deleted) — fall back to delete-then-send.
    try {
      await ctx.deleteMessage();
    } catch (_) {
      // Deletion failing (e.g. >48h old) is fine — we still send the new
      // screen below; the old one just lingers instead of a hard failure.
    }
    return ctx.reply(text, fullExtra);
  }
}

/**
 * Same as replaceScreen but resolves `text` from a message-template key,
 * matching replyT's ergonomics.
 */
async function replaceScreenT(ctx, key, data, extra) {
  const text = await t(key, data || {});
  return replaceScreen(ctx, text, extra);
}

module.exports = { replyT, editMessageT, replaceScreen, replaceScreenT };
