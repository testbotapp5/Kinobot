'use strict';

const { t } = require('../../messages/messageStore');
const { getAdminRootKeyboard } = require('../../keyboards/adminMenu');
const { clearFlow } = require('../../utils/sessionHelper');
const { safeHandler } = require('../../utils/asyncWrapper');
const { replaceScreen } = require('../../utils/replyHelpers');

async function handleAdminPanel(ctx) {
  clearFlow(ctx);

  const text = await t('admin_panel_header');
  const keyboard = getAdminRootKeyboard();

  if (ctx.callbackQuery) {
    await ctx.answerCbQuery();
  }
  // replaceScreen() edits the previous screen in place when possible, and
  // falls back to delete+send otherwise — see utils/replyHelpers.js for
  // why this replaced the old editMessageText().catch(ctx.reply) pattern
  // (that fallback left the stale message behind; this one cleans it up).
  await replaceScreen(ctx, text, keyboard);
}

module.exports = {
  handleAdminPanel: safeHandler('admin_panel', handleAdminPanel)
};
