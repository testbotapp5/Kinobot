'use strict';

const { t } = require('../../messages/messageStore');
const { getMainMenuKeyboard, getMainMenuKeyboardForAdmin, getRemoveLegacyKeyboard } = require('../../keyboards/mainMenu');
const { clearFlow } = require('../../utils/sessionHelper');
const { safeHandler } = require('../../utils/asyncWrapper');
const { replaceScreen } = require('../../utils/replyHelpers');
// NEW (Deep Linking extension — see src/services/deepLinkService.js for rationale).
const { getStartPayload, resolveMovieFromPayload } = require('../../services/deepLinkService');
const { sendMovieCard } = require('./movieView');

async function handleStart(ctx) {
  clearFlow(ctx);

  // NOTE: maintenance-mode blocking now happens globally in
  // middlewares/maintenanceGuard.js, before this handler is ever reached
  // for a non-admin — no need to check bot_status here anymore.

  // Every menu is inline-only now (see keyboards/mainMenu.js) — there is
  // no bottom reply-keyboard anymore. Users who last talked to the bot
  // before this change may still have Telegram's old bottom keyboard
  // pinned to the chat; a silent remove_keyboard sweep on every /start
  // guarantees it disappears rather than lingering forever with buttons
  // that no longer do anything.
  await ctx.reply('\u2063', { ...getRemoveLegacyKeyboard(), disable_notification: true })
    .then((msg) => ctx.deleteMessage(msg.message_id).catch(() => {}))
    .catch(() => {});

  const text = await t('welcome', {
    first_name: ctx.from.first_name || 'foydalanuvchi'
  });

  const keyboard = ctx.state.isAdmin ? getMainMenuKeyboardForAdmin() : getMainMenuKeyboard();

  await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });

  // NEW: deep-link payload support (t.me/<bot>?start=<code> or ?start=movie_<code>).
  // Purely additive — a bare /start (no payload) never enters this block, so the
  // welcome screen above remains byte-for-byte what it already was.
  const payload = getStartPayload(ctx);
  if (payload) {
    const movie = await resolveMovieFromPayload(payload);
    if (movie) {
      await sendMovieCard(ctx, movie);
    }
  }
}

/**
 * Returns to the main menu — used by the "🏠 Bosh menyu" inline button
 * that appears throughout deep admin/user flows.
 */
async function handleMainMenuCallback(ctx) {
  clearFlow(ctx);
  await ctx.answerCbQuery();

  const text = await t('welcome', { first_name: ctx.from.first_name || 'foydalanuvchi' });
  const keyboard = ctx.state.isAdmin ? getMainMenuKeyboardForAdmin() : getMainMenuKeyboard();

  await replaceScreen(ctx, text, keyboard);
}

module.exports = {
  handleStart: safeHandler('start', handleStart),
  handleMainMenuCallback: safeHandler('start', handleMainMenuCallback)
};
