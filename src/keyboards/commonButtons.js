'use strict';

const { Markup } = require('telegraf');
const { CALLBACK } = require('../config/constants');
const { EMOJI } = require('../config/customEmoji');

/**
 * Shared button builders used across many keyboards, so "Back", "Cancel"
 * and "Skip" always look and behave identically everywhere in the bot.
 */

/**
 * Builds a callback-data inline button with Bot API 9.4+ visual styling:
 *   - `style`: 'primary' (blue) | 'success' (green) | 'danger' (red) — see
 *     https://core.telegram.org/bots/api#inlinekeyboardbutton
 *   - `iconEmojiKey`: a key into config/customEmoji.js, rendered as
 *     `icon_custom_emoji_id` next to the button text. Only takes effect
 *     for bots whose owner has Telegram Premium (or a Fragment username),
 *     which is why every caller MUST go through this helper instead of
 *     hand-rolling `{ text, callback_data }` — so that behavior stays
 *     consistent and swappable in one place if that requirement changes.
 *
 * Telegraf 4.x predates these fields, but since Markup.button.callback()
 * just returns a plain object that gets JSON-serialized straight to the
 * Bot API, extending it with extra recognized fields works even though
 * Telegraf's own TypeScript types don't know about them yet.
 */
function styledButton(text, callbackData, { style, iconEmojiKey, url } = {}) {
  const base = url
    ? Markup.button.url(text, url)
    : Markup.button.callback(text, callbackData);
  if (style) base.style = style;
  const emojiId = iconEmojiKey ? EMOJI[iconEmojiKey] : null;
  if (emojiId) base.icon_custom_emoji_id = emojiId;
  return base;
}

function backButton(callbackData = CALLBACK.ADMIN_BACK) {
  return styledButton('Orqaga', callbackData, { style: 'primary', iconEmojiKey: 'BACK' });
}

function cancelButton(callbackData) {
  return styledButton('Bekor qilish', callbackData, { style: 'danger', iconEmojiKey: 'CANCEL' });
}

function skipButton(callbackData = CALLBACK.ADMIN_UPLOAD_SKIP) {
  return styledButton("O'tkazib yuborish", callbackData, { style: 'primary', iconEmojiKey: 'SKIP' });
}

function confirmButton(callbackData, label = 'Tasdiqlash') {
  return styledButton(label, callbackData, { style: 'success', iconEmojiKey: 'CHECK' });
}

function mainMenuButton() {
  return styledButton('Bosh menyu', CALLBACK.MAIN_MENU, { style: 'primary', iconEmojiKey: 'HOME' });
}

function checkSubscriptionButton() {
  return styledButton('Obunani tekshirish', CALLBACK.CHECK_SUB, { style: 'success', iconEmojiKey: 'CHECK' });
}

/**
 * Splits an array of Markup buttons into rows of `perRow` for a consistent,
 * balanced inline keyboard layout instead of ad-hoc row arrays everywhere.
 * Defaults to a 2-column grid; callers pass 1 for a stacked list, 3-4 for
 * dense pickers (e.g. genre/year filters), matching Telegram's own
 * convention of never exceeding ~4-5 columns before buttons get too
 * cramped to tap reliably on a phone screen.
 */
function chunkButtons(buttons, perRow = 2) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += perRow) {
    rows.push(buttons.slice(i, i + perRow));
  }
  return rows;
}

/**
 * Picks a sensible column count for a set of N buttons so the grid looks
 * balanced instead of leaving a lonely single button dangling on the last
 * row — e.g. 7 buttons become 4+3 rather than 2+2+2+1.
 */
function autoGridColumns(count) {
  if (count <= 1) return 1;
  if (count <= 4) return 2;
  if (count <= 9) return 3;
  return 4;
}

function autoGrid(buttons) {
  return chunkButtons(buttons, autoGridColumns(buttons.length));
}

module.exports = {
  styledButton,
  backButton,
  cancelButton,
  skipButton,
  confirmButton,
  mainMenuButton,
  checkSubscriptionButton,
  chunkButtons,
  autoGridColumns,
  autoGrid
};
