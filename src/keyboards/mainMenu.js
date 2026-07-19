'use strict';

const { Markup } = require('telegraf');
const { getConfig } = require('../config/botConfig');
const { logger } = require('../services/logger');
const { CALLBACK } = require('../config/constants');
const { styledButton } = require('./commonButtons');

/**
 * Normalizes and validates the configured Mini App URL. Telegram's
 * web_app button requires a full https:// URL — a bare domain (a common
 * copy-paste mistake, e.g. pasting "myapp.up.railway.app" without the
 * scheme) would otherwise make Telegram reject the ENTIRE keyboard,
 * which previously broke /start and every other menu for all users.
 * Returns null if the URL is missing or unusable, so the caller can
 * simply omit the button instead of crashing.
 */
function resolveMiniAppUrl() {
  const { MINI_APP_URL } = getConfig();
  if (!MINI_APP_URL) return null;

  let candidate = MINI_APP_URL.trim();
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') {
      logger.warn('mini_app', `MINI_APP_URL https:// bo'lishi shart, http topildi: ${MINI_APP_URL}. Mini App tugmasi yashirildi.`);
      return null;
    }
    return parsed.toString();
  } catch (err) {
    logger.warn('mini_app', `MINI_APP_URL noto'g'ri format: ${MINI_APP_URL}. Mini App tugmasi yashirildi.`, { error: err.message });
    return null;
  }
}

/**
 * Main menu for every regular user — fully inline (no bottom reply-
 * keyboard at all, per product requirement: nothing should sit below the
 * text input box). Buttons are colour-coded via Bot API 9.4+ `style`:
 *   - primary (blue)  → navigation / informational actions
 *   - success (green) → the Mini App entry point (the "main" action)
 * Rows are grouped by relatedness and kept to 2 columns for a clean,
 * predictable 4-corner/5-corner layout on a phone screen.
 */
function buildRows(extraRow) {
  const rows = [
    [
      styledButton('Qidirish', CALLBACK.SEARCH_START, { style: 'primary', iconEmojiKey: 'SEARCH' }),
      styledButton('Sevimlilar', CALLBACK.FAV_LIST, { style: 'primary', iconEmojiKey: 'FAVORITES' })
    ],
    [
      styledButton('Yangi kinolar', CALLBACK.NEW_MOVIES, { style: 'primary', iconEmojiKey: 'NEW_MOVIES' }),
      styledButton('Mashhur kinolar', CALLBACK.POPULAR_MOVIES, { style: 'primary', iconEmojiKey: 'POPULAR_MOVIES' })
    ],
    [
      styledButton('Aloqa', CALLBACK.FEEDBACK_START, { style: 'primary', iconEmojiKey: 'FEEDBACK' }),
      styledButton('Yordam', CALLBACK.INFO_ABOUT, { style: 'primary', iconEmojiKey: 'HELP' })
    ]
  ];

  const miniAppUrl = resolveMiniAppUrl();
  if (miniAppUrl) {
    const btn = Markup.button.webApp('Barcha kinolar', miniAppUrl);
    btn.style = 'success';
    const { getSlot } = require('../config/customEmoji');
    const emojiId = getSlot('MINI_APP');
    if (emojiId) btn.icon_custom_emoji_id = emojiId;
    rows.push([btn]);
  }
  if (extraRow) rows.push(extraRow);
  return rows;
}

function getMainMenuKeyboard() {
  return Markup.inlineKeyboard(buildRows());
}

/**
 * Same as above but with an extra row for administrators to jump straight
 * into the admin panel without needing a separate command.
 */
function getMainMenuKeyboardForAdmin() {
  const adminBtn = styledButton('Admin panel', CALLBACK.ADMIN_PANEL, { style: 'danger', iconEmojiKey: 'ADMIN' });
  return Markup.inlineKeyboard(buildRows([adminBtn]));
}

/**
 * Removes any leftover bottom reply-keyboard from users who interacted
 * with an older version of the bot. Telegram has no direct "remove
 * keyboard for this message only" for inline-only bots, so on the very
 * first interaction after upgrade we proactively send a
 * `remove_keyboard: true` alongside the first inline-menu message to
 * guarantee no stray bottom buttons remain for existing users.
 */
function getRemoveLegacyKeyboard() {
  return Markup.removeKeyboard();
}

module.exports = {
  getMainMenuKeyboard,
  getMainMenuKeyboardForAdmin,
  getRemoveLegacyKeyboard,
  resolveMiniAppUrl
};
